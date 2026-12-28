# Responsive test report — Phase 01

**What was run:** `e2e/responsive.spec.ts` and `e2e/a11y.spec.ts` through `playwright.layout.config.ts`, against the
development harness (the real shell, the real screens, fixtures, no backend).

**Command:**

```
CI=1 npx playwright test -c playwright.layout.config.ts responsive --project=phone-390 --project=desktop-1440
```

**Result:** 16 passed (8 widths × 2 projects), 1.2 min. 0 failed.

---

## 1. The matrix

| Width | Screen set | Assertions |
|---|---|---|
| 320 | public, dashboard, members, organisation, inventory | no sideways scroll, no clipped label, no target under 32px |
| 360 | same | same |
| 390 | same | same |
| 768 | same | same |
| 1024 | same | same |
| 1280 | same | same |
| 1440 | same | same |
| 1920 | same | same |

Each width runs as its own test, so a failure names the width and the screen in the test title rather than "responsive
is broken".

## 2. What the assertions mean

- **Sideways scroll** — `documentElement.scrollWidth - clientWidth` must be `≤ 0`. A page that scrolls sideways on a
  phone hides a column and teaches the reader that the product is cut off.
- **Clipped label** — no button, tab, chip, badge or label may have `scrollWidth > clientWidth` while its overflow is
  hidden. That is text disappearing inside its own box.
- **Small target** — no interactive control may measure under 32px in either dimension (the 44px rule applies on a
  coarse pointer and is asserted separately in the a11y spec).

## 3. The list pattern

A table becomes a card list below 640px (`DataTable` → `.as-table--cards`): each row is a card, each cell keeps its
column name through `data-label`, the primary column leads, and a column marked `optional` is dropped rather than
pushed off-screen. The same rows, two presentations, one source.

## 4. Screens captured

Before/after captures at 390 and 1440 in Arabic for the dashboard, the badges screen, the reports screen and the public
page are in `docs/screenshots/phase-01/` (added with the next commit) and were reviewed as pixels, not as DOM state.

## 5. What this does not prove

- The hosted, authenticated application: the harness supplies fixtures and a review account in the URL.
- Long content: no 500-row table, no 60-character Arabic name, no slow network. A load and content-extremes pass is a
  separate piece of work.
- Print layout: only the certificate paper was rendered, and only as a preview (`design/certificates`).
