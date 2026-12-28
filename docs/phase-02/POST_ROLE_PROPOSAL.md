# The missing link: which role each post grants

**A proposal, not a migration.** Nothing here is applied. `position_definitions.role_code` is empty for all sixteen
posts on a database built from the migrations and the seed, and the owner decides the mapping.

## Why the link is missing

`0039` is the migration that built the chain «post → role → what the person can do»: it created the ten functional
roles, and then ran

```sql
update position_definitions set role_code = pr.role_code from post_roles pr where pd.code = pr.post_code
```

against the posts that existed **at the moment it ran**. The posts are created by `supabase/seed.sql`, which loads
*after* the migrations, so the update matched nothing and every post was created with `role_code` null. Measured on a
fresh database (193 migrations + seed, 2026-12-28):

| | |
|---|---|
| posts with a role | 0 of 16 |
| consequence for an appointment | `app.has_permission`'s `via_appointment` branch finds no role on the post and stops: the appointment grants nothing |
| consequence for routing | an appointed leader holds no role at all, so `app.my_portal()` cannot name their portal |

So today an appointment is a title. The permissions a real group leader or unit leader has are the ones somebody gave
their *account* directly, if anybody did.

## The proposal

The mapping is `0039`'s own table, reproduced — it was written from the RACI v1 (184 tasks, 825 assignments) — with the
reason for each row and the rows where a second role could argue stated as such.

| Post | Code | Title | Role it should grant | Why | Agreement |
|---|---|---|---|---|---|
| Group Scout Leader | `GSL` | قائد المجموعة الكشفية | `gsl` | Accountable for governance, finance and membership: the RACI gives the post accountability across nearly every domain, which is exactly what `gsl` carries. | clear |
| Deputy Group Scout Leader | `DGSL` | نائب قائد المجموعة | `dgsl` | Responsible across most domains, without the approvals and archiving that belong to the accountable post. | **arguable** — a deputy who acts for the group leader in their absence will, on some days, need `gsl`. The database has no "acting" flag; today the answer is that the deputy is given `gsl`'s account for that period, and that is a decision for the owner, not an inference. |
| Safe from Harm Coordinator | `SFH` | مفوض الحماية والسلامة | `safety` | Owns safeguarding, health and the consent decision. | clear |
| Youth Representative | `YR` | ممثل الشباب | **none** | A representational seat: the RACI gives it responsibility for youth participation and no operational domain. `0039` left it deliberately unset. | **arguable** — if the seat is to see the programme it needs `progression.view` or `activities.view`, and that is a new grant, not a mapping. |
| Adults in Scouting Coordinator | `ASC` | مفوض تنمية القيادات | `programme` | Leadership development runs through the programme. | **arguable** — the post could be `membership` (it administers adults) or a role of its own; `0039` chose programme. |
| Programme & Quality Coordinator | `PQC` | مفوض البرامج والجودة | `programme` | Accountable for the programme and its quality. | clear |
| Outdoor Activities & Partnerships | `OAC` | مفوض الأنشطة الخارجية والشراكات | `programme` | External activities are activities; partnerships are the same domain. | **arguable** — partnerships could be `media` (external communication). |
| Rover & Community Service | `CSC` | مفوض الجوالة وخدمة المجتمع | `programme` | Rovers and community service are programme delivery. | clear |
| Membership & Administration | `MAC` | مفوض العضوية والشؤون الإدارية | `membership` | The post that admits, records and administers members. | clear |
| Group Treasurer | `FIN` | أمين صندوق المجموعة | `finance` | Executes and records money; approval stays with the group leader. | clear |
| Unit Support | `USC` | مفوض دعم وتنمية الفرق | `logistics` | Support to units is stores, transport and equipment. | **arguable** — "development of units" reads as `programme`. |
| Logistics & Equipment | `LOC` | مفوض اللوجستيات والعهد | `logistics` | The stores. | clear |
| Family Liaison | `FLC` | مفوض العلاقات الأسرية | `logistics` | `0039` put family relations with logistics, which is a stretch: the work is guardians and communication. | **arguable** — `membership` (guardians) is the closer fit. |
| Media & Communications | `COM` | مفوض الإعلام والاتصال | `media` | Owns publication and the channels. | clear |
| Unit Leader | `UL` | قائد الفريق الكشفي | `unit_leader` | Responsible and accountable for one unit; the appointment's own scope (`leadership_positions.unit_id`) is what limits it. | clear |
| Activity Responsible | `ACT` | مسؤول النشاط | `activity_lead` | Contextual: assignable to one activity, never a standing position (`is_contextual`). | clear |

Seven rows are clear, five could argue, one should grant nothing.

## What the migration would have to do, when the owner approves it

1. One `update ... from (values ...)` over the codes above, `where pd.role_code is null` — never overwriting a role
   somebody set by hand.
2. A refusal if a code in the list is not in `position_definitions`, the way `0039` refused to run on a permission the
   catalogue did not have.
3. An audit row per post it fills (`authorization.post_role_set`, the code `0039` already uses).
4. **Nothing else.** The grant takes effect for *future* appointments and for live ones, because `has_permission` reads
   the post live. That is the reason this is the owner's decision and not the agent's: the moment the mapping lands,
   every appointment already in the table starts granting what its post says.

## The check that proves it afterwards

For each of the three leadership roles: an account holding the post and nothing else answers `app.account_roles` with
that post's role, `app.my_portal()` with `leader`, and `app.portal_access()` with the areas the role's own answer gives
— the same three measurements `0254` was built on, and the ones the screenshots have to be taken against.
