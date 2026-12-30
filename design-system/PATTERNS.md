# Patterns: the bottom sheet, the skeleton, the spring, the safe area

One spec for the four, so a screen does not invent its own. Every number here is a token in `tokens.css` and the CSS is
in `patterns.css`; a screen that needs one of these imports the class and nothing else.

## 0. What already exists, so the spec does not pretend otherwise

The sheet is not new. `app.css` has `.as-sheet` (bottom-anchored by a flex scrim, `max-block-size: 85vh`, 18px top
corners, `--as-shadow-3`, foot padded with `env(safe-area-inset-bottom)`) and `motion.css` gives it `as-sheet-rise` at
`--as-dur-sheet` with `--as-ease-enter`, off under reduced motion. The **safe-area foot padding is already there**, and
`viewport-fit=cover` was the one missing piece.

What this spec adds: the three step heights, the desktop ceiling, the handle, the dismiss thresholds, the spring on the
way in, and the skeleton — which did not exist at all.

## 1. Bottom sheet

| | value | token |
|---|---|---|
| max width | 640px, centred, from 640px up; full width below that | `--as-sheet-max-w` |
| corner radius | `--as-radius-lg` (18px), top corners only | `--as-sheet-radius` |
| peek height | 45vh | `--as-sheet-peek` |
| half height | 62vh | `--as-sheet-half` |
| full height | 85vh — the ceiling `app.css` already sets | `--as-sheet-full` |
| handle | 40×4px pill, 8px from the top | `--as-sheet-handle-*` |
| enter duration | 220ms | `--as-dur-sheet` |
| enter curve | spring, small overshoot — the one change to what ships today, which uses `--as-ease-enter` | `--as-ease-spring` |
| resize duration | 220ms | `--as-dur-sheet` |
| resize curve | decelerate | `--as-ease-out` |
| dismiss distance | 120px dragged down | `--as-sheet-dismiss-distance` |
| dismiss velocity | 0.6 px/ms | `--as-sheet-dismiss-velocity` |
| scrim | `rgba(14,26,27,0.44)` | `--as-sheet-scrim` |
| stacking | above the bars, below toasts | `--as-z-sheet` |

Rules:
- The body scrolls inside the sheet (`overscroll-behavior: contain`); the page behind does not scroll while it is open.
- Escape closes it, the scrim closes it, the handle drags it down; focus goes into the sheet on open and back to the opener on close.
- **The footer is pinned to the bottom of the sheet**, and the body is what scrolls. A sheet that carries actions adds `as-sheet--with-foot` (the sheet becomes a flex column, the body flexes, the foot sits at the end); a sheet without actions keeps `app.css`'s plain scrolling box. Without the modifier the buttons sit under the last line of content and the rest of the sheet is empty white — which is exactly what the first render of this spec showed, and why the modifier exists.
- The foot takes `--as-safe-bottom` as extra padding; the body never does.
- Reduced motion: the sheet appears in 1ms with no travel and no overshoot. It still appears — the pattern is not removed, only the movement.

## 2. Skeleton

| | value | token |
|---|---|---|
| base colour | surface-2 | `--as-skeleton-base` |
| sheen | surface-3 | `--as-skeleton-sheen` |
| sweep duration | 1400ms, infinite | `--as-skeleton-dur` |
| radius | 8px, or the real element's radius | `--as-skeleton-radius` |
| line / title / row / circle | 12px / 20px / 44px / 36px | classes |

Rules:
- A skeleton mirrors the shape of what is coming: same number of rows, same heights, same columns. A single grey block where a table will be is a lie about the layout.
- A skeleton is for the first load of a region. A refresh of something already on screen uses a quiet indicator, not a skeleton, or the screen flickers on every keystroke.
- The container carries `aria-busy="true"`; the skeleton itself is `aria-hidden`.
- Reduced motion: the block stays, the band stops. Never a pulsing block — a pulse is the tell of a generated interface.

## 3. Spring

The spring is one curve, and it is the only one allowed past 1.0: `--as-ease-spring` = `cubic-bezier(0.34, 1.32, 0.44, 1)`.
For anything driven by a real gesture (a released drag, a settling sheet) the same motion is
`stiffness 380 / damping 34 / mass 1`.

Rules:
- Entering uses the spring; leaving uses `--as-ease-out` with no overshoot. A thing that bounces on the way out looks broken.
- Nothing else springs: not a button, not a card, not a toast's text. One spring in the product is a signature; five is noise.
- Duration is always a token: 90ms instant, 120ms fast, 180ms default, 240ms slow, 220ms sheet.
- Reduced motion: every spring becomes 1ms linear. No exception, including sheets.

## 4. Safe area (iPhone)

- `index.html` sets `viewport-fit=cover`; without it `env(safe-area-inset-*)` is always 0 and the whole section is decoration.
- The tokens are `--as-safe-top`, `--as-safe-bottom`, `--as-safe-start`, `--as-safe-end`, each an `env()` with a `0px` fallback.
- Fixed bars and sheets take the bottom inset as padding. Page content takes the top inset once, in the shell — never per screen, or the gap doubles.
- Horizontal insets apply in landscape only; a full-width element pads with `max(16px, var(--as-safe-start))`.

## 5. One accent per screen (owner's decision, 2026-12-30)

Gold is the accent and petrol is the structure. On any one screen:

- **At most one marked word in a heading** — `.as-mark`, gold, bold. Not two, not a whole title.
- **No second accent.** A chip, a count, a rule and a heading do not all get gold; if everything is accented, nothing is.
- **Petrol carries structure**: titles, fills, the current state. Gold marks the one thing the screen wants read first.
- The badge and stage colours (yellow, green, crimson, red) stay *named facts* on a card, never fills — green and red
  already mean «fine» and «stopped» elsewhere in the product.

## 6. The five moves taken from khotwa.work (2026-12-30)

| # | Pattern | Class / token | Where it applies |
|---|---|---|---|
| 1 | inset ring instead of a border | `--as-ring`, `.as-ring` | every card, chip and field; the ring never shifts layout and never renders as a half-pixel hairline |
| 2 | one accent word in a heading | `.as-mark` | screen headers; exactly one word per heading |
| 3 | the numbers band | `.as-numbers`, `.as-numbers__item` | the dashboard's KPI row — applied in `dashboard.css` |
| 4 | numbered steps, the current one filled | `.as-steps`, `.as-step`, `.as-step.is-current` | the stage journey's cards — applied in `stage-journey.css` |
| 5 | the reading measure | `--as-measure`, `.as-measure` | every paragraph on a wide screen; 720px, the measure khotwa uses |

Applied in this patch: 3 (dashboard KPI row, CSS only, no markup change), 4 (stage journey cards, CSS only), 1 (the two
components this branch owns). The rest is the queue's sweep, with the tokens already in place.
