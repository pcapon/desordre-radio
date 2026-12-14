# Désordre Radio: design

Tokens live in `frontend/src/styles.css`, component styles in the
`*.module.css` next to each component, logo files in `frontend/public/brand/`.
If this file and the code disagree, the code is right: fix this file.

## Idea

The name means "disorder". Type and layout are calm; a few elements are
knocked out of register: the wordmark's letters split into colour layers,
covers are cut into offset strips with an RGB split. Hover puts them back in
line.

Rules that follow from it:
- One brand colour, signal orange `#f9461c`: the page background by day, the
  only accent at night.
- `--radius: 0`. Exceptions: inline `code` (4px), round status dots.
- Headlines are poster lettering: Anybody squeezed to 62% width, set big
  and tight. Everything else is plain sentence case; no uppercase labels.
- Controls have no fill and no border: text + icon, hover changes the
  colour.
- Rules are `1px dashed var(--line)`, and only where they separate
  something: between replay list rows. No rule under titles, in the
  footer, around `dl`s or between page sections.
- No glass, gradients on surfaces, emoji or decorative icons. The only
  shadow is the floating player's halo.
- Disorder shows up on entrance or hover, settles fast, and has a
  `prefers-reduced-motion` fallback.

## Logo

| Mark | Files (`public/brand/`) | Ratio | Use |
|---|---|---|---|
| Wordmark "désordre" | `desordre-*.svg` | ≈ 4.34 : 1 | Wide spaces |
| Letter "d" | `d-*.svg` | ≈ 0.76 : 1 | Small sizes, stickers, avatars |
| "d" icon | `d-icon-*.svg` | 1 : 1 | App and social avatars |
| "d" tile | `d-icon-tile-*.svg` | 1 : 1 | Favicon, platform icons |

Each SVG has `role="img"`, `aria-label="Désordre"` and a `<title>`.

On the site the logo is live text, not an SVG: `LogoMark` in `Wordmark.tsx`
("désordre" in Geist 500 with split letters + "radio" in Anybody). The home
hero uses the same letters at full width (`Wordmark`).

Construction: four copies of the letters offset horizontally, bottom to top
split-c, split-b, split-a, letter. The CSS version uses three `text-shadow`s
at 1×, 2×, 3× `--sx`.

| Variant | Background | split-c | split-b | split-a | Letter |
|---|---|---|---|---|---|
| `orange` | `#f9461c` | `#a51c00` | `#ffb39f` | `#ffffff` | `#c9310d` |
| `dark` | none | `#4a0c00` | `#a51c00` | `#f9461c` | `#f1eee9` |
| `light` | none | `#fdd3c7` | `#fb9a80` | `#f9461c` | `#1a0904` |
| `mono-black` / `mono-white` | none | | | | one colour, layers merged into one outline |
| `tile-orange` / `tile-dark` | `#f9461c` / `#0e0e0e` | as `orange` / `dark` | | | |
| `tile-mono-orange` | `#f9461c` | | | | `#000000` (favicon) |

- Pick the variant from the background: orange → `orange`, dark → `dark`,
  cream/white → `light`, photo or one ink → `mono-*`.
- Don't recolour layers or respace letters.
- Under ~24px tall, use the "d", not the wordmark.
- Lowercase "désordre" in the mark; "Désordre Radio" in running text.
- `favicon.svg` (black "d" on orange), `favicon.ico`, `apple-touch-icon.png`,
  `logo192/512.png`; `manifest.json` theme and background `#f9461c`.

## Colour

Semantic tokens (`:root`, night under `[data-theme="dark"]` and
`prefers-color-scheme`):

| Token | Day | Night | Use |
|---|---|---|---|
| `--bg` | `#f9461c` | `#0e0e0e` | Page |
| `--fg` | `#1a0904` | `#f1eee9` | Text, icons |
| `--fg-soft` | `#6b1806` | `#8f8a84` | Secondary text, labels, inactive nav |
| `--hi` | `#ffffff` | `#f9461c` | Hover, active, live |
| `--tone` / `--wm` | `#c9310d` | `#f1eee9` | Wordmark |
| `--line` | `--fg` at 22% | same | Hairlines, input underlines |
| `--frame*` | cream / ink / oxblood | `#181818` / cream / ash | Footer |
| `--dock*` | cream / ink / oxblood | orange / ink / oxblood | Player |
| `--dock-live` | `#ff3b2f` | `#ffffff` | Live dot in the player |
| `--split-a/b/c` | white / peach / deep red | orange / deep red / burnt | Split layers |
| `--live` | `#ff3b2f` | same | On air |

The player is always in the other colour of the page: cream by day, orange
at night.

- Components use tokens, never hex (hex only in `styles.css`, plus `#0e0e0e`
  as the image placeholder).
- `--hi` marks state (hover, active, live), not decoration.
- `--ink`, `--sea-ink`, `--lagoon`, `--paper`… are leftovers from the blog
  starter: don't use them.
- Theme: `auto` / `light` (Jour) / `dark` (Nuit), in `localStorage.theme`,
  applied as `data-theme` on `<html>`.

## Type

Google Fonts, loaded in `styles.css`.

| Family | Variable | Use |
|---|---|---|
| Anybody (variable) | `--font-display` + `--display-stretch` (62%) + `--display-weight` (560) | Titles, card and list titles, tune-in button, footer links; "radio" in the logo at normal width |
| Geist 500 | (direct) | Wordmark letters only |
| Schibsted Grotesk | `--font-sans` | Body, nav, buttons, dates and times |
| system monospace | `--font-mono` | Real code only |

| Style | Size | Weight | Tracking | Leading |
|---|---|---|---|---|
| `.section-title` | `clamp(3.75rem, 11vw, 10.5rem)` | 560, condensed | 0 | 0.82 |
| Detail page h1 | `clamp(3.5rem, 8–9vw, 8–9rem)` | 560, condensed | 0 | 0.88 |
| Card title | `clamp(2rem, 3vw, 2.75rem)` | 560, condensed | 0 | 0.88 |
| Replay row title | `clamp(2rem, 4.2vw, 4rem)` | 560, condensed | 0 | 0.9 |
| Prose h2 / h3 | 2.6rem / 1.75rem | 560, condensed | 0 | 0.95 |
| Prose body | 1.075rem | 400 | 0 | 1.7 |
| Nav, buttons, theme, language | 1–1.05rem | 500 | 0, sentence case | 1 |
| `.eyebrow` | 0.9rem | 400 | 0, sentence case | |
| Dates, times, durations | 0.875–0.95rem | 400 | 0, `tabular-nums` | |

- No negative letter-spacing, except the wordmark/logo (−0.075em, the hero
  size calc depends on it).
- Display type is very large, condensed, with tight leading; labels are
  small, sentence case, `--fg-soft`. The contrast between the two is the
  whole hierarchy.
- No label above a heading. Facts it would carry (category, show, error
  show) go after the title: in the meta line or the `dl`. Exception: the
  404 page's "Erreur 404" label.
- Dates, times and durations use the body font with `tabular-nums`; no
  monospace outside real code.
- Long text: `.prose-editorial` inside `.read-measure` (720px).

## Layout

- `styles.css` layers: element defaults in `@layer base`, shared classes
  (`.section-title`, `.eyebrow`, `.prose-editorial`…) in `@layer components`,
  so a Tailwind utility on the same element always wins. CSS modules are
  unlayered and win over all of them.

- `.page-wrap`: `min(1600px, 100% − 2rem)`, `− 3rem` from 768px.
- Header: sticky, solid `--bg`, `--header-height` 4rem.
- Player: floating card, `--player-card` 84px (68px ≤ 860px); the body
  reserves `--player-height` at the bottom.
- List pages open with `.page-head`: the title on the left, the intro on
  the right with its last line on the title's baseline (stacked under
  900px).
- `.section-head`: the title, its "all …" link on the right, aligned to the
  title's foot.
- Show and article grids: 1 / 2 (640px) / 3 (1024px) equal columns.
- Breakpoints: 640, 768, 860 (player compacts), 900 (page-head row), 1100 (burger below), 1101–1240 (clock hidden).
- Every image is square (1:1): cards, covers, the replay hover preview,
  images inside articles. The article cover is capped at 720px wide.
- Replay row: `9rem 1fr 5rem` (date / title / duration).

## Components

- **Header**: sentence-case links in `--fg-soft`; the active one gets a `●`
  in `--hi` hung to its left (the word doesn't move). Right side: clock,
  theme, language, socials. Burger under 1100px; the panel's links are set
  in condensed display type.
- **Home hero**: the wordmark across the page, the "Écouter le direct"
  button centred under it, set as a condensed headline.
- **Player**: play/pause, cover + title, spectrum (live) or seek bar
  (replay), "◉ Direct" as plain text (the dot turns red while live plays),
  volume fader on hover. Under 860px: no meter, seek or fader; a 2px
  progress line for replays.
- **Sliders**: 2px track, square 10px thumb.
- **Buttons** (`.demo-button`): text + icon, `--hi` on hover, 35% when
  disabled. Icon buttons have a 44px hit area.
- **Show / article card**: whole card is the link, square `SlicedImage`,
  condensed title that turns `--hi` on hover, then plain meta lines (host,
  slot / category, author, date) and a 3-line excerpt.
- **Replay list**: dashed rows, date and time, large condensed title
  centred in the row with the show name hung above it (so rows without a
  show look the same), turns `--hi` on hover; on desktop the cover (or,
  without one, its show's) follows the cursor. No rule above the first
  row.
- **Inputs**: underline only.
- **Footer**: `--frame` colours, the pages as a row of condensed display
  links, then one small line (©, tagline, credit).
- Icons: lucide-react only, `currentColor`. `●` (U+25CF) marks
  active / current / live.

## Images (`SlicedImage`)

All covers go through `SlicedImage`: N vertical strips (5, or 4 in lists)
offset by `[-11, 7, -4, 12, -8, 3, -13, 9]%`, rotated by `seed`, each with an
RGB-split overlay (`#chromatic-aberration`) and a 1px seam. Images are zoomed
×1.34 so offsets never show an edge.

- `mode="hover"`: whole picture on desktop, sliced while its `.slice-host`
  parent is hovered (with slight parallax). Starts sliced and realigns when
  scrolled into the middle of the viewport (all devices).
- `mode="intro"`: settles once on mount.

## Motion

- Easing: `cubic-bezier(0.16, 1, 0.3, 1)` for movement; `180ms ease` for
  colour and opacity.
- Durations: 180ms colour, 250ms small moves, 400–600ms titles and
  realignment, 700–900ms entrances.
- Entrances use `animation-fill-mode: backwards` so they never override
  `:hover` afterwards.
- Every animation has a `prefers-reduced-motion: reduce` branch (no
  movement, a fade at most).
- Loops only show state: the spectrum and the live dot run only while the
  live stream plays.

## Accessibility

- Focus: `outline: 2px solid var(--fg)`, offset 3px.
- Decorative letters are `aria-hidden`; `SlicedImage` is `role="img"`.
- By day `--fg-soft` (3.37:1) and `--hi` (3.55:1) on orange only pass for
  large text: use them for labels, large type and states, not small body
  text. Everything else passes AA.

## Deslop audit

`frontend` is checked with the [ai-deslop](https://github.com/elmir-mammadli/ai-deslop)
audit script (`python3 audit.py src messages`); it must report `fix: 0`.
Deliberate exceptions carry a `/* deslop-keep: reason */` comment: the Geist
logo face and its tracking, the round live dot, monospace for real code,
the floating player's shadow and glow, the blur entrances (wordmark, logo,
tune-in button).

## Copy

- French first, English under `/en/`. Short and plain, radio words:
  "Direct", "En écoute", "Hors fréquence" (404).
- Say what a thing is or does. No feature pitch, no "discover", "explore",
  "experience", no invented numbers.
- Don't describe the player in every intro: it's explained once, on
  À propos.
- Tagline (footer): "Webradio indépendante". The statement
  (`footer_statement`, "Électronique, expérimental…") is not shown
  anywhere at the moment.
- Never use the word "techno" in site copy.
