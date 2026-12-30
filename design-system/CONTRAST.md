# Contrast, measured — light theme

The owner's decision on 2026-12-30: **light is the default**, dark is a choice made with the button. So the light theme is
what most people read, and it is the one measured here.

Every pair below is computed from `tokens.css`, WCAG 2.1 relative luminance, on the light theme. Text needs **4.5:1** at
body size and 3:1 at large size (≥18.66px bold or ≥24px). A boundary that carries meaning — an input's edge, a focus
ring, a selected border — needs **3:1**; a decorative rule needs nothing.

## Text

| token | value | on paper `#e5ddd5` | on canvas `#f7f3ef` | on surface `#ffffff` |
|---|---|---|---|---|
| `--as-ink` | `#16282a` | 11.40 | 13.87 | 15.32 |
| `--as-ink-2` | `#4f5f5d` | 5.00 | 6.08 | 6.71 |
| `--as-ink-3` | `#556460` | 4.63 | 5.63 | 6.22 |
| `--as-primary` / `-ink` | `#0c5158` | 6.70 | 8.15 | 9.00 |
| `--as-gold-ink` | `#6d5309` | 5.41 | 6.58 | 7.26 |
| `--as-danger` | `#a83b3b` | 4.66 | 5.67 | 6.26 |
| `--as-success` | `#1f7a54` | **3.94 ✗** | 4.79 | 5.29 |
| `--as-success-ink` (new) | `#176040` | **5.62 ✓** | 6.83 | 7.54 |
| `--as-warning` | `#8a5a12` | **4.40 ✗** | 5.36 | 5.91 |
| `--as-warning-ink` (new) | `#744b0d` | **5.68 ✓** | 6.90 | 7.66 |

`--as-ink-3` passes on paper at 4.63 — with almost no margin. It is for hints, never for a sentence someone must read to
act.

## Boundaries

| token | value | on paper | on surface | verdict |
|---|---|---|---|---|
| `--as-line` | `#d6cec5` | 1.16 | 1.56 | decorative only |
| `--as-line-soft` | `#e8e1da` | 1.04 | 1.30 | decorative only |
| `--as-line-strong` | `#a89c8f` (was `#bfb5aa`) | 2.00 | 2.69 | decorative; darker than it was, still not a boundary |
| `--as-field-line` | `#847a6e` | 3.13 | 4.21 | **the boundary token** — the only one that passes 3:1 on paper |

## The rules

1. Words use a `-ink` token. `--as-success` and `--as-warning` are fills; `--as-success-ink` and `--as-warning-ink` are
   the text colours. A count, a chip label, an error sentence, an «تم» line: `-ink`.
2. Anything that tells you where a control is — an input's edge, a focus ring, the border of a selected card — uses
   `--as-field-line`. `--as-line*` never carries meaning.
3. On paper specifically, success and warning text is `-ink` or nothing. 3.94:1 is below what a parent reading on a phone
   in daylight can resolve.
4. Dark keeps the same two names (`--as-success-ink`, `--as-warning-ink`) so a component never branches on the theme.
