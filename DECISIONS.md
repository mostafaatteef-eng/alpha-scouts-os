# DECISIONS.md — ALPHA SCOUTS OS (ASOS)

## ADR-CAMP-03 — who opens a camp's registration, and why the screen offers no button yet (2026-12-31)

**Context.** The Phase 04 gate measured a camp that never leaves `draft` (ASOS-04-031). The cause is configuration, not
code: the published `activity` workflow carries one edge — `draft → approved` with `activities.update` — and
`self_approval_allowed: false`. There is no `approved → open` and no `open → closed`.

**The owner's answer, in the order he gave it.** First «سيبها زي ما هي» (leave the workflow as published). Minutes later
he named the post that opens registration — **قائد المجموعة الكشفية / قائدة المجموعة الإرشادية** — and then sent the
five-level structure he wants the whole system to carry: مؤسس المجموعة → قائد المجموعات → قائد المجموعة الكشفية /
الإرشادية → قائد الفرقة → مساعد قائد الفرقة, with each level inheriting the one below.

**Where the product stands until the hierarchy lands.**

- The screen shows the moves the published workflow allows and no others. From `approved` it says «مفيش خطوة تالية متاحة
  لحسابك من الحالة دي.» and offers no button. That sentence is the configuration speaking, not an error.
- Opening registration, participant registration and the guardian-consent step are **not defects**: they wait on the
  hierarchy decision above, and they arrive with it.
- The permission the edge will carry is `activities.approve` — the one held today by exactly `admin` (level 1) and `gsl`
  (level 3). A unit leader does not hold it, which is the separation the owner asked for. A new `activities.open` code
  was rejected: it would also need the shell's capability list changed, for a distinction the existing code already makes.

**Consequence.** The workflow stays as published until the five roles exist; changing it earlier would let a post the
owner has not defined yet open registrations for every activity kind, because the workflow is shared, not camp-only.

## ADR-COPY-02 — the empty state carries the state, the gate carries the rule (2026-12-29)

**Context.** After the sweep the owner removed the advice itself («شيل كل التعليمات دي أصلا»), removed the preview badge
(«شيلها»), renamed the administrator («مش اسمه موظف، اسمه مدير النظام»), and asked that the rule be enforced by the build
rather than by whoever remembers it («سيل التعليمات دي في السيستم كله»).

**1. No instruction sentences in an empty state.**

- *Alternative:* keep one helpful line per state — a retry hint, or a line telling the reader to call the administrator.
- *Chosen:* the state and nothing else. The state line names the thing («مفيش أعضاء لسه»); a failed read says what failed
  («مقدرناش نقرا البيانات»); the buttons that open the way forward stay.
- *Why:* the owner's words, twice: first that a real product tells the reader what is there, then that the advice itself
  should go. An empty screen with two sentences is still a screen explaining itself.
- *Cost:* a person who hits a transient failure is no longer told to retry. The retry controls are on the screens that
  have them; where there is none, the next navigation is the way out.

**2. The preview badge is removed, not renamed.**

- *Alternative:* «نسخة تجريبية» → «نسخة أولية», or leave the badge and let the empty states explain.
- *Chosen:* gone, with its key and its branch. Nothing takes its place in the header.
- *Why:* the empty states already tell a person where they are and what to do; the badge only told them the build was
  not real. It was the last sentence of that kind in the product.
- *Cost:* a visitor to a build with no backend no longer learns from the header why every screen is empty. The screens
  still say it, in the state line.

**3. «مدير النظام», everywhere a person reads it.**

- *Alternative:* keep «مسؤول النظام» and accept two names for one role.
- *Chosen:* «مدير النظام» in 29 sentences and in the role label on the accounts screen. English keeps "system
  administrator". «مسؤول» survives only where it names a different responsibility (مسؤول التواصل، مسؤول مالي، بند من غير
  مسؤول). No table, column, migration or identifier renamed.
- *Why:* the owner corrected it directly: «مش اسمه موظف، اسمه مدير النظام».
- *Cost:* the import parser still accepts «مسؤول» as a CSV role value, because a file someone already prepared must keep
  importing. The schema still says `staff_accounts`. That is deliberate: what a person reads changed, what the database
  is called did not.

**4. The rule is a script, run by `npm run verify`.**

- *Alternative:* a written rule in `AGENTS.md` and a careful reviewer.
- *Chosen:* `scripts/check-copy.mjs`, eight banned families, file and line on failure, in the verify chain before a push.
- *Why:* this class of sentence survived four review passes because it never says one keyword twice; a gate does not get
  tired.
- *Cost:* the gate reads strings, not screens, so a sentence assembled at runtime from fragments can still slip through,
  and a legitimate use of a banned word (a module path, a thrown error, a translation key) has to be excluded by shape
  or by an allow entry. Both exclusions are visible in the script rather than hidden in a reviewer's memory.


## ADR-COPY-01 — the product says what it has, never how it was made (2026-12-29)

**Context.** The owner asked for every sentence that signals a machine-made system to leave the product
(«عاوزك تشيل كل الكلام و الجمل اللي تدل ان السيستم معمول بالذكاء الاصطناعي»). The bundle held defensive honesty —
sentences that named the database or the connection state, and sentences promising that no invented data was shown — in
58 state strings and a dozen bodies, plus a preview badge, a portal-home status card and three English documents written
in the voice of the side that produced them. Those sentences are not repeated here: this archive records the decision,
not the words that were removed.

**1. The not-configured state keeps its meaning and loses its cause.**

- *Alternative:* leave the state silent (an empty screen with no sentence), or keep naming the missing database.
- *Chosen:* the screen title is «مفيش بيانات للعرض» / "Nothing to show yet"; where the screen has room to explain, it
  says what the screen is for, not why it might be unavailable.
- *Why:* a reader needs to know why a screen is empty and what to do next. What a build is missing is a fact about the
  build, not about their work, and it is the sentence that made the product read as unfinished software.
- *Cost:* the state no longer tells a developer which environment variable is missing. That information now lives where
  it belongs — `docs/DEPLOYMENT.md` and the repository's own checks — not on a screen a scout leader reads.

**2. Development data is still marked, in a product's words.**

- *Alternative:* remove the sample-data label with the rest of the machine-made copy.
- *Chosen:* «بيانات تجريبية» / "Sample data" where «بيانات صناعية» / "Synthetic data" stood, and the top-bar badge reads
  «نسخة تجريبية» / "Preview version" instead of a line naming the server.
- *Why:* AGENTS.md rule 8 requires development data to be marked; that rule is the owner's own and is not weakened by
  this change. A label can be honest without being a confession: "sample data" is what a product says.
- *Cost:* the badge no longer names the technical reason a build is unconfigured, and the word «تجريبية» is the same one
  used for a trial. If the owner wants the badge gone from the deployed site altogether, that is a product decision, not
  a copy one, and it costs the rule-8 marker.

**3. Four dead keys were deleted rather than reworded.**

- *Alternative:* rewrite `status.designSystemReady` and `status.databaseUnverified` into sentences a screen could show.
- *Chosen:* deleted from both locales. No component reads them; the locale ratchet checks the code-to-locale direction,
  so a key nothing asks for is dead weight that still ships its text in the bundle.
- *Cost:* if a future status card wants them it writes its own copy. Nothing references them, so nothing breaks.

**4. The engineering documents keep their technical voice; only the product's voice changed.**

- *Alternative:* rewrite `AGENTS.md`, `ARCHITECTURE.md` and `DECISIONS.md` too.
- *Chosen:* README, `IMPLEMENTATION_STATUS.md` and `CHANGELOG.md` now speak as the project ("the deployment side", "this
  repository"); the constitution and the technical records keep the working vocabulary the owner's own instruction of
  2026-12-26 uses, including the word "agent".
- *Why:* the owner's instruction is about what a reader of the product sees. A constitution that names the roles doing
  the work is a governance document, and rewriting it would misquote his own rules.
- *Cost:* the two registers now differ on purpose. Anyone reading README next to AGENTS.md will see it, so the split is
  recorded here rather than left to be rediscovered.

## ADR-DS-03 — the certificate is one paper, and its words belong to the member (2026-12-28)

**Context.** The owner rejected the first certificate set («الشهادات تصميمها ضعيف») and then approved, one round at a
time, a single illustrated sheet: frame and knots, a stamped emblem, warm paper, a watermark, an organised contour
field, a real QR, two signature blocks, and a sentence whose verb and rank follow the member's record. Five decisions
in that work are worth keeping, and each one cost something.

**1. The seal is the group emblem stamped in ink, not a ring with text.**

- *Alternative:* the ring seal with «ختم المجموعة» inside it, which is what the first version drew.
- *Chosen:* the emblem itself, cropped from `logo-horizontal-teal.png`, recoloured to `#123D40`, given uneven coverage,
  starved patches, specks, a bleed halo and 1.6° of rotation — pressed ink, not a vector badge.
- *Why:* a circle of type reads as a placeholder where a stamp reads as authority, and the emblem is the group's own
  mark; the owner asked for it in those words.
- *Cost:* `design/certificates/emblem-ink.png` is a derived file. If the emblem is ever redrawn, this must be
  regenerated from it, or the seal keeps an old logo forever. The seal now carries no words at all, so it identifies the
  group only to someone who knows the emblem. Below about 20mm the ink treatment stops reading as ink and starts reading
  as noise, so it must not be shrunk.

**2. Warm paper, a watermark of the emblem, and a contour field that stays out of the text.**

- *Alternative:* flat white paper with the compass and the contour lines behind the type, as drawn first.
- *Chosen:* a radial warm wash (`#FFFDF6` fading out), a grain at 6.8%, a 128mm watermark of the same emblem at 3.5%,
  and evenly spaced sine waves in one direction, split clear of the logo and of the seal/QR bands. The compass is gone
  from the background.
- *Why:* the compass competed with the title and the contours wandered across the sentence. The brief was that nothing
  may lower the contrast of the title, the name or the signature rules.
- *Cost:* the watermark spends contrast — paper `#FFFDF6` becomes `#F7F6F0` at its darkest, so title and name fall from
  11.68:1 to 10.97:1 and teal body text from 6.25:1 to 5.87:1. Still well clear of 4.5:1, but the headroom is now spent:
  a darker watermark, a darker paper or a heavier grain is not free. The grain is a full-page SVG filter, so it costs
  render time on every sheet, and above roughly 7% it reads as dirt rather than as stock.

**3. The QR is real or it is absent.**

- *Alternative:* no QR (the verification code alone), or the drawn square that the design preview had and the product
  did not.
- *Chosen:* `qrcode-generator` (MIT, no canvas, no DOM) encodes the public check page with this certificate's own two
  numbers — `#/verify?s=…&c=…` — and the verify page reads both and answers on arrival. The rendered PNG was decoded to
  prove the payload.
- *Why:* a decorative square on a document that claims to be checkable is worse than no square: it invites a scan that
  proves nothing.
- *Cost:* a runtime dependency, 8.5 KB gzipped, in the lazy `CertificateSheet` chunk (the main bundle is byte-identical).
  A 22mm code is at the edge of what a cheap camera reads off a wall, so it cannot shrink further. And which designs draw
  it is a hard-coded list until a template flag can exist without a migration — a new design that wants a QR needs a code
  change, not a setting.

**4. One function decides a gendered verb.**

- *Alternative:* a second template per gender, the issuer typing the verb, or deriving it from the member's name.
- *Chosen:* `certificateVerb('completed'|'performed'|'participated', gender)` in `src/core/certificates/wording.ts`.
  A design carries `{verb:completed}`; `resolveWording()` fills it from `snapshot.memberGender`, frozen at issue.
- *Why:* a second template doubles every design and every field edit; a typed verb invites the wrong form on the paper;
  a name is not evidence of a gender.
- *Cost:* one more snapshot field for the issue function to write. A record with no gender prints the masculine form —
  which is only "correct" in that it is what the paper did before. It is a compromise, not an answer, and it only
  improves as records are filled in. A gender corrected later does not rewrite certificates already issued, by design.

**5. One function decides the rank wording.**

- *Alternative:* store the finished rank name twice per rank (masculine and feminine), or compose the label in the form.
- *Chosen:* `rankName()`/`rankLabel()` compose the label from the stage in both spellings plus the level, feminising the
  ordinal with the stage («كشاف ثانٍ» / «مرشدة ثانية»). The feminine stage is **read from the record**, never derived.
- *Why:* the ordinal and the stage have to agree; composing from the parts means the feminine column holds one word, not
  a sentence, and the two can never drift.
- *Cost:* three snapshot keys instead of one name, and the record's stage must hold the member noun («كشاف»), not the
  stage's collective name («كشافة»), or the masculine label is wrong. The feminine vocabulary is the organisation's; this
  module reads it and cannot correct it. Past level ten the ordinal is dropped rather than guessed, and a rank with no
  stage prints nothing at all rather than a bare «رتبة».

**What a certificate now is.** One sheet that carries the group's own stamp, and every word on it that can change with a
person — the verb, the rank, the ordinal — comes from that person's record through a single function, frozen at the
moment of issue, with a code that scans to a page that answers whether the paper is genuine.

## ADR-DS-02 — the certificate frame is one SVG, and the preview renders a real QR (2026-12-28)

**Context.** The owner rejected the first certificate set as weak. The redesign draws the ornament (knotted rope
corners, topographic contours, compass, camp) as a single landscape SVG rather than as CSS shapes or a bitmap, and
the verification block needed a scannable code in the preview, not a drawn square.

**Decision.** `design/certificates/frame.svg` (copied to `public/branding/certificate-frame.svg`) is the whole
illustration: petrol line work, gold hairlines, the logo's own tent and pine shapes at the foot. It is applied as a
background image by `.cs-sheet[data-template="alpha-illustrated"]`, so the field model, the editor and the print
path are untouched and the ornament is reversible by deleting one stylesheet block. `qrcode` is a **devDependency**
used only by `design/certificates/preview.mjs`; it never enters the app bundle (`check-bundle` scans `dist`, and the
preview is not part of the build). The product keeps rendering its own verification code through the existing path.

**Cost accepted.** Two files hold the same SVG (source and `public/`), so a change must be copied to both; the
preview script does the copy with `cp`. A PNG export of the frame would have been smaller but would not scale to A4
at print resolution.

## ADR-DS-01 — the Phase 01 palette, adopted with two measured corrections (2026-12-28)

**Context.** The owner's Phase 01 prompt proposes five colours and asks that contrast and readability be verified
before any of them is adopted. The palette confirmed on 2026-12-26 (`#0C5158` teal, `#FBC854` gold, `#E5DDD5` paper)
came from the brand PNGs; the Phase 01 prompt is the owner's own instruction to evolve it.

**Decision.** Adopt the proposed five as the base of the system. Two of them cannot carry the roles their names
suggest, so each keeps the role it passes and gains a measured partner for the role it fails:

| Role | Value | Measured | Verdict |
|---|---|---|---|
| Text | `#202B33` | 12.80 on Stone | adopted as proposed |
| Dark surface / headings | `#123D40` | 10.53 on Stone, 11.88 with white | adopted as proposed |
| Fill, white label | `#247B75` | white on it 5.04 | adopted as proposed |
| Teal text on light | `#1D6A65` | 5.64 on Stone | correction: `#247B75` is 4.47, under AA 4.5 |
| Accent fill | `#C7A15C` | 4.91 on Petrol | adopted as proposed |
| Gold text on light | `#6E5518` | 6.26 on Stone | correction: `#C7A15C` is 2.14 |

**Why not keep the December 26 values.** The owner asked for this palette in writing and asked for the measurement
first; the older values were confirmed from the logo artwork, not chosen for a UI. The logo itself is untouched
(rule 18).

**Cost of reversing.** One file: `design-system/tokens.json`, then `node scripts/build-tokens.mjs`. No screen holds a
literal colour, so the whole product follows in one commit.


## ADR-M08-01 — a cancellation returns the fees, and money is reversed, never deleted

**Decided 2026-12-27** by the module agent under the owner's requirement («إلغاء نشاط واسترجاع رسومه … الفلوس المدفوعة
على نشاط ملغي مش بتترجع»), and recorded here because it is reversible only by changing behaviour people will have seen.

- **What cancelling does.** One transaction: the activity is marked `cancelled` with a reason, the time and the person;
  every `registered`/`waitlisted` registration is cancelled with the same reason; every fee charged for the activity is
  released; the registrants with an account are notified through `notifications`; the audit row carries the counts and
  the money.
- **How the money is returned.** By the ledger's own rule (M13, `REQUIREMENTS.md` §M13): a payment is never deleted, it
  is **reversed** with a reason, and the receipt stays with the payer. An invoice that was not paid is **voided** with
  the cancellation reason, keeping its serial so the numbering stays gapless. The fee charge row is marked `released`,
  never removed, so "what did this cancellation cost us" is answerable.
- **Who may cancel.** The published activity workflow decides the edge and its permission (0052), exactly as for every
  other move; `app.transition_activity` refuses `cancelled` outright (0129) so the money cannot be skipped by taking the
  generic door. When money was actually paid, the caller must also hold `finance.approve` — the permission 0098 already
  requires to reverse a payment — and the refusal happens **before** anything is written.
- **Which year a fee is invoiced in.** `app.activity_fee_year`: the organisation's current year, else the year that
  contains today. When no year exists the charge is refused (`membership_year_missing`) rather than guessed.
- **Alternatives considered.** (a) A refunds table of our own: rejected, it would be a second ledger. (b) A credit note
  instead of a reversal: rejected, a credit leaves the money in the ledger as if it had been earned. (c) Cancelling
  through the generic transition and releasing fees afterwards: rejected, two paths, and the second one can be skipped.
- **Cost of reversing.** Returning the fees differently (for example keeping a deposit) is a change to `0128`'s
  `app.activity_cancel`, not to any screen.


## ADR M05-1 — the promotion target is the age ladder, not a choice (2026-12-27)

**Assumed:** the curricula state one transition rule between stages, and it is age: 7–11 / 11–15 / 15–17 / 17–26
(`0080f`, `app.member_programme_level`). No attendance, service, test or leader recommendation is a condition, and the
owner confirmed that reading on 2026-12-27 («الاول»).
**Decision:** the promotion action takes **no target stage**. It moves the scout to the stage their birthday puts them
in, and the leader chooses only the unit inside that stage. The action refuses (`stage_not_due`) when the placement
already agrees with the age, which is also how a double press is refused. A stage the scout's age does not put them in
cannot be reached from the screen, because the server never offers it.
**Alternative considered:** a free choice of destination stage, with the age shown as a warning. Rejected: it makes the
ladder advisory, and two scouts of the same age could then sit in different stages with no rule to say which is right.
**Cost of reversing:** one parameter (`p_to_stage`) and one check in `app.promote_member_stage` (0125); the table, the
screen and the tests stay.

## ADR M05-2 — the act is gated on `progression.update`, the code a leader actually holds (2026-12-27)

**Assumed:** the role templates (`0012`) grant `%.view` / `%.create` / `%.update` only, so `progression.manage` has no
holder in production. `0080f` asked for `.manage` alone: every leader's award button was refused, and the screen worked
for the administrator and nobody else — the defect `AGENTS.md` records as «a permission that nobody holds closes the
screen to everybody».
**Decision:** one predicate, `app.can_advance_programme(unit)` = `is_admin() or has_permission('progression.update') or
has_permission('progression.manage')`. Both acts (the stage move and the rank award) call it, and the `progression` key
in `app.my_capabilities` is widened by the same expression, so the menu entry and the button cannot disagree. No new
permission code is added and no role gains anything: `progression.update` was already granted to `leader` and `admin`.
**Cost of reversing:** one function and one line in the capabilities door (0125).

## ADR M05-3 — a move may be backdated, never future-dated (2026-12-27)

**Assumed:** a promotion is often agreed on one day and written on another, and the record is what a certificate, a
report and the next rank's clock read.
**Decision:** the effective date is an input. It may be today or earlier, and it is refused (`effective_on_future`) when
it is in the future: the product records promotions, it does not schedule them. **Eligibility is still evaluated on the
day the move is recorded** — the same numbers `app.programme_state` computes — so a backdate does not re-open a
condition that is unmet today, and the note beside the record is where the reason for the date goes.
**Cost of reversing:** allowing a future date is one comparison removed; the consequence is that a promotion would exist
before it is true.

## ADR M05-4 — a mistake is reversed, and the record stays (2026-12-27)

**Assumed:** the leader who moves a scout is also the person who notices the move was wrong, and by then the scout is no
longer in that leader's unit.
**Decision:** `app.reverse_member_stage` puts the scout back, requires its own reason, marks the original row
`reversed_on` / `reversed_reason` and never deletes it. The permission is asked on **either** unit — the one that holds
the scout now or the one they came from — so the correction stays with the people who ran the move. The unique index
that makes a double press impossible is partial (`where reversed_on is null`), so a corrected move can be made again
while both rows remain in the history.
**Cost of reversing:** a delete instead of an update, which would lose the fact that the move ever happened.

## ADR M05-5 — one panel, one read, and the roster updated from the write's answer (2026-12-27)

**Assumed:** the leader's screen already derives the rank panel from `app.programme_state`, and a second source for the
same facts is how a screen ends up showing a stage the database no longer holds.
**Decision:** the panel reads one answer (`app.member_advancement`, 0125: placement, age level, target, units with their
numbers, and the whole history), and the write returns the scout's new `programme_state`, which the roster beside it
applies at once. The panel writes no sentence the database wrote: refusals arrive as codes with their numbers and the
sentences live in the locales.
**Cost of reversing:** small; the panel is a component of its own (`src/app/pages/StageAdvance.tsx`) and is mounted in
`Progression.tsx` by two lines.
 — ALPHA SCOUTS OS (ASOS)

## 2026-12-27 — M19 database target and migration gate

**Target:** the alpha-scouts-os Supabase project configured by supabase/config.toml and the VITE_SUPABASE_URL runtime secret. Migrations 0121–0123 are Supabase-specific: they rely on Supabase Auth, Storage and the app authorization functions.

A separate Neon database also labelled alpha-scouts-os contains the asos schema and belongs to a different V0.2 deployment path. It is **not** a target for these Supabase migrations. Never apply 0121–0123 to that Neon database.

**Production gate:** no live Supabase migration has been run from this session. The workflow .github/workflows/supabase-migrations.yml provides a manual, guarded workflow. It requires the repository Actions secret SUPABASE_DB_URL, runs preview-only when confirm_production=no. Only after reviewing that output should the operator run it again with confirm_production=yes to apply. The apply run repeats the preview immediately before the change. Use a direct PostgreSQL connection URL; do not paste credentials into chat or commit them.

## 2026-12-27 — member documents are external links only (B-04, 0122)

**Owner decision:** store a typed record containing an HTTPS URL, description and document date. Do not upload file bytes, create a storage bucket, proxy downloads, or issue signed URLs. Anyone who has the external URL may be able to open it; the system cannot verify availability. Medical and safeguarding documents remain outside this general member-document screen. Reversal requires a new owner decision and a reviewed storage/security/retention design.


## 2026-12-27 — executive dashboard analytics uses one aggregate contract (0100)

**Decision.** Extend `public.dashboard_summary(uuid)` rather than create a parallel analytics engine. The function remains `STABLE SECURITY INVOKER`; every underlying table continues to apply its existing grants and RLS. The payload contains aggregate counts and weekly unit/stage buckets only, never member identifiers, names, birth dates, guardian details or health data.

**Attendance definition.** Reuse the definition already established in 0060: only meetings that have started count; `present` and `late` are attendance; the denominator is eligible member-meeting pairs from `joined_on` onward; a missing register row remains in the denominator and is surfaced separately as `unrecorded`. The chart window is the latest 12 Cairo weeks. The UI can narrow this returned data to the latest 4, 8 or 12 recorded weeks, and by stage/unit; it cannot infer weeks with no meetings.

**What is not inferred.** Historical membership growth is not charted because the current member model has no immutable membership-event history. Rank history, approved badges and journey steps are intentionally excluded from the shared summary because authenticated users do not have direct SELECT grants. Do not broaden table grants just to populate dashboard metrics; a future dedicated aggregate-only RPC requires its own reviewed authorization gate. No competency or academic-grade metrics are inferred. Financial and safeguarding details are not included in the general dashboard. The activity capacity chart covers the five upcoming activities returned by the existing summary; the headline totals cover all upcoming activities.

**Exports.** CSV export contains aggregate metrics and filtered weekly attendance only. Print uses the browser's print-to-PDF path. A native XLSX/PDF report-generation pipeline and saved views are not claimed as implemented in this increment.

**Compatibility.** The parser accepts the pre-0100 summary payload and marks analytics as pending until the migration is applied. This prevents a frontend-first deployment from presenting missing analytics as real zeroes or failing the existing dashboard.

## 2026-12-27 — `paid` means "nothing left to ask for", and a credit note can get there without money (M13, 0120)

**القرار: مفيش حالة `settled` جديدة، والتغيير عرض بس.** An invoice whose balance reaches zero through a credit note is
`paid` in the database — the state answers "does anything remain to collect", and the answer is no. What changes is the
**label**: the invoices screen reads «مسددة بإشعار» when nothing was paid and something was credited, instead of telling
the officer that cash came in. A fourth state would have been a second fact to keep consistent across the balance, the
arrears and the reversal path, for a difference that is a sentence. Reversal cost: none — the state is unchanged and the
sentence is one locale key.

## 2026-12-27 — recording and approving are separated in code, and not yet in the roles (M13, 0098)

**الكود بيفرّق، والأدوار لسه لأ.** `finance.approve` gates a discount, a credit note and a payment reversal;
`finance.create` / `.update` gate recording. Today the `admin` role holds both, so one person records and approves in the
same minute and the separation is a rule with no second person behind it. That is deliberate and recorded rather than
"fixed" by inventing a role: when a **finance officer without approve** is designed, the code is already the thing that
enforces it, and nothing here needs to change. Building the role now would be designing a permission model the owner has
not asked for (AGENTS.md §10: a role that fails the "does a leader need it" question goes to the owner, not to us).

## 2026-12-27 — the waiting room is data, and a shared concept is never a code convention (0095)

**١. فرقة الاستقبال بيعرّفها المالك، والكود `INTAKE-<stage>` بقى default للتوافق مش قاعدة.** The owner names a stage's
waiting room on the distribution screen; `app.set_intake_unit` stores it in the configuration store
(`members`/`intake_units`) and `app.unit_distribution` reads it. A unit whose code is `INTAKE-<stage>` is still
recognised when nothing is designated, so organisations that already follow the convention keep working. This replaces
the code-only rule in the 0094 entry below, which stays as the record of what was decided then.

**٢. أي مفهوم مشترك بين شاشتين بيتعرّف في الداتا، مش في اصطلاح كود بيتخمّه كل واحد لوحده.** The defect this closes was
not a wrong line of SQL: the screen and the import both needed "which unit is the waiting room", and each guessed its
own code convention (`INTAKE-` in one, `UN-` in the organisation's own units). Nothing wrote the convention in a place
both could read, so on the live database every stage counted zero while 38 members sat in their waiting rooms. A shared
concept belongs in a row that one side writes and the other reads — never in a string both sides are expected to
reconstruct. When a second consumer appears, the definition moves to data before the second consumer ships.

## 2026-12-27 — an intake unit is recognised by its code, not by a new column (0094)

**The problem.** `members.unit_id` is `not null` (0004), so the schema has no "unassigned" state. Forty imported members
are in a unit from the moment they are registered, and the screen that distributes them has to know which unit is the
waiting room rather than a real unit.

**Decision (assumption, reversible):** a stage's intake unit is the unit whose code is `INTAKE-<stage code>`, computed
by `app.intake_unit_code(text)`. One function, used by every read (`app.unit_distribution` marks the row with
`is_intake` and returns the stage's `stage_intake_code`), so the screen never builds the string itself. The distribution
screen creates that unit for a stage that has none, with the code it was given and a name the interface writes, and
shows the code in the empty state so the rule is visible rather than hidden.

**Why not a `units.is_intake` column**, which is the cleaner model: the owner's instruction for this work was a UI change
on a backend that already supports it, with no schema change unless the audit trail genuinely had nowhere to live. It
did have somewhere to live (`audit_events`, 0027), so the migration carries functions only. A boolean column would also
need a partial unique index to stop two intake units in one stage, and a backfill for units that already exist — three
schema changes and a data change, against one convention.

**What it costs, and how to reverse it.** A unit named with that code by hand is treated as an intake unit; a unit
renamed later stops being one. The reversal is small and additive: add `units.is_intake boolean not null default false`,
set it for the rows whose code matches, add `unique (section_id, stage_id) where is_intake`, and change `is_intake` in
`app.unit_distribution` to read the column. No screen changes: the interface reads `is_intake`, never the code.

**A second assumption, same file.** The intake unit is created with `capacity = 500` (`INTAKE_CAPACITY`), the ceiling
`units.capacity` allows. A waiting room whose capacity could refuse a registration would be a defect; the number is a
constant in one module with that sentence beside it.

**Why a migration at all, when the work was called a UI job.** One function cannot be avoided: a bulk move must be one
transaction, and its capacity checks must see the rows written earlier in the same act. A single `update` statement run
from the browser evaluates every row against one snapshot, so a unit with two places left would accept twelve members
and the trigger would never fire. `app.members_move` writes one row per statement inside one transaction, which is the
only way to have both all-or-nothing and a real capacity count. Nothing in it alters a table, a column or a row of
data.

## 2026-12-27 — health data is encrypted, and the key is not in the repository (0083)

**Decision (owner):** the four `_enc` columns on `member_health` hold ciphertext. Encryption is `pgcrypto`
(`pgp_sym_encrypt`), which ships with PostgreSQL and with Supabase.

**Where the key lives — and where it must not.** The first draft read it from `current_setting('app.enc_key')`. That is
a hole: a setting made at database or role level is readable by any session of that role, so
`select current_setting('app.enc_key')` would have handed the key to whoever asked. The key now sits in
`app.encryption_keys`, a table in the `app` schema with row level security enabled **and forced**, **no policy at all**,
and no grant to any client role. The only reader is `app.enc_key()`, a `security definer` function owned by the
migration's role. `authenticated` and `anon` hold no `select` on the table and no `execute` on the function, and the
application administrator is refused on the table as well.

**The deploy step:** one row, written once, **by the deploy agent** — not by the owner, not by the application, not by a
migration, and never in the repository. The agent generates 48 random bytes, runs
`insert into app.encryption_keys (id, key_material) values ('health', '<generated>');` once, and **does not print the
key in any report or log**. The row is verified with `node db/scripts/check-encryption-key.mjs`, which reads the
**length only** — never the value — and also proves no client role can reach the table or the function.

**What this protects against, and what it does not.** The key lives in the same database as the ciphertext, so this
encryption protects against **reading the rows through the interface** — an over-broad grant, a misconfigured policy, a
screen that should not have shown a field — and against anyone who gets a partial dump of `member_health` alone. It does
**not** protect against a **full database dump** taken together with the key row. That is accepted: the threat this
guards is a permission mistake in the product, not a total compromise of the database host. Saying it plainly here is
the point; a security claim that hides its boundary is worse than no claim.

**Reset and seed must not touch it.** `supabase db reset` drops and rebuilds the database, which destroys the key row
and with it every encrypted record — that is a property of a reset, not of this table, and it is why a reset is never
run against a project holding real records. `supabase/seed.sql` contains no `drop` and no `truncate`, and
`app.encryption_keys` is never seeded: a key that a seed file could recreate would be a key in the repository.

**Why not application-side encryption:** the product is a static site on GitHub Pages. Any key in the client is a
public key, so encryption in the browser protects nothing.

**Why it fails closed:** `app.enc_key()` raises when the setting is missing or shorter than 32 characters. There is no
`coalesce`, no `try/catch` that falls back to plain text, and no path that writes a row the database could never read
back. A column named `_enc` that holds plaintext is worse than an honest column, because the name tells every reader
the data is safe.

**The consequence that has to be said out loud:** **losing the key loses the data.** The ciphertext is not recoverable
without it, so any backup that holds these rows must be paired with a backup of the key kept somewhere else. A restore
without the key restores unreadable bytes.

**National ID:** not stored. The owner decided (same day) that no national ID is kept for now — no screen shows it and
no operation needs it. `members.national_id_enc` stays empty by policy; a future feature that needs it arrives with its
own permission (`members.view_national_id`) and its own migration.

**Verification:** the in-process database used by `db/scripts/verify-schema.mjs` loads pgcrypto as a contrib module, so
the checks read the stored bytes and prove they hold no plaintext, prove the round trip through the gated function, and
prove the fail-closed refusal. Nothing about the encryption is asserted only in production.


## 2026-12-27 — three product decisions that shape what is not built

| Decision | What it closes | What it means in the code |
|---|---|---|
| **Guardian consent is removed** | B-10, B-29 | No consent step in enrolment or event registration, no consent screen, no legal wording authored by us. `consents` stays in the schema, unused and undeleted. |
| **Documents are external links** | B-04 | An attachment is a URL with a description and a date. No bucket, no storage cost, no upload path. A link works for anyone holding it and the system cannot verify the file still exists. |
| **No public application form** | B-30, B-31 | Applications are entered at the office. `otp_delivery` stays `none`, the public window stays closed, and no verification code is sent. The queue, review and approval screens are the route that serves counter entry. |

The three were open blockers whose decision belonged to the owner, not to the implementation. Each one had a built part
that did not depend on it, and that part was kept.

Every reversible assumption made while building, per rule 17. Each entry: what was decided, why, what was rejected, what it costs to reverse, and whether the owner has confirmed it.

**Status legend:** `assumed` (made by the build team, awaiting review) · `confirmed` (owner agreed) · `superseded` (replaced by a later ADR).

Stage 0 decisions were all open. **ADR-021 to ADR-023 were made in stage 1**, and the palette is now confirmed by the owner.

---

### ADR-001 — Stack: Next.js + TypeScript
**Status:** assumed · 2026-12-26
**Decision:** Build the application as a Next.js (App Router) TypeScript monolith with React Server Components.
**Why:** One codebase covers server rendering, forms and PWA; it is the fastest path to a bilingual, RTL, mobile-first admin product with a small team; it deploys on the free tiers of several providers; and it can be built and tested entirely from a Linux environment without paid tooling.
**Rejected:** Laravel/PHP (excellent for CRUD, but a second language and a heavier hosting story on free tiers); Django (strong admin out of the box, but the four custom portals and RTL design would be hand-built anyway); separate React SPA + API (two deployables, more cost and more failure modes at this scale).
**Reversal cost:** Medium if changed before module M05; high after M10 (UI and services are already written). The data model survives any of these choices.

### ADR-002 — Database: PostgreSQL
**Status:** assumed · 2026-12-26
**Decision:** PostgreSQL as the only database, in production and in tests.
**Why:** Relational integrity for finance and membership, real transactions, row-level security as a defence in depth for rule 14, and free tiers that survive 5,000 members.
**Rejected:** MySQL (weaker constraint and JSON ergonomics here); SQLite for production (single-writer limits with concurrent leaders taking attendance); a serverless key-value store (finance needs joins and transactions).
**Reversal cost:** High after migrations exist. This is why it is decided before any schema is written.

### ADR-003 — ORM: Drizzle with SQL migrations
**Status:** assumed · 2026-12-26
**Decision:** Drizzle ORM, schema in TypeScript, migrations as reviewable SQL files.
**Why:** Typed queries without a black box; migrations are plain SQL that a database engineer can read and that survive an ORM change; better control of indexes and constraints, which this domain depends on.
**Rejected:** Prisma (heavier runtime, migration model less transparent for triggers and partial indexes); raw SQL everywhere (no type safety across 24 modules).
**Reversal cost:** Medium — confined to the data layer.

### ADR-004 — Authentication: first-party credential auth
**Status:** assumed · 2026-12-26
**Decision:** Own auth: Argon2id password hashing, server-side sessions stored in PostgreSQL, HTTP-only `Secure` `SameSite=Lax` cookies, TOTP MFA mandatory for administration and finance roles, invitation-based account creation.
**Why:** No per-user cost from an identity SaaS (the requirement is minimum operating cost); full control over the Arabic login experience; member and parent accounts are numerous and low-value to an attacker, while admin accounts are few and protected with MFA — a proportionate model.
**Rejected:** A hosted identity provider (free tiers cap monthly active users, which 1,000 accounts would approach); magic-link-only login (parents may not check email reliably; email sending also costs).
**Reversal cost:** Medium. Sessions and password hashes are isolated in `core/auth`, and a provider can be added later for social login without touching the domain.

### ADR-005 — Modular monolith, not microservices
**Status:** assumed · 2026-12-26
**Decision:** One deployable, 24 internal modules with enforced boundaries (see `ARCHITECTURE.md` §4).
**Why:** Minimum cost, minimum operational surface, single transaction boundary for money and attendance. Module boundaries keep the option to extract later.
**Rejected:** Microservices (cost and complexity with no benefit at 5,000 members); a single undifferentiated codebase (24 modules would become unmaintainable and permissions would leak).
**Reversal cost:** Low now, high later — which is why boundaries are enforced from the first module.

### ADR-006 — Localisation: locale in the URL, Arabic default, catalogue-based strings
**Status:** assumed · 2026-12-26
**Decision:** `/ar` and `/en` route prefixes; `/` redirects to `/ar`; every string in JSON catalogues; direction set on the server; CSS logical properties only.
**Why:** Shareable links per language, no flash of wrong direction, no missing-translation surprises in production, and a single place to audit Arabic copy.
**Rejected:** Client-only language switching (worse first paint, broken SSR for RTL); a translation SaaS (cost and another dependency).
**Reversal cost:** Low before UI work starts.

### ADR-007 — Arabic numerals in the interface
**Status:** assumed · 2026-12-26
**Decision:** Use Western digits (0–9) inside Arabic UI text and tables, formatted per `ar-EG` for separators; Arabic-Indic digits are not forced.
**Why:** Egyptian administrative and school software overwhelmingly uses Western digits; codes, phone numbers and amounts read correctly and consistently, and mixed-direction strings are far less error-prone.
**Rejected:** Arabic-Indic digits throughout (breaks code entry, confuses copy-paste into spreadsheets, and is not what the organization's existing sheets use).
**Reversal cost:** Very low — one formatting switch.

### ADR-008 — Money as integer piastres
**Status:** assumed · 2026-12-26
**Decision:** Store and compute money as integer minor units (piastres). Format at the edge with `Intl.NumberFormat('ar-EG', {currency:'EGP'})`.
**Why:** Floating point money produces wrong receipts; integer arithmetic is exact and testable.
**Rejected:** `decimal` in the database with float math in application code (mixed model invites bugs); storing strings (no arithmetic).
**Reversal cost:** Low if changed before M13; high afterwards.

### ADR-009 — Time: UTC storage, Cairo rendering, Cairo business dates
**Status:** assumed · 2026-12-26
**Decision:** `timestamptz` in UTC; all rendering in Africa/Cairo; business `date` fields interpreted in Cairo; one time helper module; DST transition tests.
**Why:** Leaders in Egypt, a server anywhere; dates must not shift across midnight; Egypt observes DST.
**Reversal cost:** Low.

### ADR-010 — v1 has no online payment gateway
**Status:** assumed · 2026-12-26
**Decision:** Record payments (cash, transfer, wallet) with receipts and a ledger; do not integrate a card gateway in v1.
**Why:** Payment gateways in Egypt require a commercial account, fees, and compliance work; the organization collects subscriptions in person. A gateway would also add a paid dependency, which rule 10 requires approval for.
**Rejected:** Stripe/Paymob integration now.
**Reversal cost:** Low — a gateway would be a new payment method writing to the same ledger. Owner decision needed if online collection is actually required.

### ADR-011 — File storage: S3-compatible object storage with signed URLs
**Status:** assumed · 2026-12-26
**Decision:** Documents, photos and generated PDFs live in object storage, private by default, accessed only through short-lived signed URLs issued after an authorization check.
**Why:** Documents of minors must never be publicly addressable; object storage is cheaper than database blobs and keeps backups small.
**Rejected:** Storing files in the database (bloat, slow restores); public buckets (rule 11 violation).
**Reversal cost:** Low — behind a `core/storage` abstraction. **Provider not yet chosen** (B-04).

### ADR-012 — Repository: private, organization-owned, created only after authorization
**Status:** assumed · 2026-12-26
**Decision:** Work in a local git repository now. The remote will be a private repository under the owner's organization, created or granted only after his explicit authorization (rule 4).
**Why:** The constitution makes the remote conditional on authorization; and my connected GitHub tools today cannot create a repository or push code (see B-01).
**Reversal cost:** None — a local repository can be pushed anywhere later.

### ADR-013 — The 24-module list
**Status:** assumed · 2026-12-26
**Decision:** The 24 modules enumerated in `REQUIREMENTS.md` §4 (M01–M24) are the interpretation of "24 integrated functional modules".
**Why:** The constitution fixes the count but not the list; this list covers the operational reality of a scout organization — membership, programme, safety, money, operations, and the platform functions that make the four portals work.
**Rejected:** Merging health records into the member profile (hides the most sensitive data inside a general table); dropping the audit module (rule 14 needs evidence of who did what).
**Reversal cost:** Medium — renaming or merging modules later touches permissions and navigation. **Owner confirmation requested.**

### ADR-014 — No AI, by construction
**Status:** assumed (constitution is explicit) · 2026-12-26
**Decision:** No model inference anywhere in the product: no generated text, no recommendations, no scoring, no chatbot. Reports are deterministic SQL; eligibility is a rule engine of explicit conditions.
**Why:** Stated requirement; also removes cost, privacy exposure of minors' data to third parties, and unexplainable outputs.
**Reversal cost:** N/A (constitutional).

### ADR-015 — Testing: real database, permission matrix tests
**Status:** assumed · 2026-12-26
**Decision:** Integration tests run against a real PostgreSQL instance; every module ships a role × action permission matrix test; Playwright covers the critical journeys in Arabic RTL.
**Why:** Money and permissions cannot be trusted to mocks; rule 14 needs proof, not intention.
**Reversal cost:** Low.

### ADR-016 — Local development database
**Status:** assumed · 2026-12-26
**Decision:** Use PostgreSQL semantics locally. Where a PostgreSQL server is unavailable in the development environment, use an embedded PostgreSQL-compatible engine (PGlite) for development and tests, and keep production on PostgreSQL.
**Why:** Verified on 2026-12-26 that this development environment has the PostgreSQL 14 **client** but no server binaries (`initdb` absent), so a local server cannot be started here. SQLite would silently diverge on constraints, JSON and concurrency, which is unacceptable for finance code.
**Rejected:** SQLite for dev (dialect divergence); requiring a paid cloud database just to run tests (rule 10).
**Reversal cost:** Low; must be validated at the first code stage.

### ADR-017 — Account creation by invitation, not open registration
**Status:** assumed · 2026-12-26
**Decision:** Only the enrollment application form (M03) is public. Member, leader and parent accounts are created by invitation from an administrator or by accepting an enrollment.
**Why:** A children's organization must not allow self-registration; it also keeps the account list trustworthy for permissions.
**Reversal cost:** Low.

### ADR-018 — Portals as role-scoped areas of one application
**Status:** assumed · 2026-12-26
**Decision:** Four portals are four route groups with distinct navigation and dashboards in one application, driven by roles, not four deployments.
**Why:** One login, one permission model, one deploy; a leader who is also a parent switches context instead of holding two accounts.
**Reversal cost:** Medium if separate deployments were later required.

### ADR-019 — In-app notifications only in v1
**Status:** assumed · 2026-12-26
**Decision:** Announcements and notifications are delivered inside the application (and via PWA install). No SMS, WhatsApp or email sending in v1.
**Why:** Every outbound channel costs money or requires a third-party account and approval (rule 10); the notification content also includes children's names, which should not leave the system without a decision.
**Reversal cost:** Low — a notification dispatcher can be added per channel. **Owner decision needed if email or SMS is required at launch** (B-08).

### ADR-020 — Stage-0 documentation language
**Status:** assumed · 2026-12-26
**Decision:** Project documents are written in English with Arabic product terminology; the product itself is Arabic-first.
**Why:** The constitution, the file names and the technical vocabulary are English; keeping the documents in one language avoids drift between two copies. Arabic remains the product's primary language and every user-facing string will be authored in Arabic first.
**Reversal cost:** Low.

---

## Decisions awaiting the owner

| ADR | Question for the owner |
|---|---|
| ADR-013 | Is the 24-module list the right interpretation? Rename, merge or replace any module now — it is cheapest before code exists. |
| ADR-001, 002, 003 | Any objection to Next.js + PostgreSQL + Drizzle? |
| ADR-010 | Must the system collect subscription payments online, or is recording in-person payments enough for v1? |
| ADR-019 | Do announcements need to reach parents by email/SMS, or is in-app enough at launch? |
| ADR-007 | Western digits in Arabic UI, or Arabic-Indic digits? |


---

### ADR-021 — Brand palette: measured values, confirmed by the owner
**Status:** confirmed · 2026-12-26
**Decision:** Primary `#0C5158`, gold accent `#FBC854`, paper background `#E5DDD5`. The provisional `#174C54` / `#F4F3EE` set is dropped.
**Why:** Measured from the supplied brand PNGs, and the owner chose these values on 2026-12-26 after seeing both sets.
**Rules:** gold is an accent only — one highlighted word or shape, never body text, never a large surface; `#FBC854` fails AA as small text on paper, so `--as-gold-ink` (#6D5309) is the only gold used as text.
**Implementation:** every value lives in `design-system/tokens.css`; components contain no literal colour, so a palette change is one edit.
**Reversal cost:** very low.

### ADR-022 — TypeScript pinned to 5.9.3, not 7.1
**Status:** assumed · 2026-12-26
**Decision:** TypeScript 5.9.3.
**Why:** `typescript-eslint@8.77` declares `typescript >=4.8.4 <6.1.0`; TypeScript 7.1 would break linting. Verified against the registry, not recalled.
**Reversal cost:** low, when the lint toolchain supports TS 7.

### ADR-023 — Install and build run on a fast filesystem, source stays in the project
**Status:** assumed · 2026-12-26
**Decision:** `node_modules` and the build directory live on `/tmp`; the project directory keeps source, config and lockfile only.
**Why:** the project filesystem writes ~24× slower than `/tmp` (measured: 300 small files in 219 ms vs 9 ms), which makes a dependency install exceed the environment's per-command limit. The identical `package.json` installs in 2 seconds on `/tmp`.
**Consequence:** `npm install`/`pnpm install` must run in a fast directory and be linked in; this is an environment workaround, not a product decision, and it disappears on a normal machine or CI runner.
**Reversal cost:** none.

### ADR-024 — Design system shipped as CSS tokens + components, not Tailwind utility soup
**Status:** assumed · 2026-12-26
**Decision:** the design system is authored as CSS custom properties (`tokens.css`) and semantic component classes (`app.css`) with logical properties, consumed by React components. Tailwind remains in the stack for application-level layout.
**Why:** the token file is the single switch the owner asked for; hand-written component CSS keeps RTL correct through logical properties and avoids utility duplication across four shells.
**Reversal cost:** low.

### ADR-025 — Migrations live where the Supabase CLI looks; fixtures live outside
**Status:** confirmed · 2026-12-26
**Decision:** schema changes live in `supabase/migrations/NNNN_name.sql`; test-only SQL lives in `tests/db/support/`.
**Why:** `supabase db push` and the local stack read `supabase/migrations` only, so any other location makes every deploy a manual paste. Keeping the auth shim in the same tree meant a test fixture could one day be applied to production.
**Consequence:** `db/scripts/verify-schema.mjs` and `db/scripts/seed.mjs` resolve both paths from the repository root (`ASOS_ROOT` overrides).
**Reversal cost:** low, but it breaks the standard tooling again.

### ADR-026 — The organisation is configuration with database-enforced rules
**Status:** assumed · 2026-12-26
**Decision:** sections, stages, units, groups and positions are rows, not enums; capacity, gender eligibility, hierarchy integrity and appointment scope are triggers and constraints.
**Why:** the official chart and RACI have not been supplied (B-18). Configuration lets the owner import the real structure without a migration, while the rules still hold for whatever he imports. Capacity is enforced by locking the unit row before counting, because two simultaneous enrollments into the last place must not both succeed.
**Consequence:** an undefined position code cannot carry a title, a level or a reporting line — the database refuses it, so "never invent a reporting line" is mechanical rather than a promise. A free-form appointment without a catalogue entry is allowed but must name its title, and is reported as unclassified.
**Reversal cost:** medium once real data is imported; the rules are additive.

### ADR-027 — Seasons are organisation-level periods; per-season placement comes with enrollment
**Status:** assumed · 2026-12-26
**Decision:** `scout_seasons` holds the scout year, one current per organisation. A member's placement stays on `members.unit_id`; per-season enrollment records arrive with M03.
**Why:** half-modelling season membership now would put capacity and placement rules in two places. The enrollment module is where a member joins a unit for a season, and it needs the membership number and application flow that do not exist yet.
**Reversal cost:** low.

### ADR-028 — GitHub Pages: environment-driven base path, hash router, PKCE
**Status:** confirmed · 2026-12-26 (owner chose GitHub Pages over Cloudflare)
**Decision:** deploy the built `dist` to `https://mostafaatteef-eng.github.io/alpha-scouts-os/`; base path from `VITE_BASE_PATH`; keep the hash router; use PKCE; write `404.html` and `.nojekyll` at build time.
**Why:** the base path differs between local work (`/`) and Pages (`/alpha-scouts-os/`), so it cannot be a constant. The hash router means Pages never sees a route, so no rewrite rule is needed and a refresh cannot 404 — `404.html` is insurance for a future move to the History API. PKCE is required because the implicit flow returns tokens in the fragment, which this router reads as a route.
**Consequence:** GitHub Pages cannot set custom response headers, so the CSP and HSTS prepared for a host with header support do not apply on the live URL. The deploy workflow lives in this repository, which ships the build and no second pipeline.
**Reversal cost:** low for the base path and the router; the header gap is a hosting decision.

### ADR-029 — tokens.json is the source of truth; tokens.css is generated
**Status:** confirmed · 2026-12-26 (the owner asked for exactly this)
**Decision:** every colour, type, space, radius and elevation value lives in `design-system/tokens.json`. `scripts/build-tokens.mjs` renders `design-system/tokens.css` from it, and `--check` fails the build when the two drift.
**Why:** the design prompt calls its own palette provisional while the owner confirmed the measured one (#0C5158 / #FBC854 / #E5DDD5). If he switches, that is one JSON edit and a regeneration, not a hunt through screens. A unit test asserts the stylesheet is exactly what the JSON generates.
**Consequence:** edit the JSON, run `node scripts/build-tokens.mjs`; never hand-edit the CSS.
**Reversal cost:** none.

### ADR-030 — measured contrast, not judgement, decides a text colour
**Status:** confirmed · 2026-12-26
**Decision:** `--as-ink-3` moved from `#6f7d7a` to `#556460`, and form controls use a new `--as-field-line` (`#847a6e` light, `#5d7476` dark).
**Why:** measured — `#6f7d7a` is 3.20:1 on paper and 4.29:1 on white, both under AA for small text, and it is used in eleven user-facing places. `#556460` measures 4.63 and 6.22. The old input border (`--as-line-strong`) was 1.50:1, under the 3:1 that WCAG 1.4.11 requires for a control boundary; `#847a6e` measures 3.13 on paper, 4.21 on white and 3.62 on the tinted surface.
**Reversal cost:** none.

### ADR-031 — Western digits (0123) everywhere, one switch
**Status:** confirmed · 2026-12-26 (the owner chose 0123 over ٠١٢٣)
**Decision:** every figure in the interface uses Latin digits - membership numbers, phones, dates, amounts, counters, page numbers, position codes. `src/core/format` is the only place that formats a number, a date or money, and it pins the locale to Latin digits. Tables, metrics and badges use `font-variant-numeric: tabular-nums` so columns of figures line up.
**Why:** one numeral system across Arabic and English reads as one product; mixing them is the most common defect in Arabic interfaces. Pinning it in one module means the printed reports can switch later by changing that file, not by editing screens.
**Enforcement:** a unit test fails the suite if any Arabic-Indic digit appears in `src/` or `design-system/`, and another asserts the formatters emit Latin digits.
**Reversal cost:** one file.

### ADR-032 — the public wrappers are invoker, and the two write functions keep their own definer
**Status:** confirmed · 2026-12-26 (the owner's instruction)
**Decision:** `public.org_tree`, `public.search_members`, `public.pending_applications`,
`public.submit_application` and `public.decide_application` are `SECURITY INVOKER`, execute is
granted to `authenticated` only, and every one is revoked from PUBLIC, `anon` and `service_role`.
`app.submit_application` and `app.decide_application` stay `SECURITY DEFINER` inside `app` because
they allocate membership numbers and write decisions in one transaction, and each checks the
caller's permission itself; the wrapper adds no privilege of its own.
**Why:** `app.search_members` and `app.pending_applications` are plain SQL functions that rely on
row level security to decide what the caller may see. A definer wrapper would run them as the owner,
skip RLS, and hand a unit leader the whole organisation - children's records in a system with
safeguarding obligations. The verification asserts `prosecdef = false` for all five and proves the
scope behaviourally for a leader, a guardian, a member and an administrator.
**Reversal cost:** one migration; the behaviour is pinned by fourteen checks.

### ADR-033 — Promotion is on the curriculum, and nothing else (2026-12-27)

**Decision.** A scout moves up a rank when the curriculum's own three conditions are met: the duration in the current
rank, the number of hobby badges the next rank's card states, and — where the stage's journey has them — the steps of
the station. Attendance percentage, service hours, tests, projects and a leader's recommendation are **not** promotion
conditions. The source has none of them (the extraction records ten such gaps explicitly), and the owner's instruction
is that nothing is added on the organisation's behalf.

**Why.** The curricula state a number of badges and a duration per rank and nothing else. Adding a percentage would
make the product's rule stricter than the movement's rule, and the leader would be refusing a promotion the curriculum
grants.

**Reversal cost.** Low: the conditions are read in one function (`app.programme_state`, 0080). Attendance and hours are
already computed (0060, 0062) and are shown as indicators on the leader's dashboard; making one a gate would be a
migration and one line in the state function.

### ADR-034 — A rank's badge count and step count belong to the rank being earned; the duration belongs to the rank being left

**Decision.** `programme_ranks.badges_required` and `programme_ranks.steps_count` describe the rank being **earned**;
`months_min`/`months_max` describe the time to spend **in** the rank before the next one is due.

**Why.** The rovers' three ranks state 2, 3 and 4 badges and, separately, «9 شارات كدا أدنى خلال المرحلة». 2+3+4 = 9 is
the source's own arithmetic, and it only works if each number is what the rank's card asks for. The same reading makes
«المبتدئ 20 خطوة» the station's own requirement. The duration is the other way round: قبول has a duration and no
badges, and a rank cannot be «earned» by spending time in itself.

**Reversal cost.** Low: one comment and one function.

### ADR-035 — The rover band is 17–26, and the 17th birthday moves a scout up

**Decision.** الجوالة runs 17–26 as the curriculum states, superseding the 18–24 band the owner confirmed on
2026-12-26 (BLOCKERS B-22). Because المتقدم is written 15–17 and الجوالة 17–26, the ladder stores المتقدم as 15–16, so
the bands still tile with no gap and no overlap, and the printed card still reads 15–17 (derived: a stage's band runs
from its own first age to the next stage's first age).

**Why.** The owner's decision of 2026-12-27: «المنهج بيكسب على B-22». The tiling rule is what keeps one age from
belonging to two stages; the printed number is what the curriculum says.

**Reversal cost.** Low and reversible in one migration: two rows in `scout_stages` and one assertion in
`verify-schema.mjs`.

### ADR-036 — The girls' stages take the same four levels

**Decision.** الزهرات = 1, المرشدات = 2, المرشدات المتقدمات = 3, الجوالات = 4 — same ages, same sixteen ranks, same 233
badges. The stage names stay as they are. البراعم (4–6) keeps `programme_level = null`: the curriculum has no stage for
that age.

**Why.** The owner's answer: «نفس المراحل». The curricula that were extracted are the boys'; their stage content
(unit name, slogan, colour, the leader's qualification) is written on the boys' rows only, because it is the source's
own text, and the girls' rows take the structure and keep their names.

**Reversal cost.** Low: four `UPDATE`s, and no member's rank depends on the stage's name.

### ADR-037 — The 233 badges are loaded with the rows the extraction could not read, marked

**Decision.** All 233 rows are loaded. `review_state` says what may be relied on: `verified` (210), `needs_visual_review`
(18 — the eleven the extraction flagged, plus seven whose name came out with every word doubled), `incomplete` (5 — the
extraction lost the name). `award_programme_badge` refuses anything that is not `verified`, so a scout cannot be
credited with a badge whose condition nobody has read.

**Why.** Dropping the 23 would have hidden the gap; loading them as if they were clean would have made an unread
requirement look authoritative. The name and the requirement lines are kept twice — `name_source_ar` and
`requirements.raw_items` hold the extraction's own text — and the mechanical clean-up (the PDF's lam-alef ligature, the
doubled words) is recorded per row in `requirements.fixes`. A check in `verify-schema.mjs` fails if a requirement line
ever carries the ligature artefact again.

### ADR-038 — A progress bar fills from the writing direction's start edge

**Decision.** The track is a flex row and the fill is a flex child sized by width; no rule names `left`, `right`,
`float` or an absolute position.

**Why.** A width on a block child filled from the left in Arabic — the bar said «1 من 3» and drew it backwards in the
language the product is used in. A flex row's start edge follows `direction`, so the same rule is right in both
languages. `tests/unit/progress-direction.test.ts` fails if either stylesheet goes back to naming a physical side.

**Reversal cost.** None worth naming.

### ADR-039 — A shortfall is computed from the bar's own numbers, and the content has a maximum width

**Decision.** The chip that says what is missing is derived on the screen from the same `have` and `need` the bar is
drawn from (`openBlockers`), and the server's own `missing` figure is not displayed. A database check keeps the two
equal (`missing = need - have`), so neither can drift. The leader's page is capped at 1180px and the scout's at 820px,
and a requirement's bar stops at 600px.

**Why.** A screen showed «2 / 1» beside «ناقصك شهران»: the bar read one answer and the chip another. Deriving both from
one pair of numbers makes that impossible, and the test fails if it comes back. On a 1440 screen the panel stretched the
full width and the bars became hairlines across an empty card.

**Reversal cost.** None: two numbers in one stylesheet and one function.

### ADR-040 — one capability answer, and the wrapper stays the door
**Status:** confirmed · 2026-12-27 (the owner's instruction)
**Decision:** `app.my_capabilities()` is the only answer the shell reads. 0084 widens it with the messaging keys
(`messaging.view`, `messaging.send`, `messaging.broadcast`, `messaging.read`), each computed by
`app.can_use_messaging('<permission>')` — the gate's own expression, not a copy of it. The shell's second read
(`src/app/shell-capabilities.ts`, which merged the messaging module's own answer into the map) is deleted, and
`useCapabilities` merges nothing.
**The subtlety that must not be undone:** 0082 left `app.my_capabilities()` as a **wrapper** over
`app.my_capabilities_pre0082()` that subtracts the dead `applications` key. 0084 therefore replaces the **base**, not the
wrapper. Replacing the wrapper would delete 0082's rule, and the next migration that appends a key would have to reinvent
it — and would silently drop whatever it did not know about. The rule it stated was: **a new key goes into the base; the
wrapper stays the door.**
**Corrected on 2026-12-27 by ADR-041:** that rule is half right and unsafe as written. The base is where a key's
*computation* belongs; the door is where its *visibility* is guaranteed. Whether the door reaches a given base depends on
the order three migrations renamed it, and on the live database the shell's answer carried nineteen keys and no
`messaging.*` at all — the pre-0084 answer. A key appended only to a base can be a key nobody reads. 0085 appends the
messaging keys at the door.
**Also in 0084:** `app.application_source` is dropped — the enum's only column lived on the table 0077 removed, and a
type with no column is a name the schema still carries for a feature the product no longer has.
**Why:** two functions answering "what may this person see" is how a menu entry and its screen drift apart. The owner's
rule is one answer, read by the gate and by the navigation.
**Verification:** `verify-schema.mjs` proves the messaging keys come from `my_capabilities` itself (not from the module's
own function), that the module still answers for its own screens, that the door equals the preserved body minus
`applications` plus the four messaging keys, and that the type is gone. After ADR-041 the same checks read
`public.my_capabilities()` — the wrapper the shell actually calls.
**Reversal cost:** one migration to move a key back out, plus the shell's merge call; the checks fail loudly if the
wrapper is replaced instead of the base.

## ASOS-STR-001 — TEMS operational adoption (owner confirmed, 2026-12-26)

The seven decisions SD-001–SD-007 in [the approved strategy](docs/TEMS_ADOPTION_STRATEGY.md) are binding. Reject direct code copying, academic grading as the primary model, duplicate engines and unverified expansion. Rationale: operational alignment, reduced duplication, safeguarding and maintainability. Reversal cost: roadmap and configuration changes may require redesign; change only by explicit owner approval. Detailed maturity and feature acceptance remain subject to evidence.

### ADR-041 — A key the shell must read is appended at the door, not only at a base (2026-12-27)

**Decision.** `app.my_capabilities()` is the door: the one function the shell reads, through the public wrapper. A key
the menu depends on is appended **at the door**. 0085 renames the body the door answered with to
`my_capabilities_door_0085` (renamed, never replaced, so nothing it holds is lost), rebuilds the door as that body minus
`applications` plus the four `messaging.*` keys, and keeps the enum cleanup in a block that reports a surviving dependant
instead of aborting the migration.

**Why.** The live deployment's own catalog answers nineteen keys with no `messaging.*`. Reproduced here by applying
`0001`–`0083` and reading `public.my_capabilities()`: nineteen keys, zero messaging keys; adding `0080`/`0081` to that
state gives twenty keys (the nineteen plus `progression`) and still zero messaging keys. So the keys were appended to a
base the door did not sit above — three migrations (0081, 0082, 0084) renamed parts of this function, and which base the
door reaches depends on the order the renames ran in. A key appended only to a base is a key nobody reads.

**Also corrected.** 0084 dropped `app.application_source` with a bare `drop type`. One surviving dependant aborts the
whole migration, and with it the capability answer that shared the file. The cleanup moved to 0085, last, guarded.

**Verification.** `verify-schema.mjs` reads `public.my_capabilities()` for a real administrator session and asserts the
whole map by name — nineteen areas, `progression`, four messaging keys, no `applications`, every value a boolean. It then
calls every `my_capabilities*` function in the schema (five of them) and fails if any answers a key the door does not,
which is the check for this whole class of defect.

**Reversal cost.** One migration. The door is one function; the preserved body keeps its own name and can be restored by
renaming it back.

### ADR-042 — One counted phrase, one neutral lead-in

**Decision.** A shortfall is written as «متبقي: …» followed by a counted noun produced by one function
(`countedUnit` in `src/core/programme`), which picks the locale's plural key. No screen writes the sentence itself.

**Why.** The same fact reached the screen three ways — «ناقصتان شارتان» (adjective before noun), «ناقصك شهران», «ناقصة
شارة واحدة» — one of them wrong. Arabic changes the noun with the number (شهر واحد، شهران، 3 أشهر، 11 شهرًا), so the
forms belong in the locales and the screens must not compose them. A lead-in that agrees with nothing cannot disagree
with the number that follows it.

**Reversal cost.** One function and the locale keys it names.

## ADR M16-1 — the library gets its own tables, not a flag on the store (2026-12-27)

**Assumed:** M15 counts consumables (a balance that only falls, derived from movements); M16 counts physical things that
come back. A single `inventory_items` table with a `lendable` flag would put two different questions — "how many are
left" and "who has this one" — on one row, and every read would have to know which kind it was looking at.
**Decision:** `library_items` (one row per copy) and `library_loans`, separate from `inventory_items`.
**Alternatives:** a flag on the store's items, with loans pointing at them. Rejected: a copy lent out and a stock
movement are not the same event, and the store's balance arithmetic would have to exclude loans it cannot see.
**Cost of reversing:** one migration moving rows and one repository; no screen change beyond the data source.

## ADR M16-2 — the library stands on the store's existing permission codes (2026-12-27)

**Assumed:** the permission catalogue (0012) has no `library` module, and the owner reserved new capability keys to a
single later migration rather than one per parallel module.
**Decision:** reads and writes ask `inventory.view/create/update(/archive/manage)` beside `is_admin()`, the pattern 0059
set; the module answers for itself through `app.library_capabilities()` (0114) with the actions named `lend` and
`return`; the menu entry reads the store's existing `inventory` area. No key is added to `app.my_capabilities()`, to
`CAPABILITY_KEYS`, or to the permission catalogue.
**Consequence:** the person who runs the store also runs the shelf, which is the same job in this organisation. If the
owner decides the library needs its own family, it is one migration (codes + role grants + one key at the door + the
client list + one line in the gate) and three predicates in 0113.
**The menu entry on `inventory` is temporary, and it is recorded as temporary here.** The keys this module asks for, to
be added in the one consolidated migration the owner is holding rather than by each parallel module: a capability key
`library` at the door, and the permission codes `library.view`, `library.create`, `library.update`, `library.manage`,
held by the administrator and by the logistics role that already carries `inventory.update`, with `library.view` alone
for the finance officer. When that migration lands, `src/app/portals.ts` changes one property
(`capability: 'inventory'` → `'library'`), `src/core/capabilities/index.ts` gains the key, and the three permission
predicates in `0113` change; no screen changes.

**Cost of reversing:** small and additive; no data changes.

## ADR M16-3 — a damaged or lost item is a condition, not a charge (2026-12-27)

**Assumed:** `REQUIREMENTS.md` puts damage/loss charges on M13's ledger, and M13 is schema only: no invoices, no
receipts, no approval chain.
**Decision:** the return records the condition (`good` / `damaged` / `lost`) and no amount. A `charge_amount_minor`
column with nothing to post it to would be a number the product shows and cannot honour.
**Cost of reversing:** one nullable `charge_amount_minor bigint` column and one approval function when M13 exists.

## ADR M07-1 — an offline register keeps the time it was taken, and its batch has one identity (2026-12-27)

**Assumed:** B-11 asked whether offline capture is required. It is: attendance at a camp is taken where there is no
signal, and a register written from memory two hours later is a record of memory.
**Decision:** the device makes a `client_batch_id` before it tries to write, and sends it with `captured_at`. The server
stores the batch in `attendance_batches`, writes the attendance rows dated `captured_at`, and answers a second attempt
with the same identifier with the first attempt's numbers and no write. `app.record_attendance_at` is the one body that
records a register; `app.record_attendance` is that body dated `now()`, so the online screen and the batch cannot drift
apart in their states, correction fields or audit event.
**Alternatives rejected:** trusting the device clock without a bound (a phone set a week ahead writes a register dated
next week); de-duplicating by meeting and member alone (a leader who corrects a register legitimately sends the same
member twice); resolving conflicts in the browser (the second device's write would win by arriving later, not by being
righter).
**Cost of reversing:** one table and two functions; the attendance rows are ordinary rows and the batch table can be
dropped without touching them.
**Checked:** `db/scripts/verify-schema.mjs` proves the duplicate is a no-op, that the row carries the capture time, that
a future or pre-meeting capture is refused, and that a person without `attendance.update` on the unit is refused.

## ADR M07-2 — the guardian's summary takes no member id (2026-12-27)

**Assumed:** a parent portal needs attendance for the caller's own children, and nothing else.
**Decision:** `app.guardian_attendance_summary()` has no parameter at all. The children come from `member_guardians`
joined to `guardians.user_id = app.current_user_id()`, so the shape of the function is the permission: it cannot be
asked about somebody else. The one function that does take a member id, `app.guardian_child_attendance`, checks the
link against the caller's own guardian row and answers "not a guardian of this member" (`42501`) for an id that is not
theirs and for an id that does not exist.
**Alternatives rejected:** a member id parameter on the summary with a scope check inside (0065's reasoning: the answer
then depends on a policy being right every time); a view the browser filters (a filter is not an authorization).
**Cost of reversing:** none to the data; two functions replaced.
**Checked:** the guardian sees one entry for their own child with a rate computed from the meetings; a scout account and
a leader who is not a guardian are both refused; a guardian asking about another family's child is refused.

## ADR M07-3 — the parent's screen shows an unknown rate as a dash, and an unrecorded meeting as unrecorded (2026-12-27)

**Assumed:** a parent reads the screen to answer "is my child attending", and the number is the fastest answer.
**Decision:** the percentage is drawn only when there is something to divide by; with no meetings it is a dash, because
a `0%` on a parent's screen reads as "your child never comes" when the truth is that the unit has not met yet. A meeting
with no attendance row is labelled `not_recorded` and is not counted as an absence: the register not being filled is the
leader's gap, not the child's. Both are the same rule the register already follows, said on the other side of the record.
**Alternatives rejected:** showing `0%` with a footnote (the footnote is read after the number, and the number is what
the parent repeats at home); counting unrecorded meetings as absent (it turns a leader's unfinished work into a child's
disciplinary record).
**Cost of reversing:** two locale strings and one conditional.
**Checked:** `tests/unit/parent-attendance.test.tsx` asserts the dash and the `not_recorded` label; the e2e layout spec
asserts the dash on the rendered screen at 320, 390 and 1440.

## ADR M07-4 — the register waits on the device instead of claiming a save, and the shell stays without a service worker (2026-12-27)

**Assumed:** a leader's save can fail with no answer at all, and the screen must neither lose the work nor lie about it.
**Decision:** a save whose request comes back with no answer is written to an IndexedDB queue with the time it was
taken and a device-made batch id, and the screen shows a waiting bar. The queue syncs on the `online` event and on
demand; the server's `duplicate` answer counts as confirmation; a refusal stays on the device and is counted separately
because a retry would fail the same way forever. **No service worker is added:** `vite.config.ts` deliberately keeps the
build free of one so a deploy cannot be served stale, and the build-id reload depends on that. The consequence is
recorded, not hidden: the register survives a dropped connection on an open screen, and the application still does not
cold-start with no signal.
**Alternatives rejected:** retrying in the screen only (closing the tab loses the register); a service worker added
quietly (it would contradict a deliberate freshness decision and belong to the owner's call, not this module's).
**Cost of reversing:** the queue is one module behind an interface (`QueueStore`), and adding a shell cache later is
additive.
**Checked:** `tests/unit/attendance-queue.test.ts` (9 tests: capture time kept, same identity on retry, duplicate counts
as confirmed, no answer keeps the row, a refusal is counted apart) and `tests/unit/register-offline.test.tsx` (the screen
shows the waiting bar and never the saved sentence).
### ADR-045 — A budget period is one calendar month (2026-12-27)

**Decision.** `budgets` carries `period_start`/`period_end`, and both the table constraint and `app.finance_budget_save`
make that period exactly one calendar month: any date handed in is normalised to the first of its month, and a range that
is not a whole month is refused. A longer view is several months summed, never one figure pro-rated across them.

**Why.** A planned figure is only comparable with the spending of the same span. Pro-rating a year into a month invents
arithmetic nobody can explain to a treasurer, and the number it produces is a rounding of a decision nobody made.

**Reversal cost.** One constraint and one line of the save function; existing rows already sit on month boundaries.

### ADR-046 — The person recording an expense is the person who spent it (2026-12-27)

**Decision.** `expenses.spent_by` is the signed-in account that records the purchase. There is no picker for "somebody
else spent this".

**Why.** This system is for leaders, not clerks: the person who spends is the leader doing the work, and the path where one
person files another's purchase does not exist in the product yet. A picker with nobody behind it would be a control that
suggests a workflow the permissions do not support.

**Reversal cost.** One optional argument on `app.finance_expense_save` and one field on the form.

### ADR-047 — Spending sits beside fees, not inside it (2026-12-27)

**Decision.** M13's fees area keeps `/admin/finance`; M14's spending area is `/admin/expenses`, with its own menu entry in
the same `nav.group.money` group and on the same `finance` capability key.

**Why.** The owner's decision, after M13 went live: money coming in from members and money going out to shops are two
subjects, done by different people (a subscriptions clerk and a treasurer), and one tab bar over both would put them in
one screen. The direction of the change was chosen to fall on the module that had not shipped: moving a live path risks
saved links and screens already measured.

**Reversal cost.** Two paths and two menu entries; no schema, no permission and no screen logic changes.

### ADR-043 — The certificate module stands on `progression` until the owner creates `certificates` (2026-12-27)

**Decision.** M21 adds **no** capability key and **no** permission code. Its menu entry stands on `progression` — the
area M05/M06 already answers — and its finer answers live in a module door of its own,
`app.certificate_capabilities()` (0111), which returns `view`, `print`, `issue`, `revoke` and `design` using the same
expressions the write functions ask (`progression.view` / `progression.manage`, scoped to the member's unit).

**Requested for the combined migration** (recorded here, not created by this module): permission codes
`certificates.view` · `certificates.create` · `certificates.update` · `certificates.export` · `certificates.archive`,
and the capability key `certificates`. When they exist, the change is two lines — the expressions in 0111 and the
`capability` of one menu entry — and no screen changes.

**Why.** Six modules are being built in parallel, and each one touching `app.my_capabilities()` means six rebuilds of
the single function whose breakage empties the whole menu; it has broken three times in one day. A module that needs
finer answers than an existing area gives them in its own door (the pattern 0067 set for the store).

**The menu entry is temporary.** It is drawn for anyone who may read the programme, which is wider than "may issue a
certificate": the screens behind it ask `app.certificate_capabilities()` and hide what the account may not do, and every
write re-checks on the server. When `certificates` exists, the entry moves to it.

**Reversal cost.** One migration that creates the codes and grants them, plus the two lines above.
### ADR-043 — M17: the health key is owed, the menu entry stands on `members`, and two authorities are two permissions

**Decision (owner, 2026-12-27).**
1. **No capability key is added by M17.** The menu entry for `/admin/health` stands on the existing key `members`, and
   the screens read the module's own door, `app.health_capabilities()` (0105). The key `health` is **required and
   recorded here**: `'health', (app.is_admin() or app.has_permission('health.view', null) or
   app.has_permission('health.create', null) or app.has_permission('health.update', null) or
   app.has_permission('health.manage', null))`. It is added in the **one combined migration** that adds every module's
   key after all six modules merge — not by this module, and not by six rebuilds of the door.
   **Consequence, accepted and temporary:** an account that holds `health.*` without `members.view` (a pure safety
   officer) does not see the health entry in the menu; the module reaches them from the member's file. That is written
   down here rather than left to be discovered.
2. **Recording an incident and reading the medical record are two authorities.**
   - `health.create` = **record an incident** (description, immediate action, date), at the member's unit. This is the
     unit leader's authority: they are the person with the unit when it happens.
   - `health.view` = **read the medical record**; `health.update` / `health.manage` = change it. This is the safety
     officer's authority, and it is not granted to a plain leader.
   - The register itself is readable by both, scoped per member (`app.can_report_incident` or `app.can_read_health`), so
     a reporter can check what they reported. The medical record is not opened by the reporting gate.
   **Note for the owner:** the `leader` role template does not hold `health.create` today — 0012 granted the health
   codes to `safety` only. The gates are ready; the grant is the owner's decision.
3. **No self-access.** A scout cannot read their own medical record and a guardian cannot read their child's. The module
   is staff work. Self-access, if ever wanted, is a separate permission (`health.view_self`) and a separate decision.
4. **The emergency contact is two fields, not one sentence.** `emergency_contact_name_enc` and
   `emergency_contact_phone_enc`, both ciphertext, with the phone shown `dir="ltr"` and validated as digits
   (`^[0-9+()\-\s]{6,24}$`, refusal code `emergency_phone_invalid`). 0083's single `emergency_contact_enc` is retired in
   place: nothing reads or writes it, and no environment ever held a value in it because no screen had ever written a
   health record. Reason: a phone number inside an Arabic sentence has its digit groups reordered on screen — the same
   bidi defect that drew `O+` as `+O` — and no styling fixes a number that lives inside a sentence.
5. **An incident is never deleted, not even softly.** A register that can lose a row is not a register. A correction is a
   new row plus a note. The table has no delete path and no client grant.

**Why.** The alternative to (1) was six modules each rebuilding `app.my_capabilities()` in parallel — the door that broke
three times on 2026-12-27 — and six orders in which the renames could run. The alternative to (2) was one permission
meaning both "I saw the injury" and "I may read this child's allergies", which hands every unit leader the medical file
to solve a reporting problem. The alternative to (4) was a field that looks correct to the person typing it and is
misread by the person dialling it.

**Verification.** `verify-schema.mjs` holds 46 M17 checks: the ciphertext of every field including the phone, the audit
row written on every read (and that it carries no medical text), the reporter fixture (`health.create` only) recording an
incident for its own unit, being refused for another unit, and being refused on the record read and write, the coverage
arithmetic (a row whose fields are all empty is not data), and the absence of any ciphertext column in a list function.

**Reversal cost.** (1) one migration at merge. (2) one line in each of three gate functions. (4) one migration that
re-joins the two fields — the values are there to re-join. (5) a migration adding a delete path, which is a policy
decision, not a schema one.

## ADR M18-02 — trips ship without a recorded pickup authorisation

**Decision (2026-12-27, the owner's decision relayed to M18).** M18 publishes trips without a guardian pickup
authorisation record. A trip carries its participants, their stop, their seat, and their boarding and return times;
there is no "the child was handed over" record.

**Why.** The authorisation needs the approved guardian-consent text from M09. Without it, any boolean named "consent" is
a **fake consent** — and a fake consent is worse than a missing field, because the system then tells every later reader
that a guardian agreed when they never did. The product does not ship controls that assert something nobody confirmed.

**Rejected alternative.** A "student received" checkbox on the manifest, signed off by a leader. It records the leader's
act while wearing the guardian's name, which is exactly the confusion this ADR exists to prevent.

**When to revisit.** When the pickup consent text is approved. The ground is already there: `guardian_consents` (0091)
holds a guardian's answer pinned to a text version, and `app.consent_satisfies` (0092) is the one function that decides
whether a consent covers the wording in force — so the work is one nullable `pickup_consent_id` on
`transport_participants`, one gate in `app.transport_participant_add`, and one column on the manifest.

**Consequence accepted.** The system records participants, times, vehicles and capacity; it keeps no hand-over record.
A dispute about who collected a child is answered by the paper process the organisation uses today, not by this system.
## ADR-062 — The leader records a badge, the administrator approves it (M06, 2026-12-27, closed by the owner)

**Context.** The badge system shipped with one write path, `award_programme_badge`, guarded by `progression.manage` — a
code **no role holds**. `is_admin()` was therefore the only way in, and a unit leader could not record a badge at all.
`member_badges.status` already carried `pending / approved / rejected / revoked`, and nothing wrote `pending`.

**Decision (the owner's, 2026-12-27 — option 3 of three put to him).** Three acts, each its own function, **no new
permission key, and no role changed**:

| Act | Function | Guard | Who holds it today |
|---|---|---|---|
| منح (record the claim) | `app.grant_badge` | `progression.create` on the member's unit, or `progression.manage`, or `is_admin()` | the leader role, and the administrator |
| اعتماد (make it count) | `app.approve_badge` | `progression.approve` on the unit, or `progression.manage`, or `is_admin()` | **the administrator only** — `progression.approve` is deliberately held by no role |
| سحب (take it back) | `app.revoke_badge` | `progression.manage` on the unit, or `is_admin()` | the administrator |

`progression.approve` stays unassigned **on purpose**: the approving act is reserved to the administrator, so a badge on
a child's record always carries a second hand. The leader records the achievement and the evidence; the administrator
approves it, and the rank counts `approved` only (`app.programme_state`, 0080f, unchanged).

**Consequence the screen must state, and does.** A leader's grant lands `pending` and **does not count**. The screen
says so in three places — the state chip, the pending counter, and a line under the counters that names the reason — and
the notice after a grant says «معلّقة لحد ما الأدمن يعتمد» rather than «تم». A leader who is told «تم» for a badge that
has not been approved would tell the scout they had earned it.

**The other two options, and why they were not taken.** A new `progression.approve`-style key would have needed the
consolidated permission migration and widened a family nobody had designed; letting the leader approve (the code they
hold, `progression.update`) would have made the second look a formality. The owner chose the third: the leader records,
the administrator approves.

**Cost of reversing:** one role row (`leader` → `progression.approve`) or one guard line in `app.approve_badge`; the
states, the screens and the data do not change.

## ADR-063 — The certificate's due day is derived, not stored (M06, 2026-12-27)

**Assumed:** the guides state that the certificate and the badge are handed over «خلال مدة لا تتجاوز شهرًا من الحصول
على الشارة» (`programme_badge_rules.certificate_month`), and the day a badge is «obtained» is the day it was approved.
**Decision:** the ledger returns `certificate_due_on = approved_at + 1 month` and `certificate_overdue`, and the screen
says «مستحقة» — never «تم التسليم». Nothing in this schema records a certificate handed over; M21 issues it.
**Cost of reversing:** one expression in `app.member_badge_ledger` (0128), no migration of data.

## ADR-064 — The badge table is written by the functions only (M06, 2026-12-27)

**Context.** `0009` gave `member_badges` a write policy for anyone who can reach the member's unit, so a direct insert
could set `status = 'approved'` and skip both the evidence and the approval.
**Decision:** the write policy is the administrator's alone (0127), the same choice 0080a made for
`member_rank_history`. Leaders write through the functions, which are `security definer` and audited.
**Cost of reversing:** one policy; the functions are unaffected.
## 2026-12-27 — a withdrawal is a `deny` row, and it is enforced by the function every decision already asks (M23, 0142)

**القرار: السحب مش حذف — هو صف `deny`.** Withdrawing a permission from a person writes `permission_overrides` with
`effect = 'deny'` rather than deleting a grant or dismantling the role they hold. Three reasons: a role is a job, and
losing one permission is not losing the job; `app.has_permission` already ranks a deny above every grant (0011), so the
withdrawal wins without a new rule; and the row keeps the reason and the name of who withdrew it, which is what a review
reads six months later. Removing the explicit decision is a separate, audited act (`clear_permission_override`).

**Enforcement, and why nothing new was built for it.** `app.has_permission` reads the tables on every call, so a change
is live on the next request without any cache to invalidate. `db/scripts/verify-access.mjs` proves it with the same
session and the same token: a gated server function answers `42501` on the call after the withdrawal, and a row-level
policy stops returning the row. The client-side permission cache (`src/core/permissions`) is not part of the proof and
was not changed: it decides what is *offered*, never what is *allowed*.

**Self-granting is refused by the database, not hidden by the screen.** A person may not grant, withdraw, assign or
remove their own access (`assert_may_edit_access`). The screen also hides the controls, but the refusal is the guarantee:
self-escalation is the one change an audit trail cannot distinguish from a legitimate one.

**The lock.** A change that would leave nobody holding `users.manage` or `roles.manage` is refused (`42501`) with the
missing codes named, the same shape as 0049's guard for roles.

**Cost of reversing:** one `delete from permission_overrides` per withdrawn row, or the screen's own "remove" action.

## 2026-12-27 — the screen is guarded by codes that already existed, and the module adds none (M23, 0142)

**القرار: مفيش مفتاح جديد.** `users.view`, `users.manage`, `roles.view` and `audit.view` are in the catalogue from 0012
and mapped to no role; `admin` receives `users.view`, `users.manage` and `audit.view` as an explicit grant, exactly the
way 0049 granted `roles.view`/`roles.manage` — a role template that silently carries the ability to rewrite authority is
how an organisation loses control of it. The menu entry reads the existing `roles` capability rather than a new one, so
`app.my_capabilities()`, `CAPABILITY_KEYS` and `verify-schema.mjs`'s key comparison are untouched.

**Scope is `organization` / `section` / `unit`.** `app.scope_type` has exactly those three values (0001); «مرحلة» is a
`section` and «وحدة» is a `unit`. A stage-scoped grant (`scout_stages`) would be a fourth enum value and a change to
`has_permission`, which is another module's decision, so it is not assumed here.

## 2026-12-27 — a session is a row, and revocation is a null identity (M23, 0143)

**القرار: الجلسة بتتسجل، والإلغاء بيخلي `current_user_id()` ترجع `null`.** Sign-in went through GoTrue and left no row,
so "who is signed in now" had no answer. `membership-signin` now records the session (service-role only) and
`app.current_user_id()` returns null for a session whose row says `revoked_at is not null`. Every policy, helper,
capability key and screen gate starts with that function, so an ended session is refused on its next request — not at
its next sign-in. That is the only way to make "immediately" true: GoTrue revoking a refresh token leaves the access
token working for up to an hour.

**An unknown session is not a revoked one.** Tokens issued before this migration have no row, and a build with no
session writer must not lock everybody out; only an explicit `revoked_at` refuses. The guard is a probe of a partial
index over revoked rows, so the cost on every query is one lookup in a table with almost nothing in it.

**Nobody ends the session they are using** (`22023`, "sign out instead"). A control that signs the administrator out
mid-task is a trap.

**Cost of reversing:** drop the `session_ref`/`revoked_*` columns and restore `current_user_id()` to its 0001 body.

## 2026-12-27 — TOTP in the database, and a second factor that is asked for only once it is confirmed (M23, 0144)

**القرار: TOTP جوه قاعدة البيانات.** RFC 6238 over `pgcrypto`'s HMAC-SHA1, verified inside the same transaction as the
sign-in that asks for it. A browser-side check would be a suggestion — anybody can post the token endpoint directly —
and the sign-in function is the only caller that can ask (`mfa_required_for`, `mfa_verify_for` are service-role only).
The secret is stored with `app.enc_key()` (0083): one key in this database, not two, because a second key is a second
thing to lose. A database with no key refuses enrolment rather than storing a secret in the clear.

**An unconfirmed factor is not required.** Half an enrolment must never lock anybody out; the requirement starts at
confirmation. Requiring a second factor from *every* account is an owner decision and is not assumed here — it is one
line in `app.mfa_required_for`, and it belongs in this file before it belongs in a migration.

**A code is accepted once for signing in, and the drift window is ±30 seconds.** The replay guard is not applied when
removing the factor: the person is already inside the session, and blocking a removal for thirty seconds after a
sign-in only hurts the legitimate case.

**Cost of reversing:** drop the four functions and the `mfa_factors` columns; no other module reads them.

## 2026-12-27 — the module carries its own copy, so no shared locale file is edited (M23)

**القرار: نصوص الشاشة في `src/core/access/copy.ts` مش في `ar.json`.** Sixteen modules are in flight against one
`ar.json`; a new top-level namespace per module is a merge conflict in a file every branch touches, and a raw key on
screen is what happens when the patch lands in the wrong order. The module's dictionary is two typed objects (Arabic
and English) and the screens read it directly. `tests/unit/locale-keys.test.ts` is unaffected: it checks literals whose
first segment is a top-level key in `ar.json`, and these are not.

## ADR M23-6 — one identity system: Supabase Auth owns MFA and sessions (2026-12-27)

**Context.** The M23 delivery brought three migrations. `0142` is the permission-administration API and is the
module's value. `0143` created a local session table with its own revocation, and `0144` implemented TOTP in SQL over
`pgcrypto`, with `mfa_required_for` and `mfa_verify_for` for the sign-in function. Both were written before `0153`
existed.

**What is true in the tree.** `0153` enforces a Supabase Auth AAL2 session for administrators and finance roles, and it
is applied and verified on production: an `aal1` session of the administrator was granted 0 of the 85 permission codes its
roles hold and `app.is_admin()` answered false, while `aal2` granted 85 of 85 (measured, `count(*) from public.my_permissions()`). The factor lives in `auth.mfa_factors` and the session
in `auth.sessions`. Supabase Auth is therefore already the thing that decides who is signed in and at what assurance
level.

**Decision.** `0143` and `0144` are not applied and not carried in the tree. A second TOTP verifier and a second
session table would mean two secrets that must agree and two places a revocation must reach, and the product would
have to pick one at every gate. Sessions are listed and revoked through `auth.sessions` with the service role; a
second authenticator is enrolled with `auth.mfa.enroll`, which is what lets a person add their own device without the
setup key ever passing through a conversation. `0159` (the delivery's `0142`) reads its two live-session counts from
`auth.sessions` for the same reason.

**Consequence accepted.** Session management is a thin client over Supabase Auth rather than a table of our own, so a
session row's extra metadata is whatever Supabase records. The module's own proof of immediate effect is made on
permissions, not on sessions: a withdrawn permission stops the next request on the same token, with no re-sign-in.

## ADR MFA-1 — the authenticator requirement is removed at the owner's request (2026-12-27)

**Decision.** The owner asked for both halves to go: the enrolled authenticator and the AAL2 condition `0153` added.
`0162_mfa_enforcement_removed.sql` is the migration. `0153` stays applied and unedited; a new migration reverses
enforcement, because an applied migration is history and history is not rewritten.

**What changed in the schema.** `app.mfa_required()` now answers `false` and keeps its grants, so the three callers
that ask it — the client's `rpc('mfa_required')` door in `src/app/RequireSession.tsx`, the capability fallback in
`src/core/auth/supabase.ts`, and `0153`'s own gate inside `app.has_permission` — all switch off together and each can
still ask the question. `public.mfa_required()` was left alone: it forwards. `app.is_admin()` lost its
`and app.current_auth_level() = 'aal2'` conjunct. `app.has_permission()` was restored to its pre-`0153` body, taken
from `0042_appointment_revocation.sql` (the last migration before `0153` that defines it), with `0153`'s widened
`search_path` kept. The factor `cdf9b781-25c8-4e90-bd92-3530bdbc1563` was deleted from `auth.mfa_factors`.

**Measured, on production (`stuqksfglmttcgidjbhs`), with the administrator's own claims:**

| moment | assurance | permissions granted | `app.is_admin()` | `app.mfa_required()` |
| --- | --- | --- | --- | --- |
| before `0162` | `aal1` | 0 | false | true |
| before `0162` | `aal2` | 85 | true | true |
| after `0162` | `aal1` | 85 | true | false |

After the apply, no function in `app` or `public` contains the string `aal2` (0 of them, checked over `pg_proc.prosrc`);
`app.current_auth_level()` reads the claim and gates nothing. A password-only sign-in then opened `/admin`.

**Cost accepted.** Administrator authority on this database is now a password and nothing else. A stolen or guessed
administrator password is full read and write access to every record, including the audit trail, and nothing in the
product will ask for a second factor. The owner was told this and chose it anyway.

**Way back.** A new migration that restores the `aal2` condition and re-enrols a factor through `auth.mfa.enroll`.
Nothing in `0162` needs reverting to do it; it is additive again.

## 2026-12-28 — removing «الخطط» keeps the fee, inside the subscription

**Assumed.** The owner's «شيل مفهوم الخطط وخليها اشتراكات» removes a subject from the money area, not the ability to set
what a subscription costs. A subscription row cannot exist without a plan row (`fees_subscription_save` takes
`plan_id`), so deleting the plans screen outright would have made the fee unsettable and the subscriptions screen
unusable. The plans screen's work therefore moved into the subscriptions screen as a folded «أنواع الاشتراك» section,
on the same read and the same write.

**Alternatives.** (a) Keep the screen and hide the tab — leaves a screen with no way in. (b) Drop `plan_id` and put the
amount on the subscription — a schema change to the money model with a data migration, for a wording decision.
(c) Keep the tab — refused by the instruction.

**Cost of reversing.** Low: the section is one component (`FeesTypes`) and the tab can come back in one line of
`FinanceTabs`. No table, row or function was dropped, so no data was lost.

## 2026-12-28 — the leader's progression screen keeps its own name

**Assumed.** «توحيد اسم «الشارات والأوسمة» في بوابة العضو» is about the member portal. The leader's menu has two
screens — «الشارات والترقيات» (`/leader/awards`) and «الشارات والأوسمة» (`/leader/badges`) — and giving both one name
would put two identical entries in one menu, which is a worse defect than the one being fixed.

**Alternatives.** Rename the leader's awards entry too (one name, two identical entries); merge the two leader screens
(a product change nobody asked for).

**Cost of reversing.** One locale string per language.

## 2026-12-28 — the permission catalogue reads in Arabic from the client, not from a new column

**Assumed.** The catalogue's Arabic does not need a schema change: `src/core/permissions/labels.ts` already composes a
sentence from the module and the action, and it is tested. The screens now use it, and keep the code visible on every
row. The English `permissions.description` in 0012 stays where it is and is still what the English screen prints.

**Alternatives.** Add `permissions.description_ar` and a second column in two read functions — two sources for one
fact, and a migration for a display decision.

**Cost of reversing.** Low: the labels are one module with one exported function per question.

## 2026-12-28 — the leader's portal, and the area a leader may still enter

**Decision.** The owner's instruction: «القائد يدخل بوابة القائد، مش بوابة الإدارة». The roles that lead — `gsl`,
`dgsl`, `unit_leader`, and the deprecated `leader` — are named the leader portal by `app.my_portal()` (`0254`). An
administrative role wins over a leadership one, so an account that governs keeps the administrative portal.

**Why a second function was needed.** The home portal and the areas an account may enter are two different questions.
The group leader's home is the leader portal and the group's structure, membership, finance and stores are still their
work; a unit leader's are not. Moving the group leader without the second answer would have closed every governance
screen they hold, which is a function removed by a routing change — the one thing the brief forbids. `app.portal_access()`
answers both in one call, so the guard asks whether the area is in the list instead of interpreting a role or a
permission code itself.

**Why the appointments are read.** A real leader is made by an appointment: `position_definitions.role_code` is the
role the post acts in (`0039`), and a group leader or unit leader may hold no row in `user_roles` at all. A routing rule
that reads only `user_roles` routes the real people by accident and the test accounts by design.

**The deprecated `leader` role: left alone.** The first version of this change made it a synonym of `unit_leader` by
copying that role's grants — additive, and defensible on paper. The database harness refused it: three checks that
exist to protect the owner's own rulings turned green at once (a `leader` issuing certificates, approving a badge,
reading another unit's calendar), because `unit_leader` carries `progression.manage` and `attendance.manage` that
`leader` deliberately does not. A role that quietly widens is worse than a role that is narrow, so the grants are not
copied. The role carries no post (`0039` mapped none to it) and the four holders on production are test accounts
(measured 2026-12-28). Retiring it — and moving those accounts to `unit_leader` — is the owner's decision, and the
recommendation here is yes: it is a name with no post behind it.

**Cost accepted.** A group leader now lands in the leader portal and reaches the organisation's screens through one
menu entry rather than by default. Two administrative areas stop being reachable from a unit leader's account: the
organisation-wide dashboard and the organisation-wide reports. Neither is scoped to a unit today, so what they showed a
unit leader was other units' numbers; the honest state is that they are no longer opened, and the fix is a unit scope on
those screens, not a routing exception.

**Way back.** One migration that restores `0177`'s body of `app.my_portal()` and drops `app.portal_access()`; the
front-end guard falls back to the home answer alone when the function is absent, which is the behaviour before `0254`.


## 2026-12-28 — approval is a decision, management is not

**Decision.** `app.approve_badge` and `app.reject_badge` ask `progression.approve`, and `app.badge_capabilities` answers
the same expression (`0255`). `0155` had recorded the owner's ruling — «the leader records, the administrator approves»
— in its own comment and then allowed `progression.manage` as a third way in, which handed the approval to every role
that manages the programme, `unit_leader` among them.

**Why it surfaced now.** Moving the leadership roles into the leader portal required knowing what each role may do.
Copying `unit_leader`'s grants into the deprecated `leader` role turned three harness refusals green at once, and the
badge one led back to this guard. The test that protects the owner's ruling was the only thing that noticed.

**Cost accepted.** A unit leader who could approve a badge yesterday cannot today; the work goes to the group leader or
the administrator, which is what the ruling says. Nothing else in either function moved: both bodies are `0155`'s,
verbatim, with one predicate narrowed.

**Way back.** One migration that restores the two-argument guard and the door's third disjunct. Nothing else depends on
it.

---

# The badge wording is the source's, not ours (owner's answer, 2026-12-29)

Three badge pages were held back for `needs_visual_review`: `baraem-12` carries «(5) دقائق» inside its first
requirement, and `kashafa-78` and `kashafa-87` say «7 متطلبات مما يلي» over eight listed requirements. The owner read
all three verbatim, as stored, and answered «كله تمام».

**The ruling.** Nothing changes.

- The «(5)» is part of the requirement's text. It is not a placeholder and not a column that failed to fill.
- «7 متطلبات» over eight lines is intentional: it means seven of the eight, and it is consistent with the curriculum.
  **Do not correct it to 8 and do not delete a requirement to make the numbers match.**
- The spelling in the source («لكي يتحصل»، «من إختياره») stays. The product shows the curriculum's text, not a
  corrected edition of it.

**If a check ever flags this, the check is wrong.** `check-copy`'s families and any requirement-count assertion must
not treat these as defects. A future run that reads eight-versus-seven as a bug will silently destroy the source text.

---

# Certificates are verified inside the system, not outside it (owner, 2026-12-29)

His words: **«الشهادات من داخل السيستم وليس خارجها»**.

**The ruling.** The public verification page comes off the site — the route, the page, and every link or entry that
pointed at it. Verification happens where the record lives: the member reads their own certificates in their portal
with the serial and the code, and an administrator looks any certificate up by serial from the certificates screen.

**The consequence, stated plainly.** A certificate handed to somebody outside the group can no longer be checked by
them. The serial on the paper is an internal reference, not a public key. That is his call, taken knowingly, and it is
recorded here so a later run does not "restore" the public page as a missing feature.

---

# 0276 was edited after it had been applied (2026-12-29)

The rule is that an applied migration is never edited. This is the one place it was, and the reason is worth keeping.

0276 was written to fix `app.certificate_code()`, which could not resolve `gen_random_bytes` and so made every
certificate issue fail. The first version named the generator `extensions.gen_random_bytes`. Production accepted it —
Supabase keeps that function in an `extensions` schema — and the harness that builds a database from these files
rejected it, because it has no such schema: `1655 passed, 1 failed: schema "extensions" does not exist`. A function
that only resolves in production is a function that cannot be tested, which is how the original defect survived a green
suite in the first place.

So 0276 was rewritten in place to give the function its own `search_path` (`pg_catalog, public, app, extensions`) and
call the generator unqualified, which resolves in both. It was safe to edit rather than add 0278 because the change is
idempotent — `create or replace function` plus an assertion that produces no rows — and because the version was applied
for less than an hour, on one project, by this queue alone. Production was re-applied and its own assertion passed;
`verify-schema` on the tree is 1656 passed, 0 failed.

**The lesson is not "editing applied migrations is fine".** It is that a fix validated only against production is not
validated, and that the harness which builds from the files is the check that catches it.

## 2026-12-29 — a notification is a row about one thing, produced where the thing happens

**Decision.** Three kinds, each with one recipient set computed from the permission the acting screen checks
(`app.notification_audience`), one subject, and one screen: `badge_pending` (written by a trigger on `member_badges`, in
the award's own transaction), `meeting_register_missing` and `invoice_overdue` (written by `app.notifications_sweep`,
called by the reader, for the caller only). A unique index on `(user_id, kind, subject_id)` makes the sweep idempotent
and keeps a cleared row cleared.

**Why the sweep is not a scheduled job.** There is no scheduler in this project's environment, and a notification nobody
can see until they open the product gains nothing from being written at 03:00. The reader is the producer for the
time-based conditions, in the same call that returns the count, so the number in the bar and the rows on the screen
cannot disagree. The cost is that a condition is written when the person first looks; the state itself is computed from
the tables every time, so nothing is stale.

**What the audience function does not expand.** `delegations` and appointments are resolver branches `app.has_permission`
has and `app.notification_audience` does not: a delegation is temporary and rare, and an appointment grants nothing today
because `position_definitions.role_code` is empty in the data (measured by the 0256 block of `verify-schema`). A person
who holds authority only through a delegation does not receive the row; the work is still on its own screen, which is
where the product puts it for everybody. Reversal is one `create or replace` that adds the two branches.

**Why the audit log got its own area key.** The log is read by the administrator (`0009`'s policy on the table is
`is_admin()`), and every other area key is held by people who would be refused by the screen. `audit` is
`is_admin() or audit.view`; the catalogue code exists since `0012` and no template grants it, so a role designed later
can be given the log without a second migration.

**Cost accepted.** The badge notification reaches administrators and holders of `progression.approve`, which by template
is nobody but the administrator — so on a fresh database the approval queue's notification is an administrator's. That is
the same set the queue screen admits, and it is the honest state of the roles rather than a wider audience invented here.


## 2026-12-29 — the audit log names its columns in Arabic, and a missing actor is the system

**Decision.** The field column of `/admin/audit` prints an Arabic label for every column of the fourteen audited tables
(88 of them, `audit.field.<column>`) and falls back to the column's own identifier for anything it does not know. An
actor the row does not have is «النظام», with a hint that the change came from a data load or an automatic step; a row
whose account has been removed says «حساب محذوف».

**Why not raw keys.** The alternative — leave every field as `unit_id` — is defensible for evidence, and it was the
first shape of the screen. It fails the one reader this screen exists for: an owner who does not read identifiers opens
the log to answer «what changed on this member», and `unit_id, status` is not that answer. The fallback keeps the
evidence honest where a label is missing, because a column with no label prints its own name rather than a guess.

**Why «النظام» and not «مش معروف».** `app.audit_row` writes `app.current_user_id()`, which is null when there is no
session: a seed load, a migration, a cascade, a step the database took itself. Those are all the system acting, not an
unknown person, and «not known» in an audit log invites the reader to suspect a gap in the record. The distinction is
kept where it is real: an id with no name means the account is gone, and it says so.

**Cost accepted.** 176 locale strings (88 per language) that a new audited column will not have until somebody adds it;
until then it prints its identifier, which is visible and honest. The label map is data, not logic: adding one is a
locale edit, not a migration.

## A migration records itself, and the harness proves it (2026-12-29)

**Decision.** From `0279` on, every migration file ends by inserting its own version and name into
`supabase_migrations.schema_migrations`, and `db/scripts/verify-schema.mjs` applies the file to a scratch database and
then asserts the row is there. Two assertions per file: the source contains an insert of its own version, and the table
holds the row after the file runs. A file that forgets fails the gate before it can reach production.

**Why.** Two migrations shipped without recording themselves: `0277` and `0268`. In both cases the SQL ran, production
had the objects, and the version row was never written. The drift gate then failed on main - `0268` was recorded by hand
on 2026-12-29 after checking that all six of its functions existed - and a gate that is red for a bookkeeping reason is a
gate people learn to skip. A promise to remember is not a check; this is.

**Why the harness and not a grep.** A grep for the version literal passes on a comment that mentions it. Applying the file
and then asking the table whether the row exists cannot be fooled that way. The check was proved by writing a `0279` file
that runs but does not record itself: the harness reported both failures and then the fixture was deleted.

**Why the cutover is a boundary, not a rewrite.** The 211 files before `0279` were applied by a path that recorded them;
adding an insert to each now would prove nothing about what production actually ran. The boundary is written in the
script, next to the check.

## A success clears the identifier's count, and the address keeps its window (0310)

**Decision.** `0310` redefines `app.record_login_attempt` so that a successful attempt is stored with no address. A
success therefore resets the identifier's failure count, which `app.login_backoff` (0309) measures from the last success
on that hash, and leaves the address's count untouched, because the address's failures are a fifteen-minute window that
no single success can clear. The signature, the callers (`public.record_login_attempt` for the sign-in edge function, and
the two resolvers in `0168`/`0171`) and the grants from `0308` are unchanged.

**Why the two counts are different kinds of number.** The identifier count is a courtesy: a person who mistypes twice and
then gets it right should not carry a delay afterwards, so their own success resets their own count. The address count is
a spray signal: many failures from one address, whatever the identifiers. Under the shared "measured from the last
success" rule, one success from that address cleared it, so an attacker could clear the spray ceiling by signing in to
their own account between rounds, and the address dimension 0309 added would never reach its ceiling where it matters.
The delay ladder itself is unchanged; only what a success resets changed.

**Cost accepted.** `login_attempts` no longer records which address a successful sign-in came from. Failures keep their
address, which is what the limiter and any review of a spray need. A record of successes by address, if it is ever
wanted, belongs in its own table and not in a counter that a success can reset.

**How the file proves it.** The migration asserts the value it produced rather than a row count: it records one success
and one failure through the function against a documentation address (`203.0.113.0/24`), asserts the success row carries
no address and the failure row keeps its own, and deletes both rows before the block ends. No production row is read or
asserted, and applying the file leaves nothing behind.
## The drift gate is a script, not a workflow step (2026-12-30)

**Decision.** The migration drift check is `npm run db:drift`, and `npm run verify` runs it as its last step. The
command is `node db/scripts/check-migrations-applied.mjs --warn-when-unmeasured`. The same check still runs in the
migrations workflow after a push, and the deploy workflow keeps the step it already has. Nothing new is added to a
workflow file.

**Why.** A commit that put the gate inside `deploy.yml` was refused by GitHub: the repository's push credential may not
create or update `.github/workflows/deploy.yml` without workflow scope, and the owner will not be asked for a broader
token. A check that lives inside a workflow file can only be changed by a credential the repository does not hold, so the
gate moves to the place every push already goes through: `npm run verify`, run by whoever is pushing, on the machine that
has the connection.

**What it measures.** The same thing it measured in the workflow: every migration file on `origin/main` is recorded in
`supabase_migrations.schema_migrations` in production. The run that produced this decision read 242 files and 242
recorded rows.

**Cost accepted.** `--warn-when-unmeasured` makes the absence of `SUPABASE_DB_URL` a loud WARN and exit 0 rather than
exit 2. Without that, a runner that builds the app without the production secret would fail every deploy, including the
deploy that fixes the drift. The trade is stated where it can be read: on a runner without the credential, the verify
chain prints `WARN drift was NOT measured` and a green run there does not mean drift was measured. Everywhere else,
including the direct invocation and both workflows, a missing connection is still exit 2, because a gate that cannot see
production has not passed.

## A design patch is judged on the running app, not on its harness (2026-12-30)

**Decision.** Every design patch is opened on the running app (the live build, signed in, at 1440 and at 390) before it is
pushed. The repository harness that produced it is a first check, not the gate, and a green harness is not evidence that a
screen works.

**Why.** The five-moves patch (0004) passed the harness it shipped with and broke two real screens on build `1798613522181`.
On the dashboard the numbers band took a petrol background while the cards inside it kept a white one, so the figures were
drawn in the on-dark ink on white: a page built to show numbers showed none. On the stage screen the «المرحلة» badge merged
into the stage name, the stage number sat in a pale circle over the title, and the fifth stage wrapped to a second row at
1440. Neither is a matter of taste: it is text a person cannot read. The patch was reverted from main the same hour and the
live site returned to the previous look.

**Cost accepted.** A manual look at two viewports before each design push. The alternative is what happened here: a harness
that says yes, a deploy that ships, and a person finding out.
