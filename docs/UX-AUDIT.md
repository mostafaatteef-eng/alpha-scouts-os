# UX audit — Phase 01

**Method.** Every screen named below was opened in the running application (development harness with fixtures, no
backend) at 390 and at 1440 in Arabic, and the values quoted are read from the live DOM, not judged by eye. Contrast is
measured from `design-system/tokens.json`. Where a number appears, it is a measurement.

**Severity.** S1 blocks a task or misleads · S2 costs time or trust on a normal task · S3 polish.

---

## 1. The shell and the sidebar

| # | What was measured | Why it matters | Sev | State |
|---|---|---|---|---|
| S-01 | The sidebar was transparent over the paper: menu and page were one surface | no edge, so the eye could not tell chrome from content | S2 | **fixed** — panel: white surface, one hairline |
| S-02 | Group heading 12px/600 in `#5A6B73` against entries at 15px/500 in `#4A5A63`, 7 groups over 21 rows | the heading was the smallest, faintest thing in the column: the menu read as one flat list | **S1** | **fixed** — heading is the heaviest weight in the column, a 1px rule runs to the panel edge, 16px of air above each group |
| S-03 | Every nav icon at a flat 2px stroke across twenty different Lucide shapes | icons looked drawn by two hands | S2 | **fixed** — one stroke weight (1.75px), one size (18px) |
| S-04 | Active row carried a tint only | one signal; a reader who does not perceive the tint lost the position | S2 | **fixed** — filled shape plus a 3px inline-start bar |
| S-05 | Brand block scrolled away in a long menu | the way home disappeared | S3 | **fixed** — sticky, separated by the same hairline the groups use |
| S-06 | Top bar held a language button, a theme button and the account at equal weight | three primary-looking controls; the one people look for had no priority | S2 | **fixed** — the two settings drop to quiet, the identity keeps its weight behind a hairline |
| S-07 | Phone bar labels at 10px | below the product's own 12px floor | S2 | **fixed** — 11px labels, 48px targets |
| S-08 | Sidebar is 268px at 1024–1280 and the content column is uncapped | at 1440 the reading column ran to 1440 minus the sidebar | S3 | **fixed** — content capped at 1280 and centred |

## 2. The landing page

| # | What was measured | Why it matters | Sev | State |
|---|---|---|---|---|
| L-01 | The page had a hero, values, news and a footer | five of the nine sections the owner asked for were absent: stages, programme, achievements/verification, FAQ, how to join | **S1** | **fixed** — stages, programme, verification band, FAQ and join are in, in both languages, every link to a route that exists |
| L-02 | The hero's arch card repeated the headline's own words | decoration that says nothing twice | S3 | open — the hero is unchanged |
| L-03 | No achievements section | the product publishes no achievements data; a row of invented figures is prohibited (rule 7) | — | **deliberate** — the verification band carries the verifiable claim instead; an achievements section needs real data from the owner |

## 3. Dashboard, reports, badges

| # | What was measured | Why it matters | Sev | State |
|---|---|---|---|---|
| D-01 | Metric value 28px, label 12px, body 15px — three sizes inside 16px | a screen of cards read as one density with no focus | **S1** | **fixed** — figures 32px, labels 12px, card titles 15px/700, table cells 13.5px |
| D-02 | The badges and reports screens set their title in gold text (`#6E5518`) | passes AA, but gold is an accent, never a word; it put the first focus on decoration | S2 | **fixed** — titles are ink, gold stays on the mark |
| D-03 | Each badge card carried five 11px lines in the muted colour | below the 12px floor, and five lines of one weight is the "no focus" complaint | **S1** | **fixed** — 12px in the second text colour; card titles 15px/700 |
| D-04 | At 390 the dashboard stacked its KPIs one per screen | four numbers that should be read together became four screens | S2 | **fixed** — two columns at 390 with the card recomposed (12px padding, 12px label, 17px note line); six figures now fit one screen, measured at 176px per column, no sideways scroll |
| D-05 | Badge cards put three actions at the bottom of a tall card, far from the badge's name | the action is separated from its subject | S2 | **fixed above 760px** — the card is two columns: the badge on one side, its decision on the other, at the top. Stacked on a phone, where the bottom of the card is where the thumb is |
| D-06 | Reports figures were 18px/600 against 11px labels, and money figures were set in gold text | a figure sat 7px above its own caption, so a card of four read as four equal grey lines; gold-as-text again | S2 | **fixed** — 24px/700 values against 12px labels in the second text colour, and money is ink like every other figure |

## 4. Forms and controls

| # | What was measured | Why it matters | Sev | State |
|---|---|---|---|---|
| F-01 | **Withdrawn — this was my own measurement error.** The first check looked only for `label[for=…]` and reported the dashboard's three filter selects and the members list's one as unnamed. All four are wrapped in a `<label>` that carries their word, which is a valid and complete name. Re-measured with the element's own `labels` collection (what the accessibility tree uses): every control on the dashboard, the members list and the organisation screen has a name. | — | — | **no defect** — `e2e/a11y.spec.ts` now asserts it properly |
| F-02 | Field boundaries at 1.50:1 against the paper | below WCAG 1.4.11's 3:1 for a control boundary | **S1** | **fixed** — `--as-field-line` at 4.21:1 |
| F-03 | Muted text at 3.20:1 | below AA 4.5 for small text | **S1** | **fixed** — `--as-ink-3` at 4.92:1 on stone |

## 5. What this audit did not cover

- The authenticated production application: every measurement here is the development harness with fixtures.
- Real data extremes: no 500-row table, no very long Arabic name, no slow network.
- The finance, health, transport and library screens: not opened in this pass.
- Print and PDF output: only the certificate paper was reviewed, and only as a preview.
