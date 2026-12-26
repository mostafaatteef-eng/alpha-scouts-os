# DESIGN-00 — audit of the running application

**Date:** 2026-12-26 · **Scope:** every screen that exists in the deployed build · **Method:** the screens below were opened in Chrome at 1440×900 and 390×844 and inspected as pixels; contrast is measured from `design-system/tokens.json`, not judged by eye; behaviour claims are read from the code that runs them.

Screens inspected: login (desktop, mobile), admin dashboard (desktop, mobile), organisation (desktop Arabic, desktop English, mobile), members registry (desktop, mobile), applications (desktop, mobile), and the short path `#/members`.

Severity: **S1** blocks a task or misleads a visitor · **S2** costs time or trust on a normal task · **S3** polish.

## Fixed in this batch

| # | Screen | What happened | Impact | Sev | Evidence | Fix |
|---|---|---|---|---|---|---|
| D-01 | every screen at 390 px | the mobile bar rendered only `portal.nav.slice(0, 4)`; finance, permissions and settings were unreachable on a phone | three admin destinations could not be opened at all on the device most leaders use | **S1** | `fixed-dashboard-mobile.png`, `org-mobile.png` | all items render; the bar scrolls horizontally (`overflow-x:auto`, `min-width:64px` per item) |
| D-02 | top bar on every screen | a menu button, a global search field and a notification bell with no handlers | a control that looks live and does nothing teaches people the app is broken, and contradicts rule 7 | **S1** | the top bar in every screenshot | removed until the behaviour exists; a unit test asserts they do not come back |
| D-03 | 11 user-facing places | `--as-ink-3` `#6f7d7a` on paper **3.20:1**, on white **4.29:1** | muted text (table sub-labels, notes, metric labels) fails AA for small text | **S2** | measured from tokens | `#556460` — **4.63** on paper, **6.22** on white |
| D-04 | every form field | input border `--as-line-strong` **1.50:1** against paper | the boundary of a field is below the 3:1 WCAG 1.4.11 asks of a control | **S2** | login screen, application form | new `--as-field-line`: **3.13** on paper, **4.21** on white, **3.62** on the tinted surface |
| D-05 | login | a successful membership-number sign-in left the visitor on the login screen | the flow looked broken after a correct password | **S1** | login screen | navigates to the portal (or the remembered route) |
| D-06 | any protected route | opened without a session it rendered "page not found" | a link followed from outside read as a broken site, and a real 404 lost its meaning | **S1** | reported live on `#/members` | `RequireSession`: "sign-in required" with the way in; short paths redirect to the real route |
| D-07 | sign-in with Google | the return URL was built from `window.location.origin`, so on Pages it landed on the domain root and 404'd | nobody could sign in on the deployed URL | **S1** | reported live by the owner | `appBaseUrl()` builds from `import.meta.env.BASE_URL`; tested at `/` and at `/alpha-scouts-os/` |
| D-08 | admin dashboard | three hard-coded status cards, one of them a permanent "database unverified" FAIL | a card that always fails teaches people to distrust the numbers beside it | **S2** | `dashboard-desktop.png` | the dashboard measures connection, session and readable counts at load |
| D-09 | organisation, 390 px | the status column was pushed off-screen; the essential state was invisible | the one column a leader scans for was the one clipped | **S2** | `org-mobile.png` | optional columns drop below 640 px |
| D-10 | organisation | capacity rendered `24 / 18` instead of `18 / 24` — the RTL context reordered the numbers | a wrong ratio, read as fact | **S2** | `org-desktop.png` | `<bdi dir="ltr">18/24</bdi>` |

## Open

| # | Screen | What happens | Impact | Sev | Proposed fix |
|---|---|---|---|---|---|
| D-11 | mobile bar | it scrolls, but nothing signals that more items exist beyond the fifth | a leader may never discover finance or settings | S2 | a "more" sheet, or a fifth slot that opens the rest; decide inside the chosen direction |
| D-12 | all screens | loading is a line of text, not a skeleton; no layout is reserved | the page jumps when data lands | S3 | skeletons in the component library |
| D-13 | all screens | dark mode is defined in tokens but no screen has been inspected in it | an unverified theme is an unverified claim | S2 | dark screenshots in the review set for each direction |
| D-14 | members, organisation | at 390 px a table with four columns still scrolls sideways; the applications screen uses cards instead | two patterns for the same job | S2 | one list pattern (cards under 640 px) in the component library |
| D-15 | shell | `:focus-visible` is 2 px and consistent, but there is no skip link and no landmark beyond the nav | keyboard users cross the whole bar on every page | S3 | skip link and a labelled `<main>` |
| D-16 | leader, member, parent portals | they render the admin dashboard component, so they show admin-shaped metrics | the member and parent portals must be visibly simpler (a standing requirement) | S2 | portal-specific home compositions in the chosen direction |
| D-17 | all screens | the type stack is a generic system stack; Arabic line-height and letter-spacing are not tuned | Arabic body text sets tight and uneven at small sizes | S2 | an Arabic type scale (see the RTL work) |
| D-18 | top bar | icon-only buttons carry `aria-label` but no visible tooltip | sighted users guess | S3 | tooltips on icon-only controls |
| D-19 | numbers everywhere | Western digits inside Arabic text, with no stated policy | mixed numeral styles across screens and exports | S3 | a decision from the owner: Arabic-Indic (٠١٢) or Western (012) in the Arabic UI |

## Contrast, measured

| Pair | Ratio | AA (4.5 text / 3 UI) |
|---|---|---|
| ink on paper | 11.40 | pass |
| ink-2 on paper | 5.00 | pass |
| ink-3 `#6f7d7a` on paper | 3.20 | **fail** (before) |
| ink-3 `#556460` on paper | 4.63 | pass (now) |
| gold `#FBC854` as text on paper | 1.16 | **fail** — never used as text |
| gold-ink `#6d5309` on paper | 5.41 | pass |
| primary `#0C5158` on paper | 6.70 | pass |
| white on primary | 9.00 | pass |
| success / warning / danger on their soft surfaces | 4.54 / 5.15 / 5.08 | pass |
| line-strong `#bfb5aa` on paper (was the field border) | 1.50 | **fail** |
| field-line `#847a6e` on paper | 3.13 | pass (now) |
| dark: ink / ink-2 / primary / gold-ink on surface | 14.19 / 8.04 / 6.88 / 11.58 | pass |

## Where `--as-ink-3` is used

Nineteen declarations, split by whether a screen actually renders them:

- **11 user-facing** — `.as-faint`, `.as-input::placeholder`, disabled field text, `.as-brand__sub`, `.as-search svg`, `.as-metric__label`, table caption, `.as-table__sub`, `.as-state__icon`, `.as-mobilebar a`, `.as-chip--muted`. These were the priority and are fixed by the token change.
- **8 in components no screen uses yet** — `.as-hint`, `.as-nav__group`, `.as-breadcrumbs`, `.as-kbd`, `.as-profile__role`, `.as-cal__cell--muted`, `.as-kanban__meta`, `.as-tag`. The same change cleans them at no extra cost, but they were not the reason for it.

## Not audited, and why

- The public application form: not built yet (blocked on the verification provider, B-30).
- Finance, attendance, badges and the member card: those screens do not exist.
- Print and PDF output: no report exists yet.
- Real content extremes: no long Arabic names, no 500-row table, no slow network. This is an audit of the shipped state, not a load test.
