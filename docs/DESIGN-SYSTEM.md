# ALPHA Design System

> **Rule zero — the references are structure, never colour.** Every visual reference the owner supplies is read for
> rhythm, spacing, card composition, type scale, density and where the eye lands first. The palette is his five colours
> and their two measured darker partners (§2), and nothing from a reference's palette enters the product, however good
> it looks. If a reference's green, orange or pastel appears in the implementation, the work is wrong.

**Status:** Phase 01, in progress on `design/phase-01-alpha-design-system` (PR #28). This document describes what is
built and in the tree today. Anything not built is named in §9 rather than described as if it existed.

The system lives in code, not in a design file: `design-system/tokens.json` is the source of every colour, size,
space, radius, shadow and duration; `tokens.css` is generated from it; `app.css` holds the components; `src/ui/`
holds the React components a screen imports. No screen contains a literal colour.

---

## 1. Principles

1. **A leader runs a unit, they do not do data entry.** Every screen answers a question a leader has while the unit is
   running. A control that only exists so somebody can type something belongs in the leader's own flow.
2. **Nothing on screen is fake.** No dead button, no invented figure, no placeholder statistic. A number is computed
   from stored data or it is not shown; where data does not exist yet the screen says so.
3. **Arabic first.** RTL is the default direction, the type scale is tuned for Arabic, and a layout that only works in
   LTR is a defect.
4. **One source per number and per word.** A value shown twice reads the same source; a sentence written twice
   contradicts itself eventually.
5. **Measured, not judged.** Contrast, touch targets and bar geometry are measured by a script or a test, not eyeballed.

---

## 2. Colour

The palette is the owner's Phase 01 palette (2026-12-28), adopted as proposed. Two of the five cannot carry the role
their names suggest, so each keeps the role it passes and gains a measured partner for the role it fails. The full
reasoning and the reversal cost are in `DECISIONS.md` (ADR-DS-01).

| Token | Light | Dark | Measured | Used for |
|---|---|---|---|---|
| `--as-ink` | `#202B33` | `#E8EEEC` | 12.80 on Stone | body and headings |
| `--as-ink-2` | `#4A5A63` | `#A7B6B4` | 6.35 on Stone | secondary text |
| `--as-ink-3` | `#5A6B73` | `#8A9A98` | 4.92 on Stone | muted text, labels |
| `--as-petrol` | `#123D40` | `#0B1618` | 10.53 on Stone | dark surfaces, the verification band |
| `--as-primary` | `#247B75` | `#6FB3B0` | white on it 5.04 | button and control **fills** |
| `--as-primary-ink` | `#1D6A65` | `#8FC9C6` | 5.64 on Stone | teal **text** and links |
| `--as-gold` | `#C7A15C` | `#C7A15C` | 4.91 on Petrol | accent shape, one per screen |
| `--as-gold-ink` | `#6E5518` | `#E8C88A` | 6.26 on Stone | gold **text** |
| `--as-paper` | `#F4F1EA` | `#0C1416` | — | the ground |
| `--as-surface` | `#FFFFFF` | `#14211F` | — | cards, tables, fields |
| `--as-line` | `#DCD5C7` | `#263936` | — | hairline borders |
| `--as-field-line` | `#7A7266` | `#5D7476` | 4.21 on Stone | a field's own boundary (≥3:1, WCAG 1.4.11) |
| `--as-success` | `#16714C` | `#5FBF92` | 5.32 on Stone | success text and icon |
| `--as-warning` | `#7A4E0E` | `#E0AC5C` | 6.37 on Stone | warning |
| `--as-danger` | `#9B3232` | `#E08A8A` | 6.43 on Stone | errors, destructive |
| `--as-info` | `#1D6A65` | `#6FB3B0` | 5.64 on Stone | informational |

**Rules.** Gold is never text on a light ground and never a large surface. Teal text is `--as-primary-ink`, never
`--as-primary`. A state is always carried by a word as well as a colour, so a greyscale screen or a colour-blind reader
loses nothing.

---

## 3. Type

Self-hosted in `design-system/fonts.css` (OFL-1.1 files committed to the repository; no request leaves the product for
a font): **IBM Plex Sans Arabic** 400/500/600/700 for Arabic, **Inter** (variable 400–600) for English. Inter is only
fetched when the document is English, because the Arabic face is the default family.

| Token | Size | Line height | Use |
|---|---|---|---|
| `--as-text-display` | 2.5rem (40) | 1.3 | the public page's one headline |
| `--as-text-h1` | 1.75rem (28) | 1.3 | screen title, once per screen |
| `--as-text-h2` | 1.375rem (22) | 1.3 | section title |
| `--as-text-h3` | 1.125rem (18) | 1.3 | card title |
| `--as-text-body` | 0.9375rem (15) | 1.75 | body, Arabic leading |
| `--as-text-sm` | 0.875rem (14) | 1.75 | table cells, secondary |
| `--as-text-xs` | 0.75rem (12) | 1.75 | labels, captions |

**Arabic rules.** Letter-spacing is zero (tracking breaks the joins). Body leading is 1.75; headings 1.3. Figures get
their own leading (1.15) so a number never floats inside a body line box. Every figure that sits inside an Arabic
sentence is wrapped in `<bdi>` so the digits keep their own direction. Numerals are Western (`0123`) throughout, in
both languages — one policy, stated here, applied everywhere.

---

## 4. Space, shape, elevation, motion

- **Space** — 4px base: `--as-1` 4 … `--as-20` 80. Page gutters: 16 on a phone, 24 on a tablet, 32 on a desktop.
- **Radius** — `--as-radius-sm` 8, `--as-radius` 10, `--as-radius-md` 12, `--as-radius-lg` 18, `--as-radius-xl` 24,
  `--as-radius-pill`. A control is 10; a card is 12; a dialog is 18.
- **Elevation** — three shadows only, tinted with the petrol hue so a shadow on Stone reads as shade rather than grey.
- **Motion** — `--as-dur-fast` 120ms, `--as-dur` 180ms, `--as-dur-slow` 240ms, with `--as-ease-out` for entrances.
  Motion is used for state change (a card lifting, a toast arriving), never for decoration. `prefers-reduced-motion`
  turns every animation and transition off globally, in one rule.

---

## 5. Components

React components live in `src/ui/` and render the classes in `design-system/app.css`; a screen imports them rather than
re-declaring a button. Each has one job and its states are defined once, in CSS.

| Component | File | Notes |
|---|---|---|
| `Button` | `src/ui/Button.tsx` | variants primary / secondary / ghost / quiet / danger / gold; `loading` disables and sets `aria-busy` so a write cannot be sent twice |
| `Card`, `CardHead`, `CardBody` | `src/ui/Card.tsx` | the surface every panel uses |
| `Badge` | `src/ui/Badge.tsx` | status in words, tone is colour, never the only signal |
| `Stat` | `src/ui/Stat.tsx` | one figure, its label, and the sentence that says what it counts |
| `PageHeader` | `src/ui/PageHeader.tsx` | the screen's single `h1`, its subtitle and its actions |
| `Field` | `src/ui/Field.tsx` | label, hint and error wired by id; the error is announced |
| `Tabs` | `src/ui/Tabs.tsx` | routes with `aria-current`, not buttons pretending to be pages |
| `EmptyState`, `ErrorState`, `Skeleton` | `src/ui/States.tsx` | the three states every data screen needs |
| `Tooltip` | `src/ui/Tooltip.tsx` | a visible label for an icon-only control, on hover and on focus |

The class layer in `app.css` also provides, ready for the screens that need them: `.as-tabs`, `.as-pagination`,
`.as-steps`, `.as-toast`/`.as-toaster`, `.as-tip`, `.as-uploader`, `.as-chart`, `.as-table--cards` (a table that becomes
a card list below 640px), `.as-skel`, `.as-state`, `.as-skip`, `.as-dialog`, `.as-drawer`, `.as-scrim`.

### States

Every interactive component defines: default, hover, focus-visible (2px ring in `--as-focus`, 2px offset), active,
disabled, loading, error, success. Focus is never removed, only moved. On a coarse pointer (a finger) the minimum target
is 44×44.

---

## 6. Layout and the shell

- Four portals (administration, leader, member, parent) share one shell: a sidebar at ≥1024, a bottom bar below it with
  a «المزيد» sheet for the destinations that do not fit. The bar never scrolls sideways.
- Content is capped at `--as-content-max` (1280) and centred; the shell's own bar geometry is measured by
  `e2e/layout.spec.ts` at 320, 390 and 1440.
- A list that is a table on a desktop is a card list on a phone: `.as-table--cards` with `data-label` on every cell, so
  no value is orphaned from its meaning and nothing scrolls sideways.

---

## 7. Accessibility baseline (target: WCAG 2.2 AA)

- Every colour pair in §2 is measured and passes AA for its use; field boundaries pass 1.4.11's 3:1.
- One `h1` per screen, a labelled `<main>`, a skip link to it, and landmarks for the navigation.
- Every input has a real `<label>`; a hint and an error are attached with `aria-describedby`; an error is `role="alert"`.
- A control the person cannot use is absent from the DOM, not disabled and explained.
- `prefers-reduced-motion` is honoured globally; no animation is load-bearing.
- RTL and LTR are the same code path: logical properties only (`margin-inline`, `inset-inline`), no direction forks.

---

## 8. Where the values come from

```
design-system/tokens.json   ← the only place a value is written
        │  node scripts/build-tokens.mjs
        ▼
design-system/tokens.css    ← generated; --check fails the build if it has drifted
        │
        ├── design-system/app.css     components (classes)
        ├── design-system/brand.css   the paper ground and the arch
        └── src/ui/*.tsx              components (React)
```

Changing the palette is one edit to `tokens.json`, one script run, one commit. That is the whole point of the layer.

---

## 9. Not built yet (named so it is not assumed)

- The remaining component set from the brief: Select, Search, DatePicker, DataTable wrapper, Filters, Drawer, Toast
  host, Breadcrumbs, FileUploader, Stepper, Pagination, Charts, ConfirmationDialog as React components (their CSS
  exists; the React components do not yet).
- The screen sweep: dashboard, members registry, organisation, finance and inventory have not yet been moved onto these
  components, so their pages still carry their own styles.
- Visual regression baselines, the eight-width responsive matrix and the accessibility spec are not committed yet.
- `docs/UX-AUDIT.md`, `docs/COMPONENT-CATALOG.md`, `docs/ACCESSIBILITY-REPORT.md` and
  `docs/RESPONSIVE-TEST-REPORT.md` are the next documents; this one is the system they describe.

---

## 10. Motion

The register is the owner's motion reference: short, low-amplitude, staggered, quiet. No bounce, no spring, no
scale-up. Everything below is a token in `design-system/tokens.json`; `design-system/motion.css` consumes it, so a new
screen inherits the behaviour instead of reinventing a duration.

| Token | Value | Used for |
|---|---|---|
| `--as-dur-enter` | 180ms | a screen's content arriving |
| `--as-dur-sheet` | 220ms | a detail sheet or drawer rising |
| `--as-stagger` | 40ms | the delay between successive rows or cards |
| `--as-rise` | 6px | the distance content travels; a sheet travels twice it |
| `--as-ease-enter` | `cubic-bezier(0.22, 0.61, 0.36, 1)` | decelerating, no overshoot |

**Rules.**

- A screen's content rises once, on the **first** visit to that path in a session. `useEnterOnce()` answers that, and
  the shell sets `data-enter="1"` on the content region only while it is true. A second visit is still, because content
  that animates every time reads as a page that is still loading.
- Rows and cards stagger in sequence (40ms apart, capped at the fifth), never all at once.
- A sheet or drawer rises a little further than the page behind it, and nothing else moves.
- Nothing takes longer than about 220ms: on a school laptop anything slower feels broken.
- `prefers-reduced-motion: reduce` removes every one of them. The animation is never load-bearing: the content is
  present and complete with it switched off.
- A transition never runs between a screen and its own content: the animation is on arrival, not on every render.
