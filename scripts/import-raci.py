#!/usr/bin/env python3
"""Import the owner's RACI matrix into a version of the RACI engine.

Reads the workbook, validates every rule the engine enforces, and writes the SQL that loads one
version. It does not publish: publication is `public.publish_raci_version`, which validates again
inside the database and records who approved it.

    python3 scripts/import-raci.py --file RACI.xlsx --version 1 > supabase/data/raci-v1.sql

Rules enforced here (and again in the database):
  * exactly one accountable per task, at least one responsible
  * role codes must be one of the fifteen positions, or ACT (the contextual activity responsible)
  * no duplicate (task, role, type) — a role being both R and A on one task is legitimate and kept
  * `ALL` and `COORD` in the source sheet are scope rules, not assignments

The script exits non-zero and names the row and the rule it broke. It never repairs a file silently.
"""
import argparse
import re
import sys
import zipfile
from xml.etree import ElementTree as ET

NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
SHEETS = {'RACI_Source': 'xl/worksheets/sheet3.xml', 'Import': 'xl/worksheets/sheet5.xml'}
RACI_TYPE = {'R': 'responsible', 'A': 'accountable', 'C': 'consulted', 'I': 'informed'}
SCOPE_RULES = {'ALL', 'COORD'}


def read_sheet(archive, path):
    """Rows of a sheet as lists of strings, cells placed by their column reference."""
    sheet = ET.fromstring(archive.read(path))
    rows = []
    for row in sheet.iter(NS + 'row'):
        cells = {}
        for cell in row.iter(NS + 'c'):
            ref = cell.get('r') or ''
            letters = re.match(r'[A-Z]+', ref)
            index = 0
            for ch in (letters.group(0) if letters else 'A'):
                index = index * 26 + (ord(ch) - 64)
            value = cell.find(NS + 'v')
            inline = cell.find(NS + 'is')
            text = value.text if value is not None else (
                ''.join(t.text or '' for t in inline.iter(NS + 't')) if inline is not None else None)
            cells[index - 1] = (text or '').strip()
        width = max(cells) + 1 if cells else 0
        rows.append([cells.get(i, '') for i in range(width)])
    return rows


def fail(message):
    print(f"refused: {message}", file=sys.stderr)
    raise SystemExit(1)


def sql_literal(value):
    if value is None:
        return 'null'
    return "'" + str(value).replace("'", "''") + "'"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--file', required=True)
    parser.add_argument('--version', type=int, required=True)
    parser.add_argument('--source-label', default=None)
    args = parser.parse_args()

    with zipfile.ZipFile(args.file) as archive:
        source = read_sheet(archive, SHEETS['RACI_Source'])
        imports = read_sheet(archive, SHEETS['Import'])

    if not source or source[0][0] != 'task_id':
        fail('the RACI_Source sheet does not start with a task_id column')

    header = source[0]
    try:
        i_task, i_domain, i_title = header.index('task_id'), header.index('المجال'), header.index('المهمة')
    except ValueError:
        fail('the RACI_Source sheet is missing task_id, المجال or المهمة')
    signal_columns = [(header[i], i) for i in range(len(header)) if header[i] in RACI_TYPE]

    tasks, scope_rules = [], []
    seen_tasks = set()
    for line, row in enumerate(source[1:], start=2):
        if len(row) <= i_task or not row[i_task]:
            continue
        code = row[i_task]
        if code in seen_tasks:
            fail(f'RACI_Source row {line}: task {code} appears twice')
        seen_tasks.add(code)
        tasks.append((code, row[i_domain] if len(row) > i_domain else '',
                      row[i_title] if len(row) > i_title else ''))
        for letter, index in signal_columns:
            if len(row) <= index:
                continue
            for token in row[index].split():
                if token in SCOPE_RULES:
                    scope_rules.append((code, token))

    if not imports or imports[0][:5] != ['task_id', 'role_code', 'raci_type', 'assignment_scope', 'status']:
        fail('the Import sheet does not have the expected five columns')

    assignments = []
    seen = set()
    for line, row in enumerate(imports[1:], start=2):
        if len(row) < 3 or not row[0]:
            continue
        code, role, letter = row[0], row[1], row[2].upper()
        scope = row[3] if len(row) > 3 and row[3] else 'ROLE'
        if letter not in RACI_TYPE:
            fail(f'Import row {line}: {letter!r} is not a RACI type')
        if code not in seen_tasks:
            fail(f'Import row {line}: task {code} is not in RACI_Source')
        if scope not in ('ROLE', 'ACTIVITY_CONTEXT'):
            fail(f'Import row {line}: unknown assignment scope {scope!r}')
        key = (code, role, RACI_TYPE[letter])
        if key in seen:
            fail(f'Import row {line}: duplicate assignment {key}')
        seen.add(key)
        assignments.append((code, role, RACI_TYPE[letter], scope))

    per_task = {}
    for code, _role, raci_type, _scope in assignments:
        per_task.setdefault(code, []).append(raci_type)
    for code, kinds in per_task.items():
        if kinds.count('accountable') != 1:
            fail(f'task {code} has {kinds.count("accountable")} accountable roles, exactly one is required')
        if kinds.count('responsible') < 1:
            fail(f'task {code} has no responsible role')

    known = {'GSL', 'DGSL', 'SFH', 'YR', 'ASC', 'PQC', 'OAC', 'CSC', 'MAC', 'FIN', 'USC', 'LOC', 'FLC', 'COM', 'UL', 'ACT'}
    for code, role, _type, _scope in assignments:
        if role not in known:
            fail(f'task {code} names role {role!r}, which is not in the catalogue')

    label = args.source_label or args.file.rsplit('/', 1)[-1]
    out = []
    out.append(f"-- generated by scripts/import-raci.py from {label}")
    out.append("-- This file loads a DRAFT version. Applying it does not publish anything: publication is")
    out.append("-- public.publish_raci_version(), which validates again and records who approved it.")
    out.append(f"-- {len(tasks)} tasks, {len(assignments)} assignments, {len(scope_rules)} scope rules")
    out.append("begin;")
    out.append("insert into raci_versions (organization_id, version, status, source_file, notes)")
    out.append(f"select o.id, {args.version}, 'draft', {sql_literal(label)}, "
               f"'imported by scripts/import-raci.py: {len(tasks)} tasks, {len(assignments)} assignments'")
    out.append("from organizations o where o.code = 'alpha-scouts'")
    out.append("on conflict (organization_id, version) do nothing;")
    out.append("insert into raci_tasks (version_id, task_code, domain, title_ar)")
    out.append("select v.id, t.code, t.domain, t.title_ar from raci_versions v")
    out.append("join organizations o on o.id = v.organization_id and o.code = 'alpha-scouts'")
    out.append("cross join (values")
    out.append(",\n".join(f"  ({sql_literal(c)}, {sql_literal(d)}, {sql_literal(t)})" for c, d, t in tasks))
    out.append(f") as t(code, domain, title_ar) where v.version = {args.version}")
    out.append("on conflict (version_id, task_code) do nothing;")
    out.append("insert into raci_assignments (version_id, task_code, role_code, raci_type, assignment_scope)")
    out.append("select v.id, a.code, a.role, a.type::app.raci, a.scope from raci_versions v")
    out.append("join organizations o on o.id = v.organization_id and o.code = 'alpha-scouts'")
    out.append("cross join (values")
    out.append(",\n".join(f"  ({sql_literal(c)}, {sql_literal(r)}, {sql_literal(t)}, {sql_literal(s)})" for c, r, t, s in assignments))
    out.append(f") as a(code, role, type, scope) where v.version = {args.version}")
    out.append("on conflict (version_id, task_code, role_code, raci_type) do nothing;")
    if scope_rules:
        out.append("insert into raci_scope_rules (version_id, task_code, rule)")
        out.append("select v.id, s.code, s.rule from raci_versions v")
        out.append("join organizations o on o.id = v.organization_id and o.code = 'alpha-scouts'")
        out.append("cross join (values")
        out.append(",\n".join(f"  ({sql_literal(c)}, {sql_literal(r)})" for c, r in scope_rules))
        out.append(f") as s(code, rule) where v.version = {args.version}")
        out.append("on conflict (version_id, task_code, rule) do nothing;")
    out.append("commit;")
    print("\n".join(out))
    print(f"-- importer summary: {len(tasks)} tasks, {len(assignments)} assignments, {len(scope_rules)} scope rules",
          file=sys.stderr)


if __name__ == '__main__':
    main()
