#!/usr/bin/env node
// Generates the two documents this phase owes — `docs/OFFICIAL-REFERENCES.md` and `docs/PROMISE-AND-LAW.md` — from the
// schema itself, not from a hand-written page.
//
// It applies every migration to an in-process PostgreSQL (PGlite), creates a synthetic organisation with the nine
// stages the movement has, asks the schema to build its promise-and-law register, and prints what the register actually
// contains. The numbers in the documents are therefore the schema's own answers, and the documents cannot claim a text
// exists when the table says it does not.
//
// The stages are synthetic (they are the names, not a group's rows) and the header of each document says so. No
// children's data, no member rows, nothing from a live project.
//
// Usage: node scripts/export-content.mjs          (writes docs/OFFICIAL-REFERENCES.md and docs/PROMISE-AND-LAW.md)
//        node scripts/export-content.mjs --check  (exits 1 if either file is out of date)
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.env.ASOS_ROOT ?? path.resolve(here, '..');
const migrationsDir = path.join(root, 'supabase', 'migrations');
const check = process.argv.includes('--check');

const STAGES = [
  ['cubs', 'البراعم', 4, 6],
  ['ashbal', 'الأشبال', 7, 11],
  ['zahrat', 'الزهرات', 7, 11],
  ['scouts', 'الكشافة', 11, 15],
  ['murshidat', 'المرشدات', 11, 15],
  ['mutaqaddim', 'الكشاف المتقدم', 15, 17],
  ['mutaqaddimat', 'المرشدات المتقدمات', 15, 17],
  ['jawala', 'الجوالة', 17, 26],
  ['jawalat', 'الجوالات', 17, 26],
];

const db = await PGlite.create({ extensions: { pgcrypto } });
const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
await db.exec(await readFile(path.join(root, 'tests', 'db', 'support', '00-auth-shim.sql'), 'utf8'));
for (const f of files) {
  const sql = await readFile(path.join(migrationsDir, f), 'utf8');
  try {
    await db.exec(sql);
  } catch (error) {
    console.error(`migration ${f} failed: ${error.message}`);
    process.exit(1);
  }
}

const org = (await db.query(`insert into organizations (code,name_ar,name_en) values ('doc','ألفا','Alpha') returning id`)).rows[0].id;
for (const [code, nameAr, min, max] of STAGES) {
  await db.query(
    `insert into scout_stages (organization_id, gender, code, name_ar, name_en, min_age, max_age, sort_order)
     values ($1, $2, $3, $4, $4, $5, $6, $7)`,
    [org, code.endsWith('at') || code === 'zahrat' || code === 'murshidat' || code === 'mutaqaddimat' ? 'female' : 'male',
      code, nameAr, min, max, STAGES.findIndex((s) => s[0] === code) + 1],
  );
}
await db.query(`select app.ensure_promise_law_register($1)`, [org]);

const texts = (await db.query(`
  select i.subkind, i.title_ar, i.title_en, v.revision, v.status,
         nullif(btrim(coalesce(v.payload->>'text_ar','')), '') is not null as has_text,
         (select count(*)::int from promise_law_stages ps where ps.item_id = i.id) as stages,
         app.content_is_cited('content_item', i.id) as has_reference
    from content_items i
    join lateral (select * from content_item_versions v where v.item_id = i.id order by v.revision desc limit 1) v on true
   where i.kind = 'promise_law' and i.organization_id = $1
   order by case i.subkind when 'promise' then 1 when 'law' then 2 when 'motto' then 3 else 4 end`, [org])).rows;

const stageCount = (await db.query(`select count(*)::int n from scout_stages where organization_id = $1`, [org])).rows[0].n;
const uncovered = (await db.query(`
  select s.name_ar from scout_stages s
   where s.organization_id = $1
     and not exists (
       select 1 from promise_law_stages ps
         join content_items i on i.id = ps.item_id
         join content_item_versions v on v.id = i.current_version_id
        where ps.stage_id = s.id and v.status = 'published')
   order by s.sort_order`, [org])).rows.map((r) => r.name_ar);

const bodies = (await db.query(`
  select body, count(*)::int n from reference_sources where organization_id = $1 group by body order by body`, [org])).rows;
const referenceCount = (await db.query(`select count(*)::int n from reference_sources where organization_id = $1`, [org])).rows[0].n;
const behaviour = (await db.query(`
  select l.code, l.name_ar, l.sort_order,
         (select count(*)::int from progression_level_behaviour b join scout_stages s on s.id = b.stage_id
           where b.level_code = l.code and s.organization_id = $1 and b.status = 'approved') as approved
    from competency_progression_levels l order by l.sort_order`, [org])).rows;

const BODY_NAMES = {
  egyptian_federation: 'الاتحاد العام للكشافة والمرشدات المصري',
  egyptian_association: 'الجمعيات الكشافية والإرشادية المصرية المختصة',
  wosm: 'المنظمة العالمية للحركة الكشفية (WOSM)',
  wagggs: 'الجمعية العالمية للمرشدات وفتيات الكشافة (WAGGGS)',
  arab_region: 'الإقليم الكشفي العربي',
  alpha_group: 'مناهج ولوائح مجموعة ألفا',
};

const header = (title, lede) => `# ${title}

> Generated by \`scripts/export-content.mjs\` from the schema, not written by hand. Re-run it after any migration that
> touches these tables; \`node scripts/export-content.mjs --check\` fails when this file is out of date.
>
> The database this reads is an in-process one with every migration applied and **synthetic stages** (${stageCount}
> names, no members, no children's data). It is not a live project, and no number here is a claim about production.

${lede}
`;

const referencesDoc = `${header('المراجع الرسمية — سجل المصادر الرسمية', `Every text this product publishes is meant to be traceable to an official document: an issuing body, an issue date, a
version, a link or a stored copy, and a named reviewer who accepted it. The register is the table
\`reference_sources\`; a citation is a row in \`reference_citations\` pointing at the content it supports.`)}
## The issuing bodies the register accepts

The list is closed. A seventh body is a migration that says so, not a typed row.

| code | body | sources registered |
| --- | --- | --- |
${Object.entries(BODY_NAMES).map(([code, name]) => `| \`${code}\` | ${name} | ${bodies.find((b) => b.body === code)?.n ?? 0} |`).join('\n')}

## What the register holds today

**${referenceCount} source(s).** A source starts as \`draft\` and can only be cited once a reviewer has approved it; the
approval is refused when the row has neither a link nor a stored document, because a citation is meant to be evidence.

## The rule the register enforces

\`app.cite_reference\` refuses a source whose status is not \`approved\`. That is what makes the phase's central rule —
*content with no official source stays Draft until the educational reviewer approves it* — a property of the database
rather than of a screen: a Draft source cannot end up under a published text, whoever writes the screen.
`;

const promiseDoc = `${header('Promise and law — the register and its state', `One row per text (promise, law, motto, principles), each with a versioned record and a set of stages it serves. The words
live in the version's payload, so a text approved this year can still be read as it was after it is revised.`)}
## The four texts

| text | revision | state | words | stages it serves | approved source |
| --- | --- | --- | --- | --- | --- |
${texts.map((t) => `| ${t.title_ar} | ${t.revision} | \`${t.status}\` | ${t.has_text ? 'yes' : '**no**'} | ${t.stages} | ${t.has_reference ? 'yes' : '**no**'} |`).join('\n')}

**${texts.filter((t) => t.has_text).length} of ${texts.length} written, ${texts.filter((t) => t.status === 'published').length} published.**

## Stages no published text reaches

${uncovered.length === 0 ? 'None: every stage has a published text assigned to it.' : `**${uncovered.length} of ${stageCount}** — ${uncovered.map((s) => s).join('، ')}.`}

This list is the measure of the phase. A stage appears here until a text is written, approved against an official
source, published, and assigned to that stage — four separate acts, by design, and none of them done on the
organisation's behalf.

## The workflow a text moves through

\`draft\` → \`technical_review\` → \`educational_review\` → \`approved\` → \`published\` → \`archived\`

Each step asks for its own permission (\`curriculum.submit\`, \`.review\`, \`.approve\`, \`.archive\`); approval is refused
without an approved source and without words; an approved payload cannot be rewritten in place, and a correction is a
new revision that names the one it supersedes.

## The second axis: how far a learner has travelled

Separate from the evidence state, and never merged with it. An expected behaviour per level per stage is content: it
starts empty and is written and sourced by the reviewer.

| level | approved behaviours (of ${stageCount} stages) |
| --- | --- |
${behaviour.map((l) => `| ${l.name_ar} (\`${l.code}\`) | ${l.approved} |`).join('\n')}
`;

const write = async (name, content) => {
  const file = path.join(root, 'docs', name);
  if (check) {
    const current = await readFile(file, 'utf8').catch(() => '');
    if (current !== content) {
      console.error(`${name} is out of date — run node scripts/export-content.mjs`);
      process.exitCode = 1;
    }
    return;
  }
  await writeFile(file, content, 'utf8');
  console.log(`wrote docs/${name}`);
};

await write('OFFICIAL-REFERENCES.md', referencesDoc);
await write('PROMISE-AND-LAW.md', promiseDoc);
console.log(`${files.length} migrations applied; ${referenceCount} reference(s); ${texts.filter((t) => t.has_text).length}/${texts.length} texts written`);
