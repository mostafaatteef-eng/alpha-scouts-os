# Design references — index

Third-party design skills kept as **reference material only**. Nothing here is
imported by the app, and no file in this folder is executed at build time or
runtime. Read them when designing a screen, a token set or a component; do not
treat their tokens as ASOS tokens. ASOS tokens live in `design-system/tokens.css`
and `src/styles/`.

Installed: **38 skills** from 3 repositories. Rejected: **1 file** (security),
**2 repositories** partially/fully unused (quality). See the rejection log below.

## Layout

```
design/references/
  the-gabri/<skill>/              SKILL.md + demo.html (+ references/ where present)
  dylantarre/skills/<group>/<skill>/SKILL.md
  hidekatsu-izuno/<skill>/        SKILL.md + DESIGN.md
  third-party-licenses/           upstream LICENSE / README files
  INDEX.md  SOURCES.md  SECURITY-REVIEW.md
```

Folder structure under each vendor mirrors the upstream repository, so a future
re-sync can be done by path.

## Installed skills

### the-gabri — design languages (18)

Each entry is `SKILL.md` (principles, verified token tables with a ✅/🟡/⚠️
confidence legend, component HTML/CSS) plus `demo.html` (a full single-file
screen you can open in a browser).

| Skill | What it adds | Where it is useful in ASOS |
|---|---|---|
| `apple-liquid-glass` | Apple HIG materials, translucent layers, 8pt grid, spring motion, plus a `references/` tree (color, typography, layout, materials, accessibility, web CSS) | Navigation bars, overlays, contextual controls, motion spec. Its own docs warn against glass over data — matches the brief's ban on transparency behind tables |
| `apple-marketing` | Public-facing craft: hero composition, type scale, restrained marketing sections | Public landing, guardian-facing pages, onboarding copy blocks |
| `material-3` | M3 tonal color roles, type/shape/elevation scales, state layers, dynamic color rules | Component state model, elevation tokens, form controls |
| `fluent-2` | Microsoft Fluent 2: layered surfaces, Segoe-style type, light/dark/high-contrast themes as one token set | Enterprise portal theming, high-contrast support, focus treatment |
| `carbon` | IBM Carbon: 2x grid, dense data tables, form patterns, enterprise accessibility baseline | Admin tables, filters, bulk actions, form layout |
| `polaris` | Shopify Polaris: merchant-first admin pages, ResourceList, filters, banners, empty states | Directory/list pages, empty and error states, plain-language copy |
| `atlassian-ds` | Atlassian: dense productivity layout, nav patterns, inline edit, lozenges | Internal operations screens, task and approval surfaces |
| `geist` | Vercel Geist: hairlines, near-invisible shadows, tabular numerals, restrained type | Density and restraint baseline, numeric alignment |
| `linear` | Linear: compact layout, keyboard-first navigation, command palette, quiet dark UI | Keyboard shortcuts, command palette, compact tables |
| `stripe` | Stripe: dashboard information hierarchy, financial tables, blurple reserved for action, code-first storytelling | Finance dashboard, invoices/payments, status badges |
| `spectrum` | Adobe Spectrum: token tiers, semantic states, accessibility-first components | Semantic token layering, component state documentation |
| `primer` | GitHub Primer: functional color, dense developer UI, blankslate, labels | Dense list views, label/badge system |
| `ant-design` | Ant Design v5: seed/map/alias tokens, form and table conventions | Form validation patterns, table conventions |
| `shadcn-ui` | The exact token/component model this project already uses (CSS variables, `--border`, `--radius`) | Direct match for the existing component layer |
| `tailwind-ui` | Tailwind palette and utility-first composition rules | Direct match for the existing styling layer |
| `notion` | Notion: content hierarchy, blocks, quiet typography | Document-style pages, member profile content blocks |
| `swiss-international` | Swiss editorial typography: grid, hierarchy, typographic scale discipline | Arabic/Latin editorial hierarchy, headings and data labels |
| `minimalism` | Refined minimalism: whitespace, reduced elements, hierarchy over decoration | Baseline for the "refined minimalism" trend in the brief |

### dylantarre — tokens, accessibility, patterns (19)

MIT licensed. These are generation-and-review skills rather than product
aesthetics; they are the closest thing to a token pipeline reference.

| Skill | What it adds |
|---|---|
| `tokens/design-tokens-structure` | Primitive → semantic → component token tiers, JSON structure, theme overrides |
| `tokens/color-scale` | OKLCH color scale generation, contrast-safe ramps |
| `tokens/spacing-scale` | Spacing scale math and naming |
| `tokens/type-scale` | Modular type scale, line-height pairing |
| `tokens/responsive-typography` | `clamp()` fluid type, RTL-safe sizing notes |
| `tokens/radius-scale` | Radius scale, concentric radius rules |
| `tokens/shadow-scale` | Elevation/shadow scale, layered shadows |
| `tokens/motion-scale` | Duration/easing scale, reduced-motion requirements |
| `tokens/breakpoints` | Breakpoint strategy and container queries |
| `tokens/z-index-scale` | Layering scale, overlay stacking |
| `accessibility/aria-patterns` | ARIA roles and keyboard patterns per widget (tables, dialogs, combobox) |
| `accessibility/color-contrast` | WCAG 2.2 AA/AAA contrast math, non-text contrast, focus contrast |
| `accessibility/focus-states` | Visible focus, focus-visible, focus traps |
| `patterns/layout-primitives` | Stack/Cluster/Grid primitives, logical properties for RTL |
| `patterns/dark-mode` | Dark theme token strategy and contrast pitfalls |
| `patterns/icon-system` | Icon sizing, stroke, alignment with text |
| `patterns/animation-principles` | Purposeful motion, easing, reduced-motion |
| `patterns/compound-components` | Component API composition (React/shadcn style) |
| `frameworks/react` | React implementation conventions for the above |

### hidekatsu-izuno — Apple HIG reference (1)

| Skill | What it adds |
|---|---|
| `human-interface-guidelines` | `SKILL.md` + `DESIGN.md`: Apple HIG as a structured reference — platform conventions, touch targets, accessibility, and a localization/RTL note |

## Rejection log

### Rejected for security (1 file)

| File | Reason |
|---|---|
| `dylantarre/skills/tools/figma/SKILL.md` | The skill's code sample reads `process.env.FIGMA_ACCESS_TOKEN` and calls the Figma API. That is an instruction for an agent to read a secret from the environment and use it against an external service. Rejected outright, not copied. The project has no Figma step, so nothing is lost. |

### Not selected — quality, not security (2 repositories)

| Repository | Reason |
|---|---|
| `ihlamury/design-skills` (87 skills) | Auto-extracted constraint dumps. No principles, no component code, and the extracted values are visibly wrong: e.g. `rippling` sets `text-primary` to `#8D8884` on a `#000000` background and `surface-raised` to `#FD9717`; `stripe` sets body text to `#9DA1A9` on `#F2F6F9`. Shipping these as reference would teach the wrong numbers. The same product languages are covered properly by `the-gabri`. Nothing installed. |
| `hidekatsu-izuno/design-system-skills` (13 skills, 12 unused) | Useful as an HIG summary (kept), but for Carbon, Fluent, Material, Atlassian, Spectrum, Ant and Primer it only restates what the `the-gabri` skills already cover with verified tokens and working demos. Duplicates were left out to keep one source per design language. |

### Not selected — out of scope (files present upstream, not copied)

- `the-gabri`: art movements and brand pastiche (`art-deco`, `vaporwave`, `y2k`,
  `cyberpunk`, `netflix`, `spotify`, `twitch`, `solana`, `duolingo`, …). No
  enterprise or ASOS use.
- `the-gabri/lightning`: Salesforce SLDS — enterprise, but not in the brief's
  reference list and not a language ASOS should inherit.
- `dylantarre/tools/*` (`figma`, `storybook`, `style-dictionary`, `framer`) and
  `frameworks/{angular,svelte,vue}`: toolchains this project does not use
  (Vite + React + Tailwind + shadcn/ui).
- `dylantarre/documentation/*`: component/token doc templates; revisit if the
  `/design` page needs a docs format.

## Gaps found while doing this

Two things the brief asks for that **none of the four repositories provide**:

1. **SAP Fiori** — no skill in any repository covers Fiori. Its workflow
   patterns (tile-based launchpad, object-page header, approval flows) must be
   written in-project from the official Fiori design guidelines.
2. **Arabic RTL and Arabic typography** — there is no RTL or Arabic skill in any
   of the four. `dylantarre` covers logical CSS properties and RTL sizing notes,
   and `hidekatsu-izuno` notes that Carbon and Fluent document bidirectional
   support, but there is no Arabic typesetting reference (Arabic font pairing,
   numeral style, kashida, line-height, mirrored icons). This has to be authored
   for ASOS; it is the weakest area of the imported set.

## Rules for using this folder

- Reference, not dependency. Never import from `design/references/`.
- Their palettes are not ASOS palettes. ASOS colors are the logo-derived set
  (teal `#0C5158`, gold `#FBC854`, paper `#E5DDD5`).
- A skill's `demo.html` is a visual study, not a page to copy into the app.
- When a skill conflicts with `AGENTS.md` / `REQUIREMENTS.md`, the project
  documents win.
