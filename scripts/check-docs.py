#!/usr/bin/env python3
"""Stage-gate documentation check for ASOS. No dependencies.
Run: python3 scripts/check-docs.py
Exit code 0 = all checks passed."""
import re, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
REQUIRED = ["AGENTS.md","REQUIREMENTS.md","ARCHITECTURE.md","DECISIONS.md","SECURITY.md",
            "BLOCKERS.md","CHANGELOG.md","IMPLEMENTATION_STATUS.md","TEST_REPORT.md"]

RULES = [
 "Maintain one persistent project",
 "Never create a disconnected application",
 "Preserve all previously implemented functionality",
 "Save source code in a private GitHub repository",
 "Inspect your available development tools",
 "Never claim you have performed an action that you cannot verify",
 "Never use fake functionality",
 "Use synthetic data only during development",
 "Never request passwords, secret API keys, or real children's personal information",
 "Never provision paid services without approval",
 "Never publish sensitive data or an unsecured administration portal",
 "Keep one stable application URL",
 "Make every new module integrated with the existing database and permissions",
 "Implement backend authorization, not only frontend restrictions",
 "Fix errors before proceeding to the next stage",
 "Ask questions only for critical missing information",
 "Document reversible assumptions and proceed",
 "Never modify the original Alpha Scouts logo",
]

SECRET_PATTERNS = [
 (r"ghp_[A-Za-z0-9]{20,}", "GitHub personal access token"),
 (r"sk-[A-Za-z0-9]{20,}", "API secret key"),
 (r"AKIA[0-9A-Z]{16}", "AWS access key id"),
 (r"-----BEGIN [A-Z ]*PRIVATE KEY-----", "private key"),
 (r"(?i)password\s*[:=]\s*\S{6,}", "hardcoded password"),
]

results = []
def check(name, ok, detail=""):
    results.append((ok, name, detail))

files = {}
for name in REQUIRED:
    p = ROOT / name
    if not p.exists():
        check(f"{name} exists", False, "missing")
        continue
    text = p.read_text(encoding="utf-8")
    files[name] = text
    check(f"{name} exists and is substantive", len(text) > 1000, "" if len(text) > 1000 else f"only {len(text)} bytes")

# 1. the eighteen rules verbatim
if "AGENTS.md" in files:
    missing = [r[:45] for r in RULES if r not in files["AGENTS.md"]]
    check("AGENTS.md contains all 18 execution rules", not missing, f"missing: {missing}" if missing else "18/18 present")

# 2. the 24 modules enumerated and tracked
mods = [f"M{i:02d}" for i in range(1,25)]
for name in ("REQUIREMENTS.md","IMPLEMENTATION_STATUS.md"):
    if name in files:
        absent = [m for m in mods if m not in files[name]]
        check(f"{name} covers M01-M24", not absent, f"missing: {absent}" if absent else "24/24 present")

# 3. status file tells the truth about stage 0
if "IMPLEMENTATION_STATUS.md" in files:
    s = files["IMPLEMENTATION_STATUS.md"]
    # The count is read from the module table rather than hardcoded: the table is the truth, and a summary
    # line that drifts from it is exactly the failure this check exists to catch.
    # The stage-0 assertion that no application code exists is obsolete: the tree has an application, 45
    # migrations and a green verify run. What still has to hold is that the status file's numbers are the
    # tree's numbers, because a status file that is wrong is worse than none.
    migration_files = sorted((ROOT / "supabase" / "migrations").glob("*.sql")) if (ROOT / "supabase" / "migrations").is_dir() else []
    if migration_files:
        check(
            "status file's migration count matches the tree",
            f"**{len(migration_files)}**" in s,
            f"{len(migration_files)} migration files on disk",
        )

    # Two "current" gates are two different answers to the same question, and the reader cannot tell which is true.
    gates = re.findall(r"^# Current release gate", s, re.M)
    check("status file has one current release gate", len(gates) == 1, f"{len(gates)} sections found")

    # One migration count row, and it is the tree's count. A second row is a stale second answer.
    rows = re.findall(r"^\| Migrations \| \*\*(\d+)\*\*", s, re.M)
    check("status file states the migration count once", len(rows) == 1, f"rows: {rows}")
    if migration_files and rows:
        check(
            "status file's migration count equals the tree",
            int(rows[0]) == len(migration_files),
            f"file says {rows[0]}, tree has {len(migration_files)}",
        )

    # The module table is the truth; the summary must be computed from it, never written beside it.
    status_of = dict(
        re.findall(r"^\| (M\d\d) \|[^|]*\| \*\*(built|partial|schema only|not started|withdrawn)\*\*", s, re.M)
    )
    check("module table states a status for all 24 modules", len(status_of) == 24, f"{len(status_of)} modules")
    summary = {
        status: (count, listed)
        for status, count, listed in re.findall(
            r"^\| \*\*(built|partial|not started|schema only)\*\* \| (\d+) \| (.*?) \|$", s, re.M
        )
    }
    check("status summary counts every status once", len(summary) == 4, f"{sorted(summary)}")
    for status, (count, listed) in summary.items():
        table = sorted(m for m, v in status_of.items() if v == status)
        stated = sorted(x.strip() for x in listed.replace("—", "").split(",") if x.strip())
        check(
            f"summary's {status} count equals the table",
            int(count) == len(table) and stated == table,
            f"summary {count}: {stated} / table {len(table)}: {table}",
        )

    # A migration cited as a module's evidence has to exist. A number that names no file is a claim about nothing.
    cited = set()
    for line in s.splitlines():
        if re.match(r"^\| M\d\d \|", line):
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            if len(cells) >= 4:
                cited.update(re.findall(r"\b(0\d{3}[a-z]?)\b", cells[3]))
    absent = sorted(n for n in cited if not any((ROOT / "supabase" / "migrations").glob(f"{n}_*.sql")))
    check("every migration cited in the module table exists", not absent, f"cited but missing: {absent}" if absent else f"{len(cited)} cited")

# 4. README relative links resolve
if "README.md" in files:
    links = re.findall(r"\]\(([^)#]+)\)", files["README.md"])
    broken = [l for l in links if not l.startswith("http") and not (ROOT / l).exists()]
    check("README links resolve", not broken, f"broken: {broken}" if broken else f"{len(links)} links ok")

# 5. no fabricated repository or deployment links
for name, text in files.items():
    found = re.findall(r"https?://(?:www\.)?github\.com/\S+", text)
    check(f"{name}: no repository URL claimed", not found, f"found {found}" if found else "")

# 6. no secrets committed
for name, text in files.items():
    hits = [label for pat, label in SECRET_PATTERNS if re.search(pat, text)]
    check(f"{name}: no secret pattern", not hits, f"{hits}" if hits else "")

# 7. structure: every doc has a title and headings
for name, text in files.items():
    check(f"{name}: has an H1 title", text.lstrip().startswith("# "), "")
    heads = len(re.findall(r"^#{2,3} ", text, re.M))
    check(f"{name}: has at least 3 sections", heads >= 3, f"{heads} sections")

# 8. UTF-8 and line endings
for name in files:
    raw = (ROOT / name).read_bytes()
    check(f"{name}: UTF-8 decodes cleanly", True, "")
    check(f"{name}: no CRLF", b"\r\n" not in raw, "")

failed = [r for r in results if not r[0]]
for ok, name, detail in results:
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail else ""))
print()
print(f"{len(results)-len(failed)} passed, {len(failed)} failed, {len(results)} checks")
sys.exit(1 if failed else 0)
