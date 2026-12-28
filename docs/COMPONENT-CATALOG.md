# Component catalog

Everything here exists in the tree today. A component that is listed but not built is in §4, named as missing.

Two layers:

* **`design-system/app.css`** — the class layer. Every screen uses it, including the screens that have not been
  migrated to React components yet.
* **`src/ui/*.tsx`** — typed React components that render those classes. A screen imports these instead of re-declaring
  a button.

---

## 1. React components (`src/ui`)

| Component | Props that matter | States | What it guarantees |
|---|---|---|---|
| `Button` | `variant` (primary/secondary/ghost/quiet/danger/gold), `size` (md/sm), `loading`, `block`, `icon` | default, hover, focus-visible, active, disabled, loading | `loading` disables the control and sets `aria-busy`: a second press while a write is in flight is impossible |
| `Card`, `CardHead`, `CardBody` | `title`, `actions` | — | one surface for a panel; the heading level is the caller's |
| `Badge` | `tone` (neutral/success/warning/danger/info/gold), `plain` | — | status is a word as well as a colour, so it survives greyscale |
| `Stat` | `label`, `value`, `meta`, `accent`, `icon` | — | the figure is wrapped in `<bdi>` so it keeps its direction inside an Arabic sentence |
| `PageHeader` | `title`, `subtitle`, `actions`, `breadcrumbs`, `id` | — | exactly one `h1` per screen, named by the caller |
| `Field` | `label`, `hint`, `error`, `success`, `requiredMark` | default, hover, focus, error, success, disabled | label/hint/error wired by id; the error is `role="alert"` and the input carries `aria-invalid` |
| `Select` | `label`, `options`, `anyLabel`, `hint` | as `Field` | a native select, so a phone gets its own picker |
| `Search` | `label`, plus input props | as `Field` | a labelled control with a magnifier, not a decorated div |
| `DataTable` | `caption`, `columns` (`primary`, `optional`), `rows`, `rowKey`, `cardsOnPhone`, `empty` | — | one set of rows rendered two ways: a table on a desktop, a card list below 640px, each cell keeping its column name via `data-label`; optional columns are dropped rather than pushed off-screen |
| `Tabs` | `items` (`key`, `label`, `to`, `count`), `current`, `label` | current, hover | tabs are routes with `aria-current`, not buttons pretending to be pages |
| `Drawer` | `open`, `title`, `onClose`, `footer` | open/closed | Escape closes, focus moves in, a closed drawer renders nothing |
| `ConfirmDialog` | `open`, `title`, `body`, `confirmLabel`, `onConfirm`, `onCancel`, `busy`, `danger` | busy | `role="alertdialog"`, the confirming button carries the verb |
| `ToastHost`, `useToast` | — / `(tone, title, body)` | info, success, warning, danger | one announcement region (`aria-live="polite"`), dismissible, never the only place a change is visible |
| `Breadcrumbs` | `items`, `label` | — | the last crumb is the current page and is not a link |
| `Pagination` | `page`, `pageCount`, `onChange`, `label` | — | states where the reader is; hidden when there is one page |
| `EmptyState`, `ErrorState`, `Skeleton` | `title`, `body`, `actions` / `rows`, `variant` | — | `role="status"` for empty, `role="alert"` for error, skeleton reserves the shape of what is coming |
| `Tooltip` | `text` | hover, focus-within | a visible name for an icon-only control, never its only name |

Tests: `tests/unit/ui-library.test.tsx` (9 tests) asserts behaviour, not snapshots — the double-press guard, the
label/error wiring, the tab-as-route, the empty/alert roles.

## 2. Class-layer components (in `app.css`, used by screens directly)

`.as-tabs`, `.as-pagination`, `.as-steps` (stepper), `.as-toast` / `.as-toaster`, `.as-tip`, `.as-uploader`,
`.as-chart` (frame + legend), `.as-table--cards` (the phone card list), `.as-skel` (row/card/line), `.as-state`,
`.as-skip`, `.as-dialog`, `.as-drawer`, `.as-scrim`, `.as-filterbar`, `.as-metric--link`, `.as-badge--*`,
`.as-btn--*`, `.as-field`, `.as-breadcrumbs`, `.as-cal`, `.as-kanban`.

## 3. Tokens behind them

`design-system/tokens.json` → `tokens.css`. Colour, type scale, space, radius, elevation, motion, z-index, and the dark
theme. `node scripts/build-tokens.mjs --check` fails the build if the two drift.

## 4. Named, not built

- `DatePicker` and `Stepper` as React components (the CSS exists; `DateField` in `src/app/components` is the date input
  the product actually uses).
- A chart component wrapper: screens use Recharts directly with `.as-chart` for the frame.
- `FileUploader` as a component: the `.as-uploader` class exists, the input wiring is per screen.
- A component gallery route: the development preview registry (`/dev/preview/<key>`) is where screens are reviewed;
  there is no single page that renders every component in every state yet.
