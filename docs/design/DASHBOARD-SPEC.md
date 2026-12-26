# Executive dashboard — the numbers, and why

The design skills the owner fetched are **not in the repository yet** (`design/references/` does not
exist as of this commit), so the numbers below come from the public documentation of the systems
those skills describe. Sources are cited per row; nothing here is from memory.

## Type scale — five sizes, three weights

| Role | Size / line-height | Weight | Source and why |
|---|---|---|---|
| Micro label (axis only, inside the chart SVG) | 12 / 16 | 500 | Carbon `label-01` is 12/16/400 with +0.32 tracking. It survives here because the SVG scales: 12 px inside a 760-wide viewBox renders at about 14 px on a 1440 screen |
| Body (rows, descriptions) | 14 / 20 | 400 | Carbon productive `body-01` is 14/20/400 — the productive set's base size is 14 px, which is the density an admin screen wants |
| Section title | 20 / 28 | 600 | Carbon heading step; one step above body keeps hierarchy without a jump |
| Value (KPI figure) | 28 / 32 | 600 | large enough to read as a figure, small enough that four fit a row at 1024 px |
| Hero (page title) | 40 / 48 | 600 | the only display size on the screen |

**Nothing in the reading flow is 12 px.** The first version used 12 px for the meta line under a KPI value; on an ordinary laptop that is the text people skip. 12 px now exists only inside the chart SVG, where it scales with the box.

Three weights only: 400, 500, 600. **No 700**: on an Arabic-first screen a bold 700 flattens the
letterforms, and hierarchy is carried by size and space instead.

## Spacing — one scale, 4 px base

`4 · 8 · 12 · 16 · 24 · 32 · 48` — the intersection of Primer's functional spacing (`xxs` 2, `xs` 4,
`sm` 8, `md` 12, then 16/24/32/40/48) and Carbon's 2/4/8/12/16/24/32/48. I drop 2 px (too fine to
hold in RTL) and use 4 as the smallest unit. Card padding 16, section gap 24, page gutter 32,
between major blocks 48.

## Elevation — three levels, and nothing flat by accident

Material 3 assigns elevation levels 0–5 (0/1/3/6/8/12 dp) and raises a component one level on
hover. Five levels is more than this screen needs; three is enough to place every element.

| Level | Shadow | Used by | Border |
|---|---|---|---|
| 0 — page | none | the canvas | none |
| 1 — resting card | `0 1px 2px rgba(16,40,42,.06)` | KPI tiles, chart panel, tables, task list | 1 px `#E3DAD1` |
| 2 — raised | `0 4px 12px rgba(16,40,42,.10)` | the active segment control, a hovered row | 1 px `#CFC5BA` |
| 3 — floating | `0 12px 32px rgba(16,40,42,.16)` | menus, popovers (none on this screen yet) | none |

The rule: a card is never a white rectangle on beige with no edge. Every surface has a level, and the
level says what it is.

## Borders, radii, rows

- Hairline `1px #E3DAD1` for card edges and table dividers; `1px #CFC5BA` for anything interactive
  (a 3:1 boundary against the card, WCAG 1.4.11).
- Radius: 10 px cards, 6 px controls, 999 px chips.
- Row height: **44 px** for touch-reachable rows, **36 px** for dense numeric rows. Row padding
  inline 16, block 12.
- Table header: 12/16/500, colour `--as-ink-3`, no background fill; the header is separated by the
  same hairline as the rows, not by a tinted band.

## Colour discipline

- **Canvas is not paper.** The page ground is `#F7F3EF` (a warm near-white), cards are `#FFFFFF`, and
  the measured paper `#E5DDD5` appears only as a thin accent band. A screen that reads as "beige"
  means the brand colour is doing the background's job.
- **Teal is the action and the data.** Primary buttons, the selected segment, the main chart series.
- **Gold is one accent.** A single highlighted data point and one badge. Nothing else.
- **Colour never speaks alone:** every status carries a word next to it, and every series carries a
  legend.

## What the screen must prove

1. Fewer than six type sizes, no more than three weights, and the gap between a title and a value is
   visible without reading the words.
2. Every element has an elevation level.
3. At least one real visualisation — an attendance chart with an axis, gridlines, week labels and a
   highlighted current value, not a thin progress bar.
4. Empty space that is composed, not leftover.
5. No colour carrying meaning without a word or a shape beside it.

## The brand layer (added after the owner's kit was shared)

The kit is printed matter: cream paper with a faint tooth, hand-drawn gold line work, and one shape
that carries the whole identity - the arch. The first version of this screen was a generic
administration template because it borrowed none of that. This layer is not decoration; each piece
does a job.

| Element | Where it works | Where it is deliberately absent |
|---|---|---|
| Cream paper ground with a faint noise tooth | The page, the sidebar, the space between cards | Inside cards: a card is a clean white surface, and the tables, figures and money on it are perfectly clean - hairlines only |
| The arch (rounded top, straight sides, flat base) | The hero figure (428 in a gold arch), the team avatars in the table, and - next - the member card and empty states | Charts and tables: an arch behind a data point would compete with the data |
| Two-colour headline | The page title only: a gold line over a teal line | Every other heading, which stays one colour at one weight |
| Gold as a colour block | The hero arch, the second title line, the stage-distribution bars | Actions, links, selection: teal owns those |
| Hand-drawn line | One squiggle under the page head, at the edge of the composition | Dividers inside data surfaces, which use the 1px hairline |

Two values stay page-scoped until the direction is approved: `--paper` (#efe9dc light, #0b1516 dark)
and its noise. If it is approved they move into `tokens.json` like every other colour.

Where the arch did not work and was not forced: the four KPI tiles. Four arches in a row read as
four gravestones and stop meaning anything, so only the hero figure is framed. The teams table takes
a 26x30 arch because a row is an identity, and identity is what the arch is for.
