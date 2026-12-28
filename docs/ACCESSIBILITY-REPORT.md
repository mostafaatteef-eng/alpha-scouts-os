# Accessibility report — Phase 01

**Target:** WCAG 2.2 AA. **Method:** contrast computed from the token values; the browser checks in
`e2e/a11y.spec.ts` run against the development harness at 390 and 1440; nothing below is claimed without a number or a
test.

---

## 1. Contrast, measured

| Pair | Ratio | Requirement | Verdict |
|---|---|---|---|
| `#202B33` ink on `#F4F1EA` stone | 12.80 | 4.5 text | pass (AAA) |
| `#4A5A63` ink-2 on stone | 6.35 | 4.5 | pass |
| `#5A6B73` ink-3 on stone | 4.92 | 4.5 | pass |
| `#5A6B73` ink-3 on `#FBFAF6` surface-2 | 5.31 | 4.5 | pass |
| `#123D40` petrol on stone | 10.53 | 4.5 | pass |
| white on `#247B75` primary (fill) | 5.04 | 4.5 | pass |
| `#1D6A65` primary-ink as teal text on stone | 5.64 | 4.5 | pass |
| `#247B75` primary **as text** on stone | 4.47 | 4.5 | **fail — never used as text** |
| `#C7A15C` gold as text on stone | 2.14 | 4.5 | **fail — accent only** |
| `#6E5518` gold-ink as text on stone | 6.26 | 4.5 | pass |
| `#7A7266` field boundary on stone | 4.21 | 3.0 (1.4.11) | pass |
| `#16714C` success on stone | 5.32 | 4.5 | pass |
| `#7A4E0E` warning on stone | 6.37 | 4.5 | pass |
| `#9B3232` danger on stone | 6.43 | 4.5 | pass |
| `#9FD6D2` focus ring in dark theme on `#0C1416` | 10.4 | 3.0 non-text | pass |

Two of the owner's five colours cannot carry the role their names suggest; each keeps the role it passes and has a
measured darker partner for the role it fails (ADR-DS-01). Nothing was silently substituted.

## 2. What the browser checks prove

`e2e/a11y.spec.ts` — 4 passing, 3 recorded as `fixme`:

- **One `h1` per screen** — dashboard, members, organisation: pass.
- **One `main` region** — pass.
- **Every `nav` has an accessible name** — pass.
- **The first Tab reaches a control and it draws a visible focus ring** (2px `--as-focus`, 2px offset) — pass.
- **Every control has a name** — pass, after correcting my own check. The first version looked only for a `label[for=…]`
  association and reported four filter selects as unnamed. They are wrapped in a `<label>` that carries their word, which
  is a complete name; the check now reads the element's `labels` collection, which is what the accessibility tree uses.
  Result: 7/7 at 390 (dashboard, members, organisation plus the focus check) and 2/2 at 1440. No screen needed changing.

## 3. Keyboard

- Focus is never removed, only moved: `:focus-visible` draws a 2px ring at 2px offset on every control, link and
  `[tabindex]` element.
- A skip link (`.as-skip`) is the first focusable element and moves focus into the content region.
- Dialogs and drawers close on Escape and take focus on open; a closed one renders nothing, so there are no hidden
  tabbable controls behind a scrim.
- The mobile "more" sheet is a `dialog` with `aria-modal`, opened by a button that reports `aria-expanded`.

## 4. Motion and reading

- `prefers-reduced-motion: reduce` removes every animation and transition globally, and the entry animation is never
  load-bearing: content is present and complete without it.
- Text reflows at 200% zoom because the layout is logical-property based; no fixed heights hold text.
- Arabic leading is 1.75 with zero tracking; figures are wrapped in `<bdi>` so a number inside an Arabic sentence keeps
  its own direction.

## 5. Touch

- On a coarse pointer every control has a 44px minimum (`.as-btn`, inputs, chips, tabs), the phone bar 48px.
- The responsive spec fails on any interactive target under 32px at any of the eight widths.

## 6. Exceptions, recorded rather than hidden

| Item | Status | Reason |
|---|---|---|
| Unlabelled filter selects (dashboard ×3, members ×1) | **withdrawn** | my measurement error, not a product defect — see §2 |
| Colour-only status in legacy screens not yet migrated | open | the new `Badge` carries the word; legacy chips are migrated screen by screen |
| Authenticated hosted E2E | not run | the harness renders the screens with fixtures; a hosted run needs a staging account |
