# Three directions, one recommendation

**Date:** 2026-12-26 · **What these are:** three working directions inside the application itself, not mockups. Same six screens, same synthetic dataset, same functional requirements. Open `/#/design/a|b|c/dashboard|members|member|finance|attendance|parent`.

**Screenshots:** `/downloads/asos-shots/design/<direction>-<screen>-<desktop|mobile>.png` — 36 captures from Chrome at 1440×900 and 390×844.

| | A — editorial | B — dense | C — informational |
|---|---|---|---|
| Reference | Apple | Linear | Stripe |
| Type scale | 34 px title, 40 px figures, 15 px body | 15 px title, 12 px rows, 11 px labels | 22 px title, 24 px figures, 13 px body |
| Chrome | almost none: spacing separates | hairline borders, panels, keyboard hint | bordered cards, table header bars |
| Accent | one gold shape per screen | teal on selection only | teal for links, colour for state only |
| Numbers | large, grouped | mono-width, inline meters | tabular, right-aligned in tables |

## Scoring

Weights as the owner set them. Scores are my judgement from the captures, out of 10, with the reason.

| Criterion | Weight | A | B | C |
|---|---|---|---|---|
| Usability | 25% | 8.5 | 7.0 | **9.0** |
| Identity fit | 20% | **8.0** | 6.0 | 8.0 |
| Visual quality | 15% | **9.0** | 7.0 | 8.0 |
| Accessibility | 15% | **9.0** | 6.0 | 8.0 |
| RTL experience | 10% | 8.5 | 7.0 | **9.0** |
| Responsiveness | 10% | 8.0 | **9.0** | 7.5 |
| Implementability | 5% | **9.0** | 9.0 | 8.0 |
| **Weighted** | 100% | **8.53** | 6.95 | **8.35** |

**A — 8.53.** The best reading experience: large figures, generous space, one gold accent. It is also the most accessible (biggest type, widest targets). What costs it: an administrative table of 1,028 members becomes a very long scroll, and at 1440 px the space is under-used for operational work.

**B — 6.95.** The most efficient for a power user: 12 px rows, inline meters, a keyboard hint. What costs it: 11–12 px Arabic is hard for the leaders who will actually use this, the identity barely appears (no gold, no paper ground), and accessibility suffers. It also leaves the page half empty at 1440 px.

**C — 8.35.** Clear labels, totals that read as totals, tables that behave like tables, colour only for state. Its weakness is visible in `c-members-mobile.png`: a six-column table at 390 px wraps `AS-1028` and the stage name across two lines. That is the one fix it needs — a card list below 640 px, already D-14 in the audit.

## Recommendation: C, with A's type scale for the family-facing portals

**Why C:** the product's core work is tables, approvals and money, and C is the direction that makes those read correctly. It keeps the confirmed identity (paper ground, teal, gold as a rare accent) while giving every figure a label and a column — what an executive and a finance officer need. It scores highest on usability and RTL, and second on accessibility.

**What to take from A:** the member and parent portals must be visibly simpler than administration. C's density is right for admin; A's 34 px title, 40 px figure and generous spacing are right for a parent checking their child. So C is the system, A is the family-facing composition inside it.

**What to drop from B:** the 11–12 px Arabic scale. The density idea survives as compact table rows at 13 px, not at the cost of legibility.

**What must be fixed before building the library:**
1. C's mobile table becomes a card list below 640 px (D-14).
2. Dark mode captured for all six screens in the chosen direction (D-13) — not yet done for any direction.
3. Arabic type tuning (D-17): line-height 1.7 for body, 1.3 for figures, and a tested fallback stack.

## What was not done, and why

- No Figma, by agreement with the owner: the system lives in code (`tokens.json` → `tokens.css` → React components).
- The component library is not built yet: that waits for the direction choice, per the owner's instruction.
- The six screens use synthetic data from `src/design/data.ts`; they are not wired to the database.
