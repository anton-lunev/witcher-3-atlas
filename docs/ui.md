# UI specification

Revised 2026-12-08 (fidelity phase 3: the six pin symbols that are not vector shapes); section 2.3 points at `src/index.css` instead of copying it since 2026-12-09; the map camera (section 9.5), cluster splitting and hover (sections 7.2 and 12) and the grouping setting (section 6.5) were added on 2026-12-09. This document replaces the provisional specification of Plan 04 Task 1 and the first version of this file. It keeps that task's component inventory, key bindings and plan decisions, and replaces the look: every element is now the game's own shape or bitmap, or is built from values measured in the game's interface movies. The values were first built in a scratch prototype that ran with this repository's versions (Vite 8.4.1, React 19.3.1, Tailwind CSS 4.3.5, shadcn CLI 4.24.1 with the UI SDK base and the `nova` preset, OpenLayers 10.11.0). In that prototype, 30 Vitest Browser Mode tests and the type check passed, and an image-difference harness compared every element and state with the game's originals (section 11). Re-measure before relying on a number.

## 1. Principles and sources

- The atlas looks like the game's world-map menu and quest journal of build 5.0.
- The atlas draws the game's own interface symbols, frames and bitmaps. Like the map tiles, they are read from the user's installed game at build time by the extractor and written to the build output, which is never committed. The repository holds no game artwork: tests use synthetic fixtures in the model's form.
- Whether a public deployment may contain these shapes and bitmaps is the owner's open question to CD PROJEKT RED (`docs/distribution.md`). It is noted here once and does not change anything below.
- Shapes the game draws as vectors (frames, bands, key caps, selection frames, arrows, the track indicator, check boxes, the scroll bar) are drawn as SVG from the game's model. Elements that are bitmaps in the game (quest crests, the group header's accent bar, the row gradients, the tab icons and bands, the journal's panel edges, mouse icons, the pin glow, the map vignette) are drawn from the game's texture atlases. Nothing is redrawn by hand.
- Flat fills (panel fills, row bands, backdrops) are CSS colours with the game's values.
- One condensed sans family for all text, in Regular weight (section 3). The game's font is not redistributable, so text is compared by measured properties, not by glyph images.
- Dark only. There is no light theme.
- Where the game files and the screenshots disagree, the game files win, because they are exact for build 5.0 and the screenshots are of the 2019–2020 build. Where the game's ActionScript changes a value at run time, the run-time value wins over the value stored in the movie.

Every value carries one of these sources:

| Source | What it is |
|---|---|
| game files | The interface movies (`.redswf`) of the installed game, build 5.0.0.1145604, read on 2026-12-08: the element model (shapes, colours, text fields, scaling grids, timelines), the GFx texture atlases in `texture.cache`, and `fonts.xml`. The movie stage is 1920×1080, so its pixel values are 1080p values. |
| ActionScript | The movies' ActionScript 3, decompiled with JPEXS Free Flash Decompiler 26.6.0: the run-time rules (upper case, sizes computed from text, colours set by code, visible rows). Read, not executed. |
| screenshot | Eleven 3840×2160 PC screenshots of the 2019–2020 game, from the Interface In Game collection, and the 4K map capture `iig-map.jpg`. Halved for 1080p. JPEG compression shifts colours by a few steps. |
| atlas | A choice made here, with its reason. Used only for the atlas's own elements (section 12) and for accessibility. |
| Plan 0N | A settled decision of that plan, kept unchanged. |

Nothing was compared against the running 5.0 game. Section 13 lists what that leaves open.

## 2. Tokens

### 2.1 Naming

- Atlas tokens are CSS custom properties on `:root` named `--w3-*`. Colours are hex or `rgb()`.
- Tailwind utilities for them come from `@theme inline` as `--color-w3-*`: `bg-w3-panel`, `text-w3-muted`, `fill-w3-row-hover`.
- Text tokens are `--w3-text-*`; their utilities drop the `text-` part: `--w3-text-muted` is `text-w3-muted`. Quest title colours are `--w3-title-*`.
- shadcn's own variables (`--background`, `--primary`, …) point at atlas tokens, so the generated components take the palette without being edited.
- The game's frames and bitmaps are not tokens. They are custom properties the app sets on `:root` at start from the build output (`--w3-frame-*` and `--w3-frame-*-slice` for the nine-slice frames, `--w3-bitmap-*` for bitmaps used from CSS); section 4.

### 2.2 The complete list

Surfaces:

| Token | Value | Source | Used for |
|---|---|---|---|
| `--w3-screen` | `#000000` | the map vignette's outermost colour (owner, 2026-12-09); the game's frame.background fill is `#040404` under a fog bitmap, which left a visible seam where the vignette ends | Page background |
| `--w3-panel` | `rgb(14 13 12 / 0.898)` | game files (map frames 616, 595, 790, 650: #0e0d0c at 0xe5) | Panel fill of every map panel, tooltip, buttons |
| `--w3-panel-solid` | `#0e0d0c` | game files (same colour; group header band, up) | Closed group header, popover |
| `--w3-row` | `rgb(0 0 0 / 0.749)` | game files (legend row band and tracker objective rows, #000000 at 0xbf) | Legend band, tracker rows, cluster badge |
| `--w3-row-hover` | `#211f1d` | game files (group header band, over) | Group header under the pointer; shadcn `secondary`, `muted`, `accent` |
| `--w3-row-pressed` | `#000000` | game files (group header band, down, selected and open) | Pressed and open group header |
| `--w3-tooltip` | `rgb(14 13 12 / 0.898)` | game files (tooltip background 650) | Feature card body |
| `--w3-tooltip-title` | `rgb(69 54 45 / 0.659)` | game files (tooltip delimiterLine, #45362d at 0xa8) | The title band's outline |
| `--w3-input-fill` | `rgb(255 255 255 / 0.098)` | game text input (sections 4.2 and 6.4) | Search field fill |
| `--w3-keycap` | `#191919` | game files (key cap ring and face, worldmap 68 `mcKeyboardIcon/mcBackground`) | Key caps |
| `--w3-tracker-band` | `rgb(0 0 0 / 0.749)` | game files (tracker objective rows) | Tracker rows |
| `--w3-icon-bg` | `rgb(102 51 0 / 0.2)` | game files (quest row icon backing) | Under the quest row's status marker |

Lines:

| Token | Value | Source | Used for |
|---|---|---|---|
| `--w3-frame` | `#45362d` | game files (map panel frame lines and dividers) | shadcn `border`, the cluster badge's ring |
| `--w3-edge` | `#5a483b` | game files (check box ring, overlay 403) | shadcn `input`, check boxes |
| `--w3-selection` | `#ffffff` | game files (selection frames 611, 112, 406) | Selection frames (pulsing) |
| `--w3-arrow` | `#929292` | game files (legend row arrows) | Legend arrows |
| `--w3-arrow-tab` | `#9a8a72` | game files (tab label colour) | Not drawn separately; the change-menu arrows are bitmaps |
| `--w3-dialog-line` | `#423831` | game files (dialog frame, overlay 400) | Dialog frame |
| `--w3-scroll-track` | `rgb(56 75 94 / 0.122)` | game files (#384b5e at 0x66 times the placement's alpha 0.3) | Journal scroll track |
| `--w3-scroll-thumb` | `#392f28` | game files (journal thumb ring) | Journal scroll thumb |
| `--w3-scroll-thumb-inner` | `#4c3e35` | game files (journal thumb body) | Journal scroll thumb |
| `--w3-scroll-thumb-map` | `#5e4f32` | game files (map thumb, up) | Map scroll thumb |
| `--w3-scroll-thumb-map-over` | `#927a4e` | game files (map thumb, over) | Map scroll thumb under the pointer |
| `--w3-scroll-arrow` | `#bfbfbf` | game files (scroll arrows) | Scroll arrows |

Text (stored in the movie unless ActionScript sets another value; then the code's value):

| Token | Value | Source | Used for |
|---|---|---|---|
| `--w3-text-title` | `#ffffff` | game files (titles, tooltip title, tracker quest) | Titles, selected rows, counters |
| `--w3-text` | `#dfdede` | ActionScript (`setColoredText`: legend label; tracker objective not tracked) | Default text, shadcn `foreground` |
| `--w3-text-input` | `#cba084` | game text input (sections 3.3 and 6.4) | Search field text, placeholder at alpha 0.4 |
| `--w3-text-bright` | `#ede0ce` | game files (group header label in the selected and open states) | Open group header, button hover |
| `--w3-text-header-open` | `#ede0ce` | same | Open group header label |
| `--w3-text-label` | `#f3e7d6` | game files (hub labels) | Labels on the world overview |
| `--w3-text-muted` | `#a08968` | game files (map name, group header up) | Region name, closed group header, the atlas's buttons |
| `--w3-text-body` | `#b8aa98` | game files (tooltip description) | Card body |
| `--w3-text-quiet` | `#a9a598` | game files (journal objective, description column) | Journal objectives and description |
| `--w3-text-second-line` | `#7f7f7f` | game files (quest row second line) | Quest row second line |
| `--w3-text-sub` | `#9d9b99` | atlas (a readable grey for the atlas's own secondary text) | Atlas-only secondary text |
| `--w3-text-disabled` | `#635f5e` | game files (disabled dropdown and legend text) | Disabled controls |
| `--w3-text-tracked` | `#b0834e` | game files (tooltip "tracked" tag) | Tracked tag |
| `--w3-text-hint` | `#c68e5b` | game files (button hint label) | Key hint labels |
| `--w3-text-key` | `#cabb9f` | game files (bracketed key label `tfKeyLabel`) | Key names written as text |
| `--w3-text-key-letter` | `#c0ae8c` | game files (key letter in sections 3.3 and 4.4) | Key caps |
| `--w3-text-active` | `#f0be38` | ActionScript (tracker objective when tracked, 0xf0be38) | Active objective |
| `--w3-text-location` | `#cccccc` | game files (detail header location) | Detail header location |
| `--w3-text-dialog-title` | `#888478` | game files (dialog title) | Dialog title |
| `--w3-text-dialog` | `#eddec1` | game files (dialog message) | Dialog message |
| `--w3-text-check` | `#d9c3c3` | game files (check box row label) | Check box rows |

Quest title colours, set by `QuestItemRenderer.updateText` in this order (the movie stores #a09d9a, which the code always replaces):

| Token | Value | When |
|---|---|---|
| `--w3-title-tracked` | `#ffffff` | The tracked quest |
| `--w3-title-done` | `#209226` | Succeeded (status 2) |
| `--w3-title-failed` | `#9c1509` | Failed (status 3) |
| `--w3-title-main` | `#b0a99f` | Base game (expansion index 0) |
| `--w3-title-hos` | `#3e9ddf` | Hearts of Stone (index 1) |
| `--w3-title-baw` | `#e18168` | Blood and Wine (index 2) |
| `--w3-title-up` | `#a09d9a` | The stored colour; never shown at run time, kept for the harness |

Item quality colours come from the tooltip's item-name field (docs/data-sources.md, Items).

| Quality | Token | Value |
|---|---|---|
| 1 Common, including quality 0 | `--w3-quality-common` | `#a2a2a2` |
| 2 Master | `--w3-quality-master` | `#2b7bff` |
| 3 Magic | `--w3-quality-magic` | `#e1d401` |
| 4 Relic | `--w3-quality-relic` | `#ca610c` |
| 5 Set | `--w3-quality-set` | `#01b701` |

Accents and states:

| Token | Value | Source | Used for |
|---|---|---|---|
| `--w3-accent` | `#ff9900` | game files (track indicator, quest pin ring, pin glow) | Focus outline; shadcn `primary`, `ring` |
| `--w3-quest` | `#ffcc00` | game files (quest available, pin radius) | Quest areas |
| `--w3-done` | `#209226` | ActionScript (succeeded title) | Done state |
| `--w3-check` | `#b0aaa4` | game files (check mark, overlay 403) | Check mark |
| `--w3-hos` | `#55aae3` | game files (Hearts of Stone pin colour) | Expansion sample |
| `--w3-baw` | `#fb712f` | game files (Blood and Wine pin colour) | Expansion sample |

The map's own marks (read by the canvas, section 7): `--w3-pin-outline` #373535, `--w3-pin-label` #ffffff, `--w3-pin-shadow` #000000, all game files; `--w3-world-shadow` #161210, the world view's label and icon shadow (section 6.16); `--w3-pin-label-size` 23 px and `--w3-pin-label-shadow` (section 4.5) give the `/design` label sample the canvas's size and shadow (section 11.4). The pins themselves are the extractor's files in the game's colours (section 7.3).

Geometry, in CSS pixels at 1080p (game files unless stated):

| Token | Value | Source |
|---|---|---|
| `--w3-line` | `1px` | the hairline of the atlas's own dividers; the game's frame lines are drawn by the frames themselves (0.9 and 1.15 px, at least one device pixel) |
| `--w3-focus-width` | `2px` | atlas (WCAG 2.2 focus appearance) |
| `--w3-focus-offset` | `2px` | atlas |

The tokens `--w3-gap`, `--w3-selection-gap`, `--w3-step` and `--w3-bar` of the first version are gone with the gradient frame: the frames are the game's shapes and carry their own geometry (section 4).

Type and motion:

| Token | Value | Source |
|---|---|---|
| `--font-w3` | `"Sofia Sans Condensed Variable", "Arial Narrow", sans-serif` | atlas (section 3) |
| `--w3-cap` | `0.707` | screenshot (cap height of the game face divided by its size) |
| `--w3-type-scale` | `1`; `0.8` below 48 rem | atlas: the atlas's own text on phones (section 3.4) |
| `--w3-tracking` | `0em` | game files (letter spacing 0 in most fields) |
| `--w3-pulse-map` | `1.25s` | game files (selection pulse 611: 30 frames at 24 fps) |
| `--w3-pulse-journal` | `1.16667s` | game files (journal selection 112: 35 frames at 30 fps) |
| `--w3-pulse-check` | `1.45833s` | game files (check box row 406: 35 frames at 24 fps) |

shadcn variables:

| Variable | Points at |
|---|---|
| `--background` | `--w3-screen` |
| `--foreground`, `--card-foreground`, `--popover-foreground` | `--w3-text` |
| `--card` | `--w3-panel` |
| `--popover` | `--w3-panel-solid` |
| `--primary` | `--w3-accent` |
| `--primary-foreground` | `--w3-panel-solid` |
| `--secondary`, `--muted`, `--accent` | `--w3-row-hover` |
| `--secondary-foreground`, `--accent-foreground` | `--w3-text-bright` |
| `--muted-foreground` | `--w3-text-muted` |
| `--destructive` | `#cc0000` (atlas; no atlas component uses it) |
| `--border` | `--w3-frame` |
| `--input` | `--w3-edge` |
| `--ring` | `--w3-accent` |
| `--radius` | `0rem` (game files: the panels are square; the key cap and check box carry their own rounded shapes) |
| `--chart-1` … `--chart-5` | accent, quest, hos, baw, done |
| `--sidebar-*` | panel-solid, text, accent, panel-solid, row-hover, text-bright, frame, accent |

### 2.3 The stylesheet

The stylesheet is `src/index.css`; read the values there. It replaces the file `shadcn init` writes, and this section no longer copies it, because a copy drifts from the code. Sections 4, 5 and 8 explain the parts. It holds:

- the imports (Tailwind CSS, `tw-animate-css`, shadcn's Tailwind layer and the Sofia Sans Condensed variable face) and a `dark` variant that always applies, since the atlas is dark only;
- `@theme inline`: shadcn's contract with the fonts pointed at the atlas family, the `--color-w3-*` colour utilities of section 2.1, and the atlas's spacing, size and type tokens;
- `@theme` with `--font-w3`, not inline, so script can read it (the map's canvas does);
- `:root`: the tokens of section 2.2, rounded as section 2.4 says, the shadcn variables, the type sizes `--w3-size-*` and the pulse periods, and below 48 rem the type scale's step (section 3.4);
- `@layer base`: page defaults and the per-language font stacks of section 3.2;
- the `w3-type-*` utilities of section 3 and `w3-pin-label` (sections 4.5 and 11.4);
- `@layer components`: the nine-slice game frames of section 4.1 on pseudo-elements, the row band and the selection frames of sections 4.2 and 4.6, with one eased pulse shared by the three periods;
- the vignette (section 9.2), the `w3-pulse` keyframes, the forced-colours and focus rules (section 10), the dialog backdrop (section 6.2), reduced motion (section 8) and `w3-focus-held` for the fidelity captures.

Packages this needs beyond Plan 04 Task 1's list: `@fontsource-variable/sofia-sans-condensed` 5.3.1 in place of `@fontsource-variable/geist`, and the five locale packages of section 3.2. All are SIL Open Font License 1.1 (each package's `license` field). Install them with `pnpm add --save-exact`.

### 2.4 CSS conventions

Styling uses Tailwind's scale and the `@theme` / `:root` tokens in `src/index.css` first. When a design value repeats, give it a named token in `src/index.css` instead of repeating literals. Arbitrary `px` values and `calc(…px)` expressions are reserved for rare corner cases; each one must appear in `ALLOWLIST` in `tests/style/simple-values.test.ts` with a short reason, and CSS rules outside `@theme` and `:root` token definitions follow the same check. Do not write fractional `px` values anywhere, and keep opacity to one or two decimals. Animations use a few keyframes with `ease-in-out` rather than per-frame tables, and honour `prefers-reduced-motion`.

The atlas rounds the game's values by these rules: an opacity to two decimals (the panel's 0.898, `0xe5`, is 0.9 and the row band's 0.749 is 0.75), a fractional px to a whole px or a step of Tailwind's scale, a duration to two decimals, and a per-frame pulse to one eased pulse with the game's period and low point. So the values in sections 2.2 and 4.6 are the game's, and `src/index.css` holds the rounded ones.

Before adding a token, check `src/index.css` for an existing one. Tokens added since the first version: `--w3-dialog-fill` (`--color-w3-dialog-fill`), `--w3-text-select` (`--color-w3-select`), `--w3-backdrop`, `--w3-glow-blur`, and `--w3-size-screen`, `--w3-size-title`, `--w3-size-header`, `--w3-size-body`, `--w3-size-row`, `--w3-size-select`, `--w3-size-counter`, `--w3-size-tab`.

## 3. Typography

### 3.1 The family

- The game uses PF Din Text Cond Pro, a commercial face, for English, Russian, Ukrainian, Polish, German, French, Italian, Spanish, Brazilian Portuguese, Czech, Hungarian and Turkish (game files, `fonts.xml`). The atlas cannot ship it.
- The atlas uses Sofia Sans Condensed through `--font-w3`. It covers Latin, Latin Extended, Cyrillic, Cyrillic Extended and Greek (the package's `metadata.json`), so it serves all twelve of those languages.
- Barlow Condensed has closer letterforms (flat terminals, DIN-like a, G, R, t) but covers only Latin, Latin Extended and Vietnamese (its `metadata.json`). Swapping is one token and one import. The choice is open (section 13).
- Weight: Regular (400) everywhere (game files: the regular face through `$NormalFont`).

### 3.2 Per-language stacks

| Language | Family | Package | Game's face (game files, `fonts.xml`) |
|---|---|---|---|
| Latin and Cyrillic languages | Sofia Sans Condensed Variable | `@fontsource-variable/sofia-sans-condensed` 5.3.1 | PF Din Text Cond Pro |
| `ar` | Noto Sans Arabic Variable | `@fontsource-variable/noto-sans-arabic` 5.3.1 | Arial |
| `ja` | Noto Serif JP Variable | `@fontsource-variable/noto-serif-jp` 5.3.2 | DF Mincho W5 (serif) |
| `ko` | Nanum Myeongjo | `@fontsource/nanum-myeongjo` 5.3.1 | Nanum Myeongjo |
| `zh-Hans`, `zh-CN` | Noto Sans SC Variable | `@fontsource-variable/noto-sans-sc` 5.3.2 | a UD Hei (sans) face |
| `zh-Hant`, `zh-TW` | Noto Sans TC Variable | `@fontsource-variable/noto-sans-tc` 5.3.2 | Noto Sans TC |

- The `:lang()` rules in the stylesheet switch `--font-w3`. Cap-height matching is off for these scripts (`font-size-adjust: none`), because 0.707 is a Latin measurement.
- The locale CSS loads only for that locale, through `src/fonts.ts`:

```ts
/**
 * The extra face for a locale whose script the condensed Latin family does not cover. Each loader is a
 * dynamic import, so Vite splits that CSS into its own file: a page in another locale never fetches
 * the CSS, and the font files load only when text in that script is drawn.
 */
const LOADERS: Readonly<Record<string, () => Promise<unknown>>> = {
  ar: () => import("@fontsource-variable/noto-sans-arabic"),
  ja: () => import("@fontsource-variable/noto-serif-jp"),
  ko: () => import("@fontsource/nanum-myeongjo/400.css"),
  "zh-Hans": () => import("@fontsource-variable/noto-sans-sc"),
  "zh-Hant": () => import("@fontsource-variable/noto-sans-tc"),
}

/** Load the face for a BCP 47 tag such as "ja" or "zh-Hant"; resolves at once for Latin and Cyrillic locales. */
export async function loadLocaleFont(lang: string): Promise<void> {
  const load = LOADERS[lang] ?? LOADERS[lang.split("-")[0] ?? ""]
  if (load !== undefined) await load()
}
```

### 3.3 Text set like the game's text fields

The game's text is in Flash text fields. The atlas places each text where the game's field is and sets it by the same rules, so position and size match even though the glyphs differ:

- A field has a 2 px gutter on every side. The first baseline sits at gutter + ascent × size / 20480 (ascent 18100 of 20480 units in the game face). Lines are (18100 + 4240) / 20480 × size + the field's leading apart.
- `font-size-adjust: cap-height 0.707` sizes the atlas face so that its capitals are as tall as the game face's at the same pixel size.
- Letter spacing is the field's value times the field's horizontal stage scale (the tab label: 1 px at scale 0.552 = 0.552 px).
- Upper case is CSS `text-transform: uppercase` on sentence-case catalogue text, applied exactly where the game's ActionScript upper-cases at run time: the tab labels (`MenuHubTabListItem`), the group header (`W3DropdownMenuListItem`), the region name (`MapMenu.setMapName`), the tooltip title (`TooltipMap`), the dialog title (`ConfirmationPopup`), the legend's category value (`HubMapPinPanel`). Nowhere else; in particular the tooltip's "tracked" tag is not upper-cased by code.
- Sizes computed from text, as the game's code computes them: a field's height is its textHeight + 7 (`CommonConstants.SAFE_TEXT_PADDING`); the tooltip is (title textHeight + 7) + (description textHeight + 7) + 35 tall; the region box is textWidth + 20 wide; the tracker's quest band is 70 + textWidth + 5 and an objective band 70 + textWidth (+ 45 for the highlighted one); a quest row's title sits at y 14 over a second line at y 45, at y 6 and 55 when the title takes two lines, and at y 18 alone (`IconItemRenderer`).

Sizes at 1920×1080 (game files; "upper" marks run-time upper case):

| Text | Size | Colour | Align | Notes |
|---|---|---|---|---|
| Tab label | 16.01 px (29 at scale 0.552) | `#9a8a72`; `#000000` on the selected tab and on a disabled tab | centre | upper; letter spacing 0.552 px; leading −2.76 |
| Region name | 24 px | `#a08968` | centre | upper |
| Legend label | 22 px | `#dfdede`; `#bf1f1f` when the category is hidden | left | |
| Legend counter | 20 px | `#dfdede` at run time (the movie stores #ffffff) | centre | |
| Selector value | 21 px | `#ebe3d9` | centre | upper |
| Tooltip title | 24.96 px | `#ffffff` | centre | upper, wraps |
| Tooltip description | 23 px | `#b8aa98` | centre | wraps, leading 1 |
| Tracked tag | 24 px | `#b0834e` | left | |
| Tracker quest | 24 px | `#ffffff` | right | |
| Tracker objective | 23 px | `#f0be38` highlighted, `#dfdede` at alpha 0.5 otherwise | right | |
| Quest row title | 24 px | section 2.2 | left | wraps, leading −2 |
| Quest row second line | 22 px | `#7f7f7f` | left | |
| Group header | 24 px | `#ede0ce` open or selected, `#a08968` otherwise | left | upper |
| Objective | 24 px | `#ffffff` highlighted, `#a9a598`; done `#6b6a69`, failed `#be190b` | left | wraps |
| Detail title | 25 px | `#ffffff` | left | wraps |
| Detail difficulty, location | 20 px | `#c9c9c9`, `#cccccc` | left | |
| Description | 24 px | `#a9a598` | left | wraps, leading 0 |
| Key hint label | 22 px | `#c68e5b` | left | glow, section 4.5 |
| Key letter | 21 px (28 at 0.75) | `#c0ae8c` | centre | |
| Hold prefix | 22 px | `#ffffff` | left | glow |
| Dialog title | 24 px | `#888478` | centre | upper, letter spacing 1 |
| Dialog message | 24 px | `#eddec1` | centre | wraps |
| Check box row | 23 px | `#d9c3c3` | left | wraps |
| Text input | 28 px | `#cba084`; placeholder at alpha 0.4 | left | |

### 3.4 Small screens

- The game's elements keep their 1080p sizes in CSS pixels on every screen: a phone shows them at the same CSS size, in its top row and panels (section 9.4). Below 48 rem the atlas's own text that uses the `w3-type-*` roles shrinks by `--w3-type-scale` 0.8.
- Control heights do not shrink: buttons, the search field and the legend rows stay at least 34 px tall.

### 3.5 Numerals

- Body text uses `font-variant-numeric: lining-nums`.

## 4. Frames, bands, bitmaps and selection

### 4.1 Two frame types

Both are the game's vector frames, read from the model and written by the extractor as SVG files, one per device pixel ratio (docs/data-sources.md, Art files), drawn as nine-slice images (corners at their own size, edges stretched) through CSS `border-image: url(<file>)` on a pseudo-element, or as an image where an element draws several frames. Line widths are the game's; a line thinner than one device pixel is drawn one device pixel wide, as Flash draws it: Chromium ignores media queries inside an SVG drawn as an image, so the width is written into each ratio's file. The SVG is itself nine-sliced to whole pixels (`frameDocument`): each of its nine cells is the frame's drawing cut at the frame's slice and scaled into a cell of whole pixels, so the border image is never an image of a fractional size, which Chromium resamples, moving and thinning its lines. Where the game places a frame's sprite scaled under a scaling grid (DefineScalingGrid, tag 78), the extractor draws it as Flash does, the corners at their own size and the edges stretched, with the grid's cells measured from the points of the whole sprite (Plan 04 Task 16).

| Type | Game elements | Anatomy (game files) | Atlas names |
|---|---|---|---|
| Map panel frame | worldmap 616, 595, 790, the tooltip background 650; the text input; the tracker's quest selector | `#45362d` outer line 0.9 px on the box edge, an inner line 0.9 px inset 2 px, the inner line turned into a 5 × 5 px square notch at each corner. Fill `#0e0d0c` at 0.898 | `frameMap` (class `w3-frame`), `frameInput`, `frameInputArea` |
| Double selection frame | map selection pulse 611, journal selection sprite 112, the objective row's selection glow, the tracker's objective selection 638, the group header's frame, the detail header, the close X | Two rings 1.15 px wide, 1.4 px apart, the inner ring notched at the corners like the panel frame. The selection is `#ffffff`; the group header's rings are `#1f1916` (up, over) and `#352a23` (down, selected, open; the down shape also holds the `#000000` band). The group header has no focus frame of its own: its down and selected states place sprite 112, unscaled (573 × 65.5), and `frameHeaderFocus` is that placement | `frameSelectMap`, `frameSelectJournal`, `frameSelectObjective`, `frameSelectTracker`, `frameHeader`, `frameHeaderDown`, `frameHeaderFocus`, `frameCheckRow` |

The dialog has its own frame (`frameDialog`: `#423831` under a `#0e0d0c` fill at 0.949, overlay 400) and the key cap its own rounded shape (`frameKey`, section 4.4).

### 4.2 Bands and fills

| Band | Value | Where |
|---|---|---|
| Panel fill | `#0e0d0c` at 0.898 | Every map panel, the tooltip, the region box, the atlas's buttons |
| Row band | `#000000` at 0.749 | Legend rows (from x 0.25 to 10 px past the label's text width, run time), tracker objective rows |
| Legend counter backing | `#000000` at 0.4 in the movie, alpha 0 at run time | Not drawn |
| Group header band | `#0e0d0c` up, `#211f1d` over, `#000000` down, selected or open | Journal group headers |
| Tooltip title band | `#45362d` at 0.659, an outline | The card's title |
| Backdrop | `#000000` at 0.898 over the whole screen, shown at once | Dialogs (overlay `OverlayPanel.background`) |
| Text input | `#ffffff` at 0.098 inside `frameInput` | The search field |

### 4.3 Bitmaps

Bitmaps are drawn at the game's size from the texture atlases the extractor reads (`panel-worldmap`, `panel-journal-quests`, `panel-common`, `panel-overlay`). Each symbol of the interface (`GameSymbol`) is an `<img>` of the extractor's file for the device pixel ratio (floor of `devicePixelRatio`, 1 to 3), at the file's own size: the whole CSS pixels round its view box. The file is an SVG, or a lossless WebP where the symbol is one bitmap clipped to its own quad: at the bitmap's own pixels where the ratio enlarges it and its quad fills the box, which the `<img>` then scales, and otherwise sampled on the ratio's device pixels (docs/data-sources.md, Art files; Plan 04 Task SVG fix rounds 1 and 3). A bitmap the SVG draws smaller than its pixels is sampled by the extractor on the ratio's device pixels, bilinearly without mipmaps, as Scaleform samples it, because Chromium draws an SVG `<image>` inside an `<img>` mipmapped (Plan 04 Task 16; QuestObjective's legend picture differed in 48.58 % of pixels before). Its edge and its clip are each covered by area, the two multiplied, as the canvas that drew these symbols until Plan 04 Task SVG did. An SVG symbol also gets `will-change: transform`: Chromium rasterizes an SVG image in tiles, and at a tile seam it moved pixels of mapLegendArrowDown at ratio 1 (2.63 % of pixels differing, 0 % with it; measured on the build). Names only:

- Quest crests, nine areas plus "any" (journal `mc_crests_8`, ten frame labels), 58–61 × 60–63 px by area (any, Kaer Morhen, White Orchard, Isle of Mists, Spiral 61 × 63; No Man's Land, Skellige 59 × 62; Vizima 58 × 61; Velen, Toussaint 58 × 60).
- Group header accent bar, per quest type (main, secondary, contract, treasure hunt): 8 × 77, drawn 8 × 57.67 in the group header (height 0.749) and 8 × 77 in the quest row. Its columns: a 1 px highlight at 58 % alpha (main `#ff9200`), a 1 px almost transparent column, then 6 px of colour (main `#de7900` then `#ad5d00` / `#a55900`; secondary `#524d00` / `#423d00`; contract `#007c00` / `#006500`; treasure `#602900` / `#4a2000`).
- Quest row gradient (187 × 80 at the row's left, not the row's width) and tracked background (335 × 80); objective row hover background (187 × 80 drawn 187 × 36.05); the quest row's status markers (succeeded, failed 18 × 22; the "new" frame holds another character); the objective check frame (29 × 29).
- Detail header band per quest type (559 × 109), inside a double frame of 1.15 / 1.4 / 1.15 px in main `#ff9f30`, secondary `#a68206`, contract `#069702`, treasure `#823700`; 563.05 × 109.96 as placed, drawn at alpha 0.59 (the placement's colour transform).
- Journal panel edges (8 × 310, the right one mirrored) and the top line (8 × 3 stretched to 568 px from x 88.9); with the screen's background picture they are one shape of the movie's root, so the extractor cannot take them apart; the journal's root background.
- Tab icons (46.92 px), the selected tab's bands, the change-menu arrows; the group header's open and closed arrows.
- The game legend's scroll arrows, carousel arrows and disabled-category overlay appear in the design symbol gallery.
- Mouse icons (40 × 40) for hints with a mouse button.
- The pin glow (map.pinGlow) and the map vignette (worldmap 786, 2930.5 × 1053.5 from x −524).

### 4.4 Key cap

worldmap 68 at scale 0.75: a rounded rectangle 37.58 × 31.52 px, ring and face `#191919`, the face the stretched centre slice. The key letter is 21 px `#c0ae8c`. Longer key names widen the cap. The letter's baseline is 22.88 px below the cap's top (the field at y 6.26 against the cap's 3.44, then the 2 px gutter and 18100 / 20480 × 28, × 0.75). In the game's key hint (InputFeedbackButton, worldmap 214) the label's field starts 5 px after the cap's width (`TEXT_PADDING_KEYBOARD`), so its text starts 6.82 px right of the cap, and its baseline is 23.8 px below the cap's top. The region hint bar and `/design` use `KeyHint`, with a 7 px gap between the cap and label. Both use the game's extracted `frameKey` SVG, which the fidelity check measures as `frames/frameKey/rest` (section 11.6). The shortcut list (section 6.11) sets the same caps and full descriptions in a grid. The `#292623` box (`mcClickRect`, character 63) belongs to the bracketed text variant of `InputFeedbackButton`.

### 4.5 Glow and shadow

- Hint labels and hold prefixes: the game's glow `#000000` at 0x99, blur 3 × 3, strength 1.6, 3 passes. A quality-n box blur of width b has a variance of n(b² − 1)/12, so σ = 1.41 px; drawn as two stacked text shadows of radius 2σ = 2.83 px at 0.6 alpha (`w3-glow`).
- Pin labels: drop shadow `#000000`, blur 2 × 2 in 3 passes, distance 1 at 45°, strength 2.0078 (`tfLabel` of worldmap 567). Three passes of a box blur 2 px wide have σ = √(3 × (2² − 1) / 12) = 0.866 px, a canvas shadow blur of 1.73 px; the canvas draws the text twice for the strength (section 7). A CSS `text-shadow` takes the same blur (both define σ as half of it), so `--w3-pin-label-shadow` is √0.5 px each way and 2 × √0.75 px of blur, used twice.
- QuestAvailableBaW: glow `#fe864b`, blur 7 × 7, strength 2.48 (634/256 = 2.4765625 exactly, the movie's 8.8 fixed point), quality 2 → σ = 2.83 stage px, in stage pixels. The extractor writes it into the pin's SVG as `feGaussianBlur` with that σ in the file's units, then `feComponentTransfer` with an alpha slope of strength × alpha, and the colour under the source (Plan 04 Task SVG; the canvas drew two full passes and one at 0.48 before).
- QuestReturn: drop shadow `#333333`, blur 2 × 2, strength 20, distance 0, angle 45°, 1 pass, on the group that holds the "?" (section 7.5). In stage pixels like every filter: at the map scale the shadow still reaches 1 stage pixel, not 1.98. Its σ = √((2² − 1)/12) = 0.5 stage px. The extractor writes it as an SVG drop shadow of that σ (Plan 04 Task SVG). The canvas drew it with a box blur of its own on the alpha channel, because Chromium's canvas `filter: blur()` leaves an image unchanged for σ up to 0.6 (measured); `feGaussianBlur` has no such floor, and the pin stays open in section 11.6 as before.
- World view hub icons: drop shadow blur 43 × 43 in one pass (section 6.16). One pass is one box blur 43 px wide, σ 12.4, not a Gaussian: the extractor bakes it into the SVG as a raster of the icon's alpha, box-blurred in x then y with fractional edges, times strength, in the filter's colour, offset by the distance at the angle (`bakedFilter` in `tools/extract/svg.ts`). It does so only for a filter of one pass over bitmaps alone; every other filter stays an `feGaussianBlur`. The limit is the extractor's, not Flash's: the bake rasterises the filtered content's alpha, which it can do for bitmaps, and does not rasterise vector shapes or text. So QuestReturn's one-pass shadow over its vector "?" stays a Gaussian of the box's σ, and stays open for its own reasons (section 13). A Gaussian of the same σ is outside the fidelity threshold at ratio 1 (section 11.6).

### 4.6 Selection

- A selected row shows the game's white double frame, pulsing. The game holds each frame's alpha for one frame; the table gives its values. The atlas draws one eased pulse with the same period and low point, rounded as section 2.4 says (1.25 s, 1.17 s and 1.46 s; low points 0.4 and 0.41):

| Pulse | Frames at fps | Period | Alpha |
|---|---|---|---|
| Map (611): legend row, tracker, the atlas's search field | 30 at 24 | 1.25 s | 1 → 0.398 (frame 15) → 1, linear |
| Journal (112): quest row, objective row | 35 at 30 | 1.16667 s | 1 → 0.398 (frame 17) → 1, linear |
| Check box row (406) | 35 at 24 | 1.45833 s | 1 → 0.41 → 1 |

- The group header's focus frame is the journal selection sprite 112 and pulses with it.
- Keyboard focus shows the selection frame of the focused row, and every focusable element also gets the 2 px accent outline (section 10).
- Selection uses only `aria-selected="true"`, `aria-current="true"`, `aria-pressed="true"`, `data-selected`, or a checked child input. Never a class, so the state is the accessible state.

## 5. States

### 5.1 State table

The states are the game's timeline states of each element; "run time" marks a state the game's code sets.

| Element | Rest | Pointer over | Pressed | Selected or open | Disabled | Other |
|---|---|---|---|---|---|---|
| Tab | label `#9a8a72`, icon | as rest | as rest | selected bands bitmap, label `#000000` | disabled icon, label `#000000` | new mark |
| Legend row | band, icon, count badge, label | hover fill `#211f1d` | hover fill | white frame, map pulse and accent outline | — | hidden pin type: muted label and dimmed icon |
| Group header | band `#0e0d0c`, frame `#1f1916`, label `#a08968` | band `#211f1d` | band `#000000`, frame `#352a23`, label `#a08968` | band `#000000`, frame `#352a23`, label `#ede0ce`, arrow up | — | focused: the focus frame |
| Quest row | gradient, crest, title by colour rule | gradient drawn twice | selection frame | journal pulse | — | tracked: tracked background and the track indicator; succeeded, failed markers; new marker never shown on a quest row (run time: `QuestItemRenderer.UpdateIcons` does not call the base method) |
| Objective row | check frame, text `#a9a598` | hover background | — | white frame, journal pulse, text `#ffffff` | — | tracked ring, done and failed markers |
| Tracker objective | band, `#dfdede`, whole row at alpha 0.5 | — | — | highlighted: track indicator, `#f0be38`, alpha 1 | — | — |
| Check box | ring `#5a483b` | — | — | check `#b0aaa4`, with the atlas's tick `#040404` | — | row selection: check box pulse |
| Key cap | ring and face `#191919` | — | — | — | the game's DISABLED_ALPHA 0.4 | — |
| Dialog | frame, header bitmap, title, message, input area | — | — | — | — | backdrop 0.898 |

Checked check box (atlas rule, 2026-12-09). The game's checked frame (overlay 403, frames 5 to 8, all alike) is its ring with a light `#b0aaa4` square inside, and the app draws it within the fidelity thresholds (`symbols/checkOn/rest`, section 11.6). On the web a light square in a ring reads as an empty box, and with Indoor maps and Group nearby pins on by default every first visit showed two boxes that looked unchecked. The atlas draws a tick over the square: lucide's check, 10 px, stroke 4 of 24, in `--w3-screen`, centred on the square (2 px above the symbol's centre). The ring and the square stay the game's art; the tick is the atlas's own mark, like the cluster badge (section 12), and has no original.

### 5.2 Contrast

WCAG 2.2 ratios, computed for this revision. Translucent surfaces are composited over the darkest background they sit on (`--w3-screen` #000000) and over the lightest large area of the painted map, parchment #c9b48a. Text needs 4.5:1, or 3:1 at 24 px and above; control edges, focus indicators and meaningful symbols need 3:1.

| Foreground | Lowest pair | Ratio |
|---|---|---|
| `#ffffff` titles | row band over light map | 13.64 |
| `#dfdede` legend label | row band over light map | 10.16 |
| `#ede0ce` open header | on `#000000` | 16.15 |
| `#a08968` region name, closed header | panel over light map; hover `#211f1d` | 4.96; 4.91 |
| `#b8aa98` tooltip body | panel over light map | 7.31 |
| `#a9a598` objectives | panel over light map | 6.74 |
| `#7f7f7f` second line | panel over light map | 4.15 (22 px: fails 4.5:1) |
| `#b0834e` tracked tag | panel over light map | 4.90 |
| `#c68e5b` hint label | solid panel `#0e0d0c` over black or white | 6.86 |
| `#c0ae8c` key letter | key cap `#191919` | 8.10 |
| `#f0be38` active objective | row band over light map | 7.88 |
| `#dfdede` at alpha 0.5, other objectives | row band over light map | not computed per pixel; the row is drawn at 0.5 as the game does |
| `#9a8a72` tab label | `#040404` | 6.10 |
| `#b0a99f` main title | solid panel | 8.34 |
| `#3e9ddf` Hearts of Stone title | solid panel | 6.56 |
| `#e18168` Blood and Wine title | solid panel | 6.97 |
| `#209226` completed title | solid panel | 4.81 |
| `#9c1509` failed title | solid panel | 2.33 (fails) |
| `#6b6a69` done objective | solid panel | 3.60 (fails 4.5:1) |
| `#635f5e` disabled | solid panel | 3.08 (exempt) |
| `#ff9900` focus outline | panel over light map | 7.75 |
| `#45362d` frame line | panel over screen | 1.69 (decorative) |

### 5.3 Where the game's colours fail

The atlas draws the game's colours. These fail WCAG 2.2 where they appear:

| Game value | Where | Ratio | What the atlas does today |
|---|---|---|---|
| Failed quest title `#9c1509` | Journal list | 2.33 | Drawn as the game; the failed state is also the failed marker and hidden text for screen readers |
| Done objective `#6b6a69` | Journal objectives | 3.60 | Drawn as the game; the done marker and hidden text carry the state |
| Second line `#7f7f7f` | Quest rows | 4.15 over the light map, 4.85 on the solid panel | Drawn as the game; the journal's rows sit on dark panels, not over the map |
| Selection pulse low point 0.398 | Every selection | decorative | The focus indicator is the accent outline, not the pulse |
| Tracker rows not highlighted `#dfdede`, the whole row at alpha 0.5 | Tracker over the map | 2.94 over the light map | Since the 2026-12-09 critique (M4) the tracker sits on the solid panel and its rows are fully opaque: 15.3 |

Two more pairs fail when measured in the browser. `tests/contrast/contrast.browser.test.tsx` reads the colours that `getComputedStyle` reports, composites the background colour and opacity of each element the text sits inside, and a dialog's backdrop, onto the two bases of section 5.2 (`#000000` and parchment `#c9b48a`), and keeps the lower ratio. It cannot see bitmaps. The vignette over the map's edges is black, so for the pairs over the map the light-map figure is a worst case. The test holds each ratio below to within 0.05.

| Pair | The game's colour | Measured, dark / light map | Needs | Smallest change that passes |
|---|---|---|---|---|
| Check box ring, not checked | `#5a483b` on the dialog fill | 2.25 / 2.24 | 3:1 (control edge) | `#6c5c50`: 3.05 / 3.03. The generated box shows only while the game's check art loads; the art covers it afterwards |
| Focus outline of the Shortcuts opener | `#ff9900` (the game's track indicator and pin glow, the atlas's focus colour), 2 px outside the button, on the bare map | 9.58 / 1.06 | 3:1 (focus indicator) | `#8e5500`: 3.37 / 3.01. Or a dark ring next to the outline, which keeps `#ff9900`: 9.81 against `#000000`. The card's buttons pass (7.75), since their outline lies on the card's panel |

The live search field uses the panel fill below the game's field wash, with the placeholder at 0.7 opacity. The browser test checks both placeholder and input text against light and dark map backgrounds.

Not measurable from CSS: the dialog title `#888478` is painted over the game's header bitmap (section 6.10), not over the dialog fill. Against the fill alone it reads 5.22 / 5.19, but what lies under the glyphs is the bitmap, which computed styles cannot see and the test fixture does not have. It needs a measurement against the extracted header art before it can count as a pass.

Raising these colours would break the match with the game. Whether to keep the game's values or raise them for WCAG is the owner's decision (section 13).

## 6. Components

### 6.1 Inventory

Plan 04 Task 1's inventory stands, with the rows later plans add. The look of each part is the game element named:

| Part | Built from | Game element (or "atlas", section 12) | File |
|---|---|---|---|
| Fan-work attribution | notice and UI SDK `Button` rendering the About link | atlas (section 12) | `src/routes/Root.tsx` |
| Region name | UI SDK Menu trigger, after a visually hidden `h2` that holds the region's name alone (section 6.7) | the region box (worldmap 792, frame 790) | new component |
| Search field with result list | UI SDK `Autocomplete` fed MiniSearch's results | atlas, derived from the text input (overlay 34) | `src/ui/SearchBox.tsx` |
| Filter panel | buttons with `aria-pressed` and actions | the legend (worldmap 623 and rows 612) | `src/ui/MapFilters.tsx` |
| Indoor maps (section 6.17) | a check box row and a UI SDK `ToggleGroup` of levels, the level picker; the plans and the shade drawn on the canvas | the check box row (overlay 406), the map panel frame and the map selection frame | `src/interiors/IndoorMaps.tsx`, `src/interiors/overlay.ts` |
| Feature card | `section` | the map tooltip (worldmap 656 with frame 650, tracked tag 595 and track indicator 637), plus the atlas's buttons | `src/ui/FeatureCard.tsx` |
| Key hints | `kbd` and label | the button hint (InputFeedbackButton 214 with key 68) | new component |
| Tracker (Plan 05) | `section` | the quest tracker (worldmap 648: quest box 647, objective rows 644, pin icon 635) | new component |
| Quest panel and journal (Plan 05) | `section`, list boxes | the journal: group header 136, quest row 119, objective row 185, detail header 215, scroll bar 173; the map panel frame round it | `src/quests/QuestPanel.tsx` |
| Shortcut list | shadcn `Dialog` | the message dialog (overlay 400) with check box rows (406) and key hints | `src/shortcuts/ShortcutHelp.tsx` |
| Pins, clusters | OpenLayers canvas styles | pin sprite; clusters are atlas (section 12) | `src/map/features.ts` |
| Item lines and item popover | `img` per line; UI SDK `Popover` per line | the inventory tooltip's facts; the look is atlas (section 12, Item icons and Item popover) | `src/ui/ItemList.tsx` |
| Gwent cards | UI SDK `Collapsible` per card | the card's art and the deck builder's card words; the layout is atlas (section 12, Gwent cards) | `src/gwent/GwentCardView.tsx` |
| Quest links | `button` | atlas (section 12, Quest links) | `src/quests/QuestLink.tsx` |
| Item view (section 6.22) | `section` with UI SDK `Button`s; a highlight layer of pins on the canvas | atlas, in the legend's look | `src/items/ItemSourcesPanel.tsx`, `src/items/sources.ts`, `src/map/highlight.ts` |

### 6.2 Skinning the generated components

`src/components/ui/` is never edited. What tokens cannot reach is overridden by class lists passed as `className` or by the unlayered rules of the stylesheet:

| Generated class (component) | Why it must be overridden | Override |
|---|---|---|
| `bg-black/10 supports-backdrop-filter:backdrop-blur-xs` (dialog backdrop) | The game's backdrop is `#000000` at 0.898 with no blur | The unlayered `[data-slot="dialog-backdrop"]` rule: 0.9 black (the game's 0.898, rounded as section 2.4 says), no blur |
| `rounded-xl bg-popover p-4 gap-4 ring-1 ring-foreground/10 sm:max-w-sm` (DialogContent) | The dialog is the game's message dialog | `w-auto max-w-none gap-0 rounded-none bg-transparent p-0 ring-0 sm:max-w-none`, the game dialog inside |
| The zoom and fade of DialogContent (`data-open:animate-in`, `zoom-in-95`) | The game shows popups at once | Removed |
| `outline-none focus-visible:ring-3 focus-visible:ring-ring/50` (all) | About 2.7:1, and box-shadow disappears in forced colours | The unlayered `:focus-visible` rule |
| `text-sm`, `font-medium`, `rounded-*` | One size per game field, one weight, square panels | Text is placed by the game's fields (section 3.3); `--radius: 0rem` |
| The built-in close button (DialogContent) | Its label is the literal word `Close` | `showCloseButton={false}` always (Plan 04) |

### 6.3 Navigation, attribution and key hints

On 2026-12-09, after testing the atlas with real data, the owner removed the top and bottom bars on all screen sizes. The region map extends to the desktop window edges (section 9.2). The visually hidden page title stays. About, Design and not-found pages offer a home link. The deployed build (`pnpm run deploy`, `vite build --mode public`) leaves the Design page out, and its route pages (`tools/route-pages.ts --public`) have no `design.html`, so Cloudflare answers `/design` with HTTP 404, as it does any unmatched path; `validate-dist --deploy` fails a deployed build that carries one. The tests and the fidelity check build the page in. The About page explains where the data comes from and which game build it was read from (`gameBuild`), what Notable containers and Not shown in the game mean, where progress is kept and how to export it, and lists the shortcuts.

The design page keeps the selected Map tab. In the game's build 5.0 menu (common 554, tabs 90), tab centres are 110.42 px apart. The selected bands (121.03 × 76.19) start 4.2 px left of the tab and 4.95 px above the icon. The `mcTestElem` icon at `selected_up` is 46.93 px wide, with colour multiply 0, and the selected label is black. `MapTab` rounds the tab pitch to 110 px for its width, the icon box to 47 px and the band offsets to −4 px and −5 px.

The fan-work notice and About link form a small attribution, on a solid panel fill with the game's quiet text (section 12). Over a region map from 64 rem it is fixed to the window's lower-left corner, 4 px from the edges; below 64 rem it ends the Filters tab of the panels (section 9.4), so it never lies over the map, a panel or a tap meant for something under it. Every other page ends with it, 4 px from its edges, so it never lies over content. On a phone the world view scrolls as one page, the painting and then the region list, and the list ends with the attribution instead of passing under it (2026-12-09 review, minor 11). Its About link is at least 24 px tall, and 44 × 44 px on a touch screen (section 10).

The region page right-aligns `KeyHint` pairs (section 4.4) 132 px from the right edge. The solid panel fill extends 8 px beyond the pairs on both sides and keeps labels legible over map tiles (section 5.2). The caps end 32 px above the bottom, leaving 4 px above the desktop English attribution. The gap from one label's end to the next key is 15 px (`ModuleInputFeedback.BUTTONS_PADDING`). The hints use labels from the shared shortcut registry and follow the single-key setting (sections 6.11 and 6.12). Search shows the modifier chord because it works with single-key shortcuts turned off. Hints show from 64 rem wide and 22 rem tall, where the row starts below a group label and three visible search results (section 9.2). At 1024 px wide the selected-place test requires 32 px of spare width for English labels. Hints hide while a dialog is open and are hidden from the accessibility tree.

Hover. Navigation links brighten to the game's bright text colour. Enabled controls use a pointer cursor and eased colour or brightness transitions. The transitions stop under reduced motion.

### 6.4 Search field and results

Atlas element, section 12. The field is the game's text input: `frameInput` at the field's width and 50 px high, `#ffffff` at 0.098 inside, 28 px text in `#cba084` (the `--text-w3-field` token, the same on every screen), the sample placeholder at 0.4. The live field layers that wash over the solid panel fill, so map labels never show through the text, and uses a 0.7 placeholder for legibility over map tiles. The text is set where overlay 34 sets the input's field (`textField` at (7, 7), 286 × 37.3, no margins): the pen 9 px from each side (the field's 7 plus the 2 px gutter) and the baseline at 9 + 18100 / 20480 × 28 = 33.75 px. Chromium centres an input's line in its content box; without padding below it lays the baseline out at 34, 0.25 px under the game's, as whole px allow. The atlas's first choice, a `10px` inset inside the input's 1 px border, set the pen 2 px further in and the baseline 0.25 px lower (Plan 04 Task 16). Keyboard focus shows the map's white selection frame, pulsing, and the accent outline. The result list is not prototyped; it uses the legend row's look (row band, 22 px `#dfdede`, the selection frame on the highlighted option, from `data-highlighted`).

The field is a UI SDK `Autocomplete`: MiniSearch ranks the results (`filter={false}`), the first is highlighted (`autoHighlight`), and the arrow keys stop at either end (`loop={false}`). A person's choice arrives with its item. An agent's `setValue` names a result by its option's name, by its own name or pin id when no other result has it, or by its key; the box looks names up only for an agent, so typed text never chooses. An agent may name a result before the index has loaded: the choice waits for it. An agent's query lists every result up to the limit below, so its list has no Show all; an agent that names an item opens its item view (section 6.22), and the field then holds the item's option name, since an agent's value has to change to take. Once typing pauses, the result count is announced through `search.resultCount`. The list is the component's popup in the top layer, right under the field and as wide as it, at every width: below 64 rem it lies over the map and the panels on the page's fill (`--w3-screen`), so nothing under it shows through the translucent rows, and it scrolls inside the room the visual viewport leaves below the field (section 9.4). From 64 rem it scrolls inside `--search-results-max-height` when the page sets it. "Nothing found" (`search.noResults`) is the component's empty status, a row right under the field and as wide as it, in `--w3-sub` on the page's fill, at every width. It lies over what follows the field, as the list does (2026-12-10, M3 of the Fable critique: inside the field's frame it was squeezed against the typed text). While the index loads it reads `search.loading`, and `search.failed` if the file does not load. It sits outside the popup, so it is in the page before its message, and while nothing matches the list stays closed and Escape reaches the page. Escape clears the field, except while an input method composes; while results show it stops there, otherwise it goes on to the page.

Hover. The field lightens and its placeholder becomes clearer. Results brighten on the legend hover fill, with the map selection pulse on the highlighted option.

Search covers every region from every page, the world view included (section 6.16). The extractor writes what it finds into one file (`docs/data-sources.md`, Search index), about 117 KB gzipped on build 5.0.0.1145604; the field asks for it on its first focus or keystroke, never with the page, and builds the MiniSearch index from the page's strings (about 20 ms, then about 2 ms a query on that build). The results come in groups, in this order: places (the regions themselves, which open their map, then pins), quests, merchants and characters (merchants and Gwent players), items, Gwent cards. Within a group MiniSearch ranks them, a short name before a longer one that contains it, and the page's own region first among equals. Each group shows its first five results (`GROUP_PREVIEW`), then an option "Show all N …" that lists the rest in place and keeps the typed text; typing again folds the groups back.

Each row is the result's pin, item or card picture, its name (an item's in its quality colour), and a second line in `--w3-sub` that says what it is and where: the pin type or merchant trades, "near" the nearest signpost or harbour, and the region, written "in Velen" (`search.inRegion`), so it does not read as a part of the place's name (2026-12-10, Ag-5). An item is one row, whose second line sums up how it is had: "Picked at 2,761 spots · Sold by 54 merchants · Found in 2 places" (2026-12-10 review of M3: one row per place buried the plants behind the merchants and let one item fill the preview). A Gwent card is one row too, for the same reason: "Won from 1 player · Sold by 2 merchants · Found in 3 places · Reward in 1 quest" (`items.wonFromCount`, `search.soldByCount`, `search.foundInCount`, `search.rewardCount`), never one row per place, which let one card such as a werewolf's fill the preview (2026-12-10, AgR1-3). Choosing the item or the card opens its item view (section 6.22): the field keeps its name and the list closes. The view opens on the page's region when that region has a source, otherwise on the region with the most sources, the first in the atlas's order on a tie, so the choice always lands on pins. An item crafted from a diagram or formula adds "Crafted from 1 diagram or formula" (`search.craftedCount`) to its second line; an item the atlas knows only as a craft is a row too. The option's accessible name is the two lines joined with a comma. Two rows that would still read the same, such as two blacksmiths by one square, are numbered in the list's order; a trailing "(2)" in the query is dropped, so typing a row's own label ("Blacksmith (2)") lists the blacksmiths and does not demand a "2" no name holds (Ag-1). A misspelling is forgiven only when the exact and prefix search finds nothing: "keira" never reaches "Deira" nor "potion" "Cotton" while a name starts with it (Ag-3, AgR1-4). A group's Show all lists at most `EXPANDED_LIMIT` (200) rows and ends with a disabled row, "Showing the first 200 of 1,234. Type more to narrow the list." (`search.limited`), since a one-letter query matches nearly every row of the atlas; prefix matching still starts at one letter, so "kaer t" finds Kaer Trolde as it is typed (Ag-2). Search finds unnamed pins by their type, merchants by their trades, and named pins by their type too.

A result in the page's region is the page's to show: a pin is selected, an entrance or indoor pin goes inside, a quest opens in the journal, a herb kind is shown and one plant selected. A result in another region opens that region with it selected, centred at 0.5 m per pixel (`RESULT_RESOLUTION`, the zoom a selection's card reads well at), or with the quest open in the journal; a herb kind is shown there too.

### 6.5 Filter legend

On 2026-12-09 the owner ruled that web usability takes priority when the game's layout gets in the way. The atlas keeps the game's typeface, row fill, pin art and map selection frame. It lays out every pin type present in the region under its existing category, in two columns from 64 rem and one below. General starts the list and the hidden-by-default category comes last. A type's badge reads found / total over the region's inventory, "0 / 71" before anything is found, so every row says the same thing in the same form; rows with a zero total are left out. Labels use the legend's game strings, then the atlas's translated name for the pin type. An unrecognized type uses the translated “Map pin” label.

Each row is a UI SDK toggle with `aria-pressed`. A hidden row uses the muted subtext colour and its icon is drawn at half opacity. A category heading is a button that hides all its types when they are all shown and shows them when some or all are hidden. Each group, a category with its heading, Expansions, Quest types, Container kinds, Herb kinds ("Herbs" names its disclosure) and Merchants, is a UI SDK `Toolbar` with vertical arrows: one Tab stop, Up and Down through its heading and rows in reading order (in two columns, left then right), Home and End to its ends, and the stop remembers the last row. The 2026-12-09 review counted 125 Tab stops between the top of the page and the map at 1920 × 1080 (D10); with one per group, Velen reaches the map in 26 on the build of 2026-12-09. The bridge lists a group as one component named by its heading, whose buttons it presses by their names; the heading's visible word is hidden from it, so it presses "General pin category (general)" rather than "General". Toggles keep their own entries. The UI SDK bridge uses each control's accessible name. Pin and category names therefore include their IDs to distinguish controls with similar names. Screen readers announce those IDs along with the localized names.

Show all and Hide all update pin types across categories. Hide all also hides every quest type, so the quest starts and their badges go with the pins, and clears the catalogue's extra layers (All containers and the picked herbs); Show all brings the quest types back. After Hide all the map is empty, as the button says (lane ad, 2026-12-10). Expansions and quest types have their own sections in the same scroll area. Expansion badges use regional totals and zero-count expansions are omitted. The counts action reads Hide counts while badges show and Show counts while they are hidden. It stores the choice in `atlas.hideLegendCounts`. Reset restores the default filters and shows counts. Saved category choices still apply where there is no individual pin-type override.

Hide found is a saved legend filter. It removes marked places from the map before clustering and marked quests from the journal list. The selected pin stays visible until deselected, and a focused quest objective stays visible while tracking. Every row's badge reads found / total and its accessible description names both numbers. The totals use the region's inventory, including items on other levels and rows hidden by filters. The Gwent row counts every Gwent player's pin in the region, also the ones drawn as their merchant's pin while that merchant's layer shows (docs/data-sources.md, Gwent): the character is on the map either way, and like every other badge the number does not change when another row's filter does. Hide counts removes the row badges and their descriptions, and the Completion block at the top of the legend with them (section 6.21). The screen-reader summary of how many pins are visible remains available; it counts everything the map draws: the legend's pins, the herb and container layers and the quest marks, against the same layers with nothing hidden. A merchant kind's row counts only the merchants the map can place, those with a position, so its badge counts the pins the map draws (Shopkeeper read 73 against 71 placed pins on the build of 2026-12-09). Progress settings opens from the legend's actions.

Every collapsible group in the legend and the card (Filters, Herbs, Map key, Guide links, Possible contents, Other story positions, a merchant's stock groups, a Gwent card) ends with the journal's open and closed arrow (`groupArrowOpen` and `groupArrowClosed`, section 6.13), at the trigger's end (`ExpanderArrow`).

Map key, a collapsed group after the catalogue, names the atlas's own marks that no legend row names: the quest-start "!" of the base game and of each expansion, an objective's dot, a search area's circle, the level badges for a pin below and above the drawn floor (section 6.17) and a group's count circle. Each mark is drawn as the map draws it, beside one line of text.

- The desktop panel is 28 rem wide (448 px at the default scale) and grows to 32 rem (512 px) at `2xl` (96 rem), giving the label column its room without covering a third of the map. It opens under its own Filters toggle, 10 px below the search field, which collapses it; the choice is stored in `atlas.legendOpen` (open by default). F toggles it on phones only, where the toggle sits in the column. The panel uses the solid fill. The search field follows that width. An 8 px inner gutter on each side leaves room for the 2 px focus outline and its 2 px offset. The two columns have up to 214 px each before the native scrollbar at 28 rem and about 246 px at 32 rem. Labels wrap at word boundaries, the count badge stays beside the first line at the row's end, and paired cells stretch to the same height. The row is the toggle and its badge alone, since the owner removed the previous and next buttons (section 6.20), so the label takes the whole width.
- Desktop rows, including Group nearby pins, are at least 30 px high, enough for the 30 px quest bar and the 23 px line box at the game's 20 px counter size. A 1 px vertical grid gap gives a 31 px pitch. Section headings use a 20 px line box and the sections have 4 px gaps. Phones keep the game's 35 px minimum and 4 px grid gap, giving a 39 px pitch. The count badge uses a 20 px line box with a 1 px frame on each edge.
- On 2026-12-09 the owner designated the full-list legend an atlas element. On desktop the atlas converts the symbol's view box from stage twips to legend pixels with the ×1.8 scale of section 7.1, then locates it in the picture using the picture's anchor. It centres the symbol's bounds in the 32 px column and scales the picture uniformly down when the bounds exceed 28 × 28 px. On phones the 36 px column keeps the pin symbol at ×1.8 with its origin at (19.85, 18.35) px, from the (397, 367) twip placement of `mcIconContainer` in worldmap 612. The atlas rounds the phone picture's top-left position to whole CSS pixels (section 7.1).
- Rows, category buttons and actions use the legend hover fill and a pointer cursor. Keyboard focus has the map selection frame and the accent outline. The panel scrolls vertically within the desktop height budget and, below 64 rem, inside its tab (sections 9.2 and 9.4).
- Above the actions, Group nearby pins uses the check box row of overlay 406 on the legend row band. The `GroupPinsSetting` component stores it as `atlas.groupPins`. It is on by default. Turning it off draws ordinary pins individually at every zoom (section 7.2).
- The catalogue adds a Notable containers row, an All containers row with six kind toggles, a multi-select herb picker, and merchant kind toggles. All containers, the hidden kinds and the picked herbs are stored as the other filters are, so a reload keeps them. Notable containers counts the notable containers that no other pin owns, with the marked ones as found once any is marked, which the map draws by default with the game's Container frame; it is the `Container` pin type's override, so the Other header and Show all or Hide all reach it too. All containers and the herb picker start with no extra pins. The All containers layer answers its own switch, its kind toggles and the expansion rows, but no category row. A container's expansion is the folder of its layer (docs/data-sources.md, Container loot), so in Toussaint the Blood and Wine row hides its chests and the Base game row hides only the base game's. The Other header's state and click cover the Notable containers row. Guide links opens the wiki preferences alongside Group nearby pins. Witcher Wiki is on initially. Fextralife can be enabled independently.

### 6.6 Base map

Atlas rule (2026-12-09): one base map, no layer switch. The regional artwork shows zoomed out; the outdoor minimap takes over where its pixels are finer than the regional artwork's finest, and only in a region where they are. Its layer has `maxResolution` at the regional artwork's finest resolution, so below it the minimap draws over the regional art and above it the regional art alone shows (`baseMap`, `createBaseLayers`). A region with only one kind draws that one. An old link or stored view with `layer` still opens; the next camera write drops the key.

Measured on the extraction of 2026-12-09 (`f1d1ad2`) for each region: the finest m per px of each layer, its coverage (the share of the region's extent its finest level's tiles cover) and its detail (the mean Laplacian energy of the same land drawn by both layers at the outdoor layer's finest resolution, on 512 px crops).

| Region | Regional finest | Regional coverage | Outdoor finest | Outdoor coverage | Detail, regional : outdoor | Outdoor drawn |
|---|---|---|---|---|---|---|
| White Orchard | 0.244 | 93.1 % | 0.244 | 65.7 % | the same picture | no |
| Velen | 0.526 | 91.8 % | 0.366 | 62.2 % | 7.4 : 16.0 (Novigrad 12.7 : 21.6): the minimap draws single trees | below 0.526 |
| Vizima | 0.220 | 100 % | none | | | no |
| Skellige | 0.456 | 100 % | 0.456 | 66.8 % | 21.0 : 21.2, the same picture | no |
| Kaer Morhen | 0.488 | 100 % | 0.488 | 93.1 % | the same picture | no |
| Toussaint | 0.488 | 100 % | 0.488 | 76.5 % | the same picture | no |
| Isle of Mists | 0.456 | 100 % | 0.456 | 57.7 % | the same picture | no |
| Spiral | 1.953 | 100 % | 0.326 | 11.1 % | 1.3 : 8.2: the regional art is schematic | below 1.953 |

Where both layers reach the same finest resolution they are the same artwork, and at coarse zoom the regional art is the sharper (the game's own mipmaps; Laplacian 37 against 23 for the outdoor layer's downscale over Velen), so the minimap would add only its smaller coverage. The crossover is the regional art's finest resolution: from there in, only Velen's and the Spiral's minimaps are finer. Past the finest artwork the map keeps zooming, the art enlarged (section 9.5), to the indoor plans' own pixels.

### 6.7 Region name

The region box (worldmap 792): frame 790, 48.14 px tall, the name 24 px `#a08968` upper case, centred, its baseline 31.51 px below the box's top (the field at y 895.25 in a box from 886.95, then the 2 px gutter and 18100 / 20480 × 24; the first version had it 0.65 px higher). The atlas draws the box 48 px tall. Its width is textWidth + 20 (`MapMenu.MAPNAME_SAFE_PADDING` 10 each side), growing to the right from x 59.2 (the background's registration point is its centre and the clip moves by half the change). Desktop: at (113, 7), right of the back control, an atlas placement (section 9.2). Plan 04 Task 11's heading keeps its role.

On the region page the box is a menu trigger, named "{region}, choose another region", with a down chevron after the name; a long name is cut with an ellipsis on a phone. The page's `h2` is visually hidden and comes just before the trigger, so the heading names the region alone while the trigger names its action. The menu (UI SDK Menu, solid panel fill, 4 px under the trigger, no wider or taller than the window) lists the world view's places as its phone list does (section 6.16): one entry per hub, top to bottom as the hubs sit on the world view, then the regions without a hub in the entry's order. Each entry is a link with its hub's resting icon drawn 40 px tall, the hub's name and a check on the current region's entries, which also carry `aria-current="page"`. Velen's two hubs are two entries, Novigrad and Velen – No Man's Land, each with its own icon and camera, both checked in that region. Each says so under its name, "Shares its map with Velen – No Man's Land" (`home.card.shared`, as the world view's card), so two entries that open one map do not look like a mistake. The Isle of Mists and the Spiral (Other Worlds) have no hub on the world view and no other game art that names them, so they keep an empty icon slot, which keeps the names aligned. Choosing an entry opens its region as the world view's hub does, at the hub's camera where the game gives one. The trigger, the arrow keys, Enter and Escape follow the menu's keyboard pattern; focus returns to the trigger on close.

### 6.8 Feature card

- The game's tooltip (worldmap 656). Panel 618.28 px wide, `frameMap` with the panel fill; the title band's outline `#45362d` at 0.659, 615.25 × 42.9 at y 4.45; the title 24.96 px `#ffffff` centred, upper case, wrapping in a 593 px field; the description 23 px `#b8aa98` centred, wrapping, leading 1.
- Height as `TooltipMap` computes it: (title textHeight + 7) + (description textHeight + 7) + 35; the delimiter 4 px under the title's text and the description 4 px under the delimiter.
- The game title's line is 29.23 px (24.96 px with the face metrics and field leading). The band follows the final line when it wraps and stretches across the card with a 2 px inset.
- Title (atlas, 2026-12-10): "Kind, nearest named place", such as "Shopkeeper, Oxenfurt" or "Gwent player, Crow's Perch". The kind is the pin's own name when the game gives it one that only one character carries ("Zoltan Chivay"), else its type's name; a Gwent player is titled "Gwent player", never by the merchant template it shares. The place is the nearest named place within 600 m (`NEAREST_PLACE_METRES`): a signpost, a harbour, or a settlement, which a notice board the game names gives by its name without the type's name ("Mulbrydale notice board" names Mulbrydale). A signpost gives way to a board, the town's, when the pin stands inside that town, judged from the positions alone (`nearestPlace`):

  - The signpost belongs to a town: its nearest board is no farther from it than the region's named places usually are apart, the median distance from a signpost or harbour to the nearest one of another name (212 m in Velen-Novigrad on the build of 2026-12-09). Claywich (248 m from Oreton's board), Refugees' Camp (250 m from Midcopse's) and Novigrad Docks (252 m from Farcorners') are places of their own.
  - The board is that signpost's own, give or take the pin's own distance from the signpost. The Tretogor Gate is Hierarch Square's (183 m), not Seven Cats Inn's (253 m), so Elihal 64 m from it keeps the gate; the Gate of the Hierarch is 193 m from Farcorners' board and 218 m from Hierarch Square's, so Zoltan Chivay 37 m inside it is in Hierarch Square.
  - The pin is nearer the board than the signpost is, so it stands on the town's side: the Glory Gate's pins inside Novigrad's wall stay "…, Glory Gate", while Farcorners lies outside it.
  - The pin is not at the signpost: nearer to it than an eighth of the signpost's way to the board (`AT_SIGNPOST_SHARE`), it keeps the signpost. On the build of 2026-12-09 the eighth sits in the gap the real data leaves: the pins that stand at their signpost lie at 0.08 and 0.10 of its way to the board (treasure at Ruined Tower and at Drahim Castle), the first that take a board at 0.15 (the Gwent player and innkeeper of the Gate of the Hierarch), the rest from 0.17.

  The rule reads only the game's names, pin types and positions, with no word list and no radius per place. Before it, a merchant in Novigrad by the Oxenfurt Gate signpost was titled "Barber, Oxenfurt Gate"; now it is "Barber, Silverton". On the build of 2026-12-09, 72 of 837 titles in Velen-Novigrad changed, and those ending in a gate or road signpost fell from 85 to 45: the two Crossroads signposts and the Road to Bald Mountain camp in the wilds and the Inn at the Crossroads, with no board in reach; pins beyond the Glory, Western, Oxenfurt and Tretogor Gates, outside the town; and the Southern Gate, 220 m from its board. Four pins move to a board where a site of their own was nearer: two hollow trees by Drahim Castle to Farcorners, one by Hanged Man's Tree to Mulbrydale, and a bandit camp by Forest Hut to Midcopse, each on the town's side of a signpost within its reach. Toussaint's boards carry no names, so its 314 titles keep their signposts ("Lafargue, Metinna Gate"). A signpost or harbour keeps its own name, and a notice board is titled by its village, "Notice board, Lindenvale" and "Notice board, Mulbrydale".
- Description: the pin's own `map_description_` text, else its type's (docs/data-sources.md, Display names). The game's tooltip takes the pin's own text only for types named by their entity (signposts, harbours); the atlas takes it for every type that has one, as it does for names, so a notice board shows its village's paragraph. A pin's own text that is only a place and the type's name, "Midcopse notice board.", is a label, not a description, and gives way to the type's text: in the build of 2026-12-09 Lindenvale's board carries Midcopse's label, and the title and the text disagreed. Set in 23 px `#b8aa98` centred and wrapping, 4 px under the delimiter. The game's `<br>` breaks a line; its other tags (colour, font, icons) are dropped. With no description and no quest, the card shows the title by itself and keeps the original 111 px beyond the title's lines.
- Quests that start at the pin (atlas): each title 23 px `#b8aa98`, a link that selects the quest and opens the journal (section 12, Quest links), and under it the journal's level text, 20 px `#ffffff` (section 6.13), centred under the description. A start on a drawn pin is reached through this list, since the pin keeps the click. The list is the atlas's addition; the game's tooltip has none.
- Part of (atlas): the quests whose objectives lead to the pin, under "Part of", as the same links ("Part of this quest"): an objective that names the pin, or for a treasure hunt's treasure pin a treasure-hunt search area that holds it. In the build of 2026-12-09 that links 26 of Velen's 42 treasure pins, 27 of Skellige's 49 and 6 of Toussaint's 15.
- Entrance (atlas): an entrance names what it leads into, "Leads into a building." or "Leads into a cave.", and the places inside the plan, "Inside: Armourer and Blacksmith."; Go inside takes the player there.
- The tracked tag above the top left: frame 595 154.55 × 29.58 at y −29.65, the track indicator at x 5.25, the label 24 px `#b0834e` at x 30, in the catalogue's case.
- The floor (atlas): an indoor place's card says its floor in words under the title, such as "Floor 1 (underground)" (section 6.17), in the counter type and the title colour, centred; the same words are the card's accessible description. An entrance stands outdoors and has none. The data has no names for floors, so the words are the number and the place. A floor the game has no plan of adds a line under it in the sub colour, "The game has no plan of this floor", which the accessible description repeats; the pin's name tooltip says the same.
- Cluster rows and the pin status line of N and Shift+N include the floor in the accessible pin name. A container card adds the plan's name when the plan has one. If the full container file fails, the card uses the floor row for its title and location, or the selection ID if the floor row is unavailable.
- Close (owner feedback, 2026-12-10: "close can be just X on the top right"): a close mark in the title band, not a text button. It is a UI SDK button named `feature.close` ("Close", `aria-label`), a 44 × 43 px target with an `XIcon` (`size-5`) in the muted colour, 4 px in from the card's right edge and ending where the title band does, so it sits centred on the band; on a touch screen it is 44 px high (section 10). The title keeps 44 px of padding on both sides, so a long title wraps before the X and stays centred. Escape still closes. The quest-start card keeps its Close text button.
- Actions (atlas): the footer, in one row 10 px apart: `feature.goInside` on a place with a floor, Mark as found (Found once checked), the guide links and, on a tall desktop card, Expand or Collapse (`feature.expand`, `feature.collapse`). The row is centred and wraps only when it runs out of width. It is a footer of the card, outside the scrolling body: an opaque panel fill (`bg-w3-panel-solid`) and 16 px of padding above and below, inside the frame (owner feedback, 2026-12-10: "bottom button margin fix, and make them sticky": the buttons had touched the frame line, with the 16 px outside it). The card still keeps its 16 px below the frame (the 82 px anchor, as the tooltip does), and a card with none of these actions has no footer. The quest-start card's row keeps `CARD_ACTIONS`; each of its controls stretches to the tallest. The card is 64 px taller than the game's tooltip, and its panel is solid (ruling 11).
- Title band (owner feedback, 2026-12-10: "fix top overlap of sticky panels"): the title block is opaque (`bg-w3-panel-solid`) and holds the whole band, which ends 9 px under the title's last line (`pb-2.25`); the body starts at the band's lower edge and the description sits 4 px under it (`mt-1`, the 13 px it had under the title's text less the band's 9 px). Before, the band hung 9 px into the body, so a description scrolling up passed behind the band's transparent middle and was cut across it. Now the body is clipped at the band's lower edge and a sticky heading sits flush under it.
Hover. Go inside and the other text buttons lighten the panel fill and brighten their labels; the X lightens its own box and brightens its mark.

A Gwent player's section is left-aligned in the card's column: the cards won from the player first, with their art, then a definition list of the deck's factions and the quests as quest links, then the cards the player sells (section 12, Gwent cards and Quest links). "Also trades here as Merchant." names the merchant who shares the spot; the kind is a link that opens that merchant's card.

Catalogue details grow within the card; an opened stock group shows its rows at 1366 × 768 too, where the details had a 288 px box of their own. Containers show their Quest and Relic or better badges and the hidden-at-start note above guaranteed items. A draw that can never give anything is not listed (owner feedback, 2026-12-10, from a group headed "0 of these" holding "Orens ×0"): an entry whose quantity is at most 0 is dropped, and a pool whose table rolls 0 times goes with its group. The game's three Gwent card tables (`_gwint_nml_nilfgard`, `_gwint_nov_scoiatael`, `_gwint_ske_monsters`) are such a pool, each with one entry of 0 Orens, and 208 of the 18,065 containers on the build of 2026-12-09 used one (164 in Velen-Novigrad, 38 in Skellige, 4 in White Orchard, 2 in Kaer Morhen); no other table has a 0 roll or a 0 entry. The loot file keeps the game's tables as read, so the card's shaping (`contentsOf`, `src/data/loot-contents.ts`) is where they are dropped, once for every card. The contents are always shown (owner feedback, 2026-12-10: "possible contents can always be expanded"): the guaranteed items under Always, each uniform pool under its draw count ("1 of these", "0–1 of these") and the remaining rows under May contain, with no "Possible contents" disclosure.

Scrolling (owner feedback, 2026-12-10: "header can be sticky", "fix scroll styles"). The card is a column of three parts: the title band, fixed at the top; the body, which is everything under it (floor, description, quests, details, Gwent games) and scrolls; and the action row, fixed at the bottom outside the body. In the body each group heading under Contents (Always, "1 of these", May contain) and each open merchant stock group's row sticks at the top of the body, under the title, until its group's rows have scrolled past; the heading has the solid panel fill (`bg-w3-panel-solid`) so rows do not show through it. Below 64 rem the Place tab's wrapper gives the card the tab's height, so the title and the action row stay in view there too (before, the tab scrolled the whole card, 2,868 px for the Arette treasure, with Close at its very end). Every scroll area in a card, the item popover included, uses the one scrollbar of the journal and the filter legend, the `w3-scroll` utility in `src/index.css`: the browser's thin bar in the journal's thumb (`--w3-scroll-thumb-inner`) and track (`--w3-scroll-track`) colours. The legend, the Place and Quests tab panels and the quest panel use the same utility instead of repeating the two declarations. A box that scrolls ends in `pb-0.5`: the last text line's box is 1 px taller than its 1.15 line height, which counts as scrollable overflow, so a box whose content fits to the pixel still reserved a scrollbar track (section 12, Item popover).

Compact and expanded (owner feedback, 2026-12-10: "this should not be full height right away, it can be expanded by click but should be compact by default"). The floating desktop card (`floating`, from 64 rem) opens compact: at most half the window's height, `CARD_COMPACT_PERCENT` = 50 of `dvh` (540 px at 1080), in the card's `max-height`. A treasure's loot groups ran the card to the window's full height at once, 988 px at 1080 with the contents of "Guarded Treasure, Arette" (about 2,600 px of rows), and covered the map beside the pin it belongs to. Half leaves the other half of the map free and still shows the title, the description, the Contents heading and about nine rows with the action row; the rest scrolls inside, with the title and group headings fixed as above. Expand (`feature.expand`), the last text button of the action row, grows the card to the full height (the host's `max-height`, as before), and Collapse (`feature.collapse`) in its place returns it; the button has `aria-expanded` and an agent presses it by that name. The action row is outside the scrolling body, so the X in the title band, Mark as found and Expand stay in view in both states (this also settles the parked minor Aw-1, an action row that scrolled away with the body). The control shows only where it does something: it is measured from the card's natural height (title, the body's content and the action row) against half the window, so a card that fits in half the window, such as a signpost or a small chest, has no Expand. The choice is kept for the session and not stored (`cardExpandedAtom` in `src/state/preferences.ts`, a kept-alive atom, not a stored one): someone reading long loot lists expands once and the next cards stay expanded; a new visit opens compact again, as "compact by default" asks, and no stored choice leaves a visitor wondering why the card is tall. The card in the Place tab below 64 rem is not compact and has no Expand: the tab's height already caps it.

Quantities and level bounds stay beside the item name. Merchants show their usual place, one sentence on when they stand there, their stock and any places later in the story. The stock is grouped by kind (diagrams, formulae, weapons, armour, upgrades, components, alchemy ingredients, potions and oils, food and drink, books, Gwent cards, horse gear, other), each group a collapsed row with its count; a search field above the groups filters by name and opens every group with a match. A group's name is its kind alone, "Diagrams", and the count, which the filter changes, is its description, so the agent's name for it stays. Each row keeps its item popover. Rows show no price: the item's `price` attribute is the game's base value, which the trade screen scales, so it is not what the merchant asks. A story position can recenter the map. Cards and quest details link to the enabled wikis using English titles, only for a name the game gives one thing: a pin type's or container kind's word gets no link, nor a merchant's or Gwent player's name that more than one of the game's characters carries ("Merchant", "Quartermaster", "Madame"), decided by the extractor from the game's merchant and Gwent player templates (`sharedNameStringIds` in the legend file). Each template is a character, except that the game copies a story character into a template per quest (Hugo has three, under `quests` folders), so those are not counted again. A name only one character carries keeps its link: "Zoltan Chivay", and also "Swordsmith", "Alchemist" and "Loan Shark", each one template that the merchant and its Gwent player share (ruling 7). A merchant card shows no raw template, layer or tag names and no coordinates: its conditions read as one sentence, "Here by day, from the start of the game.", "Here at night, once the story has moved them here." and so on: from the start for a phase there at a new game, even one that leaves later, and later in the story only for a phase that is not (ruling 3). A craft the game names on its trader pins takes that name ("Runewright: Master"). A list of entries shows ten, then a "+N more" button that shows the rest in place (ruling 8).

Item names (owner's rulings, 2026-12-10), in every list, popover, search row and agent name: the game's name without a trailing " - untranslated" (the four Ofieri diagrams read "Trousers diagram", "Gauntlets diagram", "Boots diagram" and "Armor diagram"); an item the game gives no name shows the game's word for its kind ("Chest Armor", "Boots", "Gauntlets", "Trousers", "Crafting Diagram"), else "Item", and never its ID. Two such items in one section take the numbered name the duplicate rows use ("Chest Armor (1 of 2), Always"), so the agent tells them apart. Nameless items are not in search, which has no name to match.

### 6.9 Floor preview

Removed on 2026-12-09 with the footprints: indoor maps on the main map replace it (section 6.17).

### 6.10 Message dialog

The game's message dialog (overlay 400): body `#0e0d0c` at 0.949 in `frameDialog`, the header bitmap (512 × 64), the title 24 px `#888478` centred and upper case (`ConfirmationPopup`), the message 24 px `#eddec1` centred; the input area (`frameInputArea`) holds the buttons. The height is the message's y + textHeight + 10 (`HEIGHT_PADDING`). At most 720 px wide (Plan 04). Measured from the top of the frame (`mcBackground`, y −1.35 in the movie): the header bitmap 512 × 64 at y −2.1, 2.1 px of it above the frame and drawn over it, centred (the game's x 1.1 in a 513.55 px frame); the title's baseline at 40.76 px and the message's first baseline at 100.06 px (the fields at y 17.55 and 76.85, then the 2 px gutter and 18100 / 20480 × 24), lines 28.18 px apart (leading 2). The text keeps the game's 24 px on every screen (section 3.4), and each block starts at its first line's cap top (`text-box: trim-start cap alphabetic`), so its baseline does not depend on the face's ascent. The first version put the header 2.1 px low, the title 1.9 px high and the message 14.5 px high (Plan 04 Task 16). Backdrop `#000000` at 0.898, no blur, no animation. Escape closes it and returns focus to the opener (tested).

The shortcut list (section 6.11) and the progress settings use it. The interior dialog that used it first was removed on 2026-12-09: floors live only on the map, with a level picker (section 6.17).

### 6.11 Shortcut list

The same dialog. Each shortcut is a row of its label (the key hint's label type) and its key cap (section 4.4), in a two-column grid (`dt` and `dd`), not the key hint's layout; the single-key switch is a check box row (overlay 406) with the check box pulse, its label's text 24.9 px right of the check's centre (the row's field at x 22.9, then the 2 px gutter; the first version had 22 px).

The atlas uses 32 px key caps and a 25 px offset from the check's centre to the label. The checkbox remains usable while its artwork loads. The guide's trigger and keyboard shortcut each restore focus to their opener when the dialog closes.

The list is titled Shortcuts and names every key, the fixed ones too: the arrows pan, `+` and `-` zoom, Enter goes inside, and Up, Down and Enter move through search results. Its close button reads Close.

Hover. The Shortcuts and Close buttons brighten. The checkbox and its row brighten together.

### 6.12 Key bindings

Plan 04 Task 1's table, with Task 15's changes and Plan 05's `Q` row:

| Key | Where | Effect |
|---|---|---|
| Tab | Anywhere | Reaches Skip to map, the search field (below 64 rem its opener), the quest panel's toggle and the panel, the Filters button (below 64 rem the panel tabs and the sheet's handle instead), each legend group once (section 6.5), the map, the shortcut list opener, the Indoor maps check box, the level picker, and the card's buttons. Inside the shortcut list it reaches the single-key switch and Close. |
| Up, Down, Home, End | A legend group | Move through its heading and rows (section 6.5) |
| Arrow keys | Map focused | Pan |
| `N`, Shift+N | Map focused | Select the next or the previous pin the map draws where no panel covers it, top to bottom and then left to right, without moving the map; a status line says "Entrance: pin 2 of 3 in view" (`map.pinStatus`). The order is by position, not by distance from the centre, so a card that opens over some pins drops them and keeps the others in order. The total in the status line counts the pins the keys can reach, so it falls when a card covers some (a total that counted them too would name a last pin the keys never select; ruling 2026-12-10, Ae-P3) |
| `+`, `-` | Anywhere but a text field | Zoom in, zoom out, one zoom level about the centre; the focused map takes them through OpenLayers' own keyboard zoom, so a key zooms once |
| `/`, Ctrl+K (⌘ K on macOS) | Anywhere but a text field; Ctrl+K in a text field too | Focus the search field; below 64 rem open the search row first |
| Up, Down | Search field | Move through the results |
| Enter | Search field | Choose the active result |
| Escape | Search field | Empty the field and close the list; while results show, stop there, otherwise also act as in the row below (not while an input method composes). Below 64 rem, in an empty field, close the search row and return focus to its opener |
| Escape | No dialog open and no result list open | Close the feature card, else lower a raised bottom sheet to its peek, else clear the selection, else close the item view (section 6.22), else close the open quest (the journal shows its list again) |
| Enter | Map focused, a feature with an interior selected | Go inside (section 6.17) |
| Escape | Dialog open | Close it and return focus to where it was |
| `F` | Anywhere but a text field | Below 64 rem: show the Filters tab, raising a resting sheet; pressed again, lower the sheet, or beside the map show the Quests tab. From 64 rem the legend has its own toggle |
| `[`, `]` | A plan in focus and no dialog open | The level below, the level above |
| `?` | Anywhere but a text field | Show the list of shortcuts |
| `Q` | Anywhere but a text field | Open or close the quest panel; below 64 rem the Quests tab, as `F` does the Filters tab |

The map has no key for the world view: the owner found Space odd for it (2026-12-09). Skip to map (`region.skipToMap`) is the first control in the page's tab order, visually hidden until it has the focus, when it shows at the top left in the text-button look; it moves the focus to the map. The back control comes next. Choosing a pin, a cluster member, a quest start or a quest, on the map, in search, or a card, adds a history entry, so the browser's Back (Alt+Left) undoes the choice and returns the camera it moved; opening an item's view (section 6.22) adds one too; choosing the place already selected, pans, zooms, floors, clearing the selection and clearing the item view replace the current entry, so Back never steps through camera moves (the Fable critique's D11, 2026-12-10).

The list of shortcuts has a switch for the single-key shortcuts (`/`, `F`, `+`, `-`, `[`, `]`, `?`, `Q`), on by default. Turned off, Ctrl+K and Escape still work (WCAG 2.1.4), and the focused map still zooms with `+` and `-`. The game has no zoom indicator and the atlas adds none; the map zooms with the wheel, a pinch, `+` and `-`, and the zoom buttons by the overview (section 6.19), so a pointer without a wheel or a switch can zoom too.

### 6.13 Quest panel and journal

Plan 05's quest panel takes the journal's elements and the tracker's, read from the game (`gameplay/gui_new/swf/journal/panel_journal_quests.redswf`, the world map movie for the tracker; Plan 05 Task 5 lists every element with its source and size). The atlas has one screen, so the panel is one journal column over the map at the top right, from 64 rem: the toggle is the tracker's title box, the panel opens under it, and with the panel closed the chosen quest is shown in the tracker's rows. The panel starts closed on a first visit at every width (owner, 2026-12-09: the journal matters less than the map), and its open state is saved in `atlas.questJournal`. Choosing a quest in the search opens it on that quest. Positions inside a part are from that part's top left.

- Group headers (journal 136): a box 564.65 × 65.45. The band 564.65 × 57 at (0, 4.65); the frame 565.75 × 57.9 at (0, 4.25); the accent bar 8 × 57.67 at (0, 4.3); the label 24 px `#a08968` at (26.15, 21.35); the closed arrow (18 × 14) at (527.75, 25.2), the open one at (527.75, 23.55); states of section 5.1; focus shows sprite 112 (573 × 65.5 at (−5.1, 0.5)). The atlas uses one Accordion with all groups initially open, and each header sits 12 px right of its rows.
- Quest rows (journal 119): the game's box is 573.75 × 91.2, 88.2 px apart, the first directly under its header; the atlas draws a compact row, see Compact rows below. The row gradient (187 × 80) at (17.2, 6.3), drawn twice on hover; the type bar 8 × 77 at (15.85, 8); the area crest at (28.2, 17.05); the title 24 px at (124.65, 13.65) in a 447.55 px field, coloured by the rule of section 2.2; the second line 22 px `#7f7f7f` at (124.65, 57.4); the level field (the game shows `data.area`, empty in the game's capture). Focus and selection show the journal pulse, sprite 112 as the row places it (565.19 × 88.82 at (12.6, 1.4)). The status markers and the tracked background show progress, which the atlas does not have. The row's Mark as done toggle ("Mark as done", named "Mark quest as done: <quest>") sits at the row's lower right, and the second line stops 160 px from the right edge, so a long title or context line never runs under it. Two journal quests with one title (Toussaint's "There Can Be Only One" and "Wine Wars: Belgaard": separate quests with their own IDs, objectives and progress) are numbered by their part in story order (`part`, docs/data-sources.md, Parts of one title) in their accessible names, "<title> (1)" for the first part and "(2)" (`quests.numbered`), and their second line says the part, "Part 1" or "Part 2" (`quests.part`), short enough for the 390 px row. Only a quest with `part` says "Part". In All regions, quests of one title from different regions are not parts: Kaer Morhen's "No Place Like Home" and Toussaint's are unrelated. Their accessible names take the region, "<title> (<region>)" (`quests.inRegion`), and their second line names the region as every row there does.
- Objectives (journal 185): a box 549.8 × 31.4, 38 px apart. The check frame (29 × 29) at (7.1, 0.45); the text 24 px `#a9a598` at (52.6, 1.4) in a 470.1 px field (height from textHeight as the game's code sets it); the hover background (187 × 36.05) at (−3.8, −3.4); the selection, a white double frame 525.57 × 42.71 at (0.95, −6.75), pulsing, the text `#ffffff`. The done and failed markers show progress and are not drawn.
- Detail header (journal 215, as `MC_MODULE_TextAreaLegend` places it): 563.05 × 109.96 at alpha 0.59; the crest at (13.2, 27.15); the title 25 px `#ffffff` at (87.95, 9.7) in a 471.05 px field; the location field stays empty.
- Difficulty field: the journal's text `panel_item_required_level` + " " + the quest's level (`journalQuestMenu.ws` line 622), 20 px under the title. The game colours it by the level's distance from the player's (`#d61010`, `#d68f29`, `#ffffff`, `#969696`, lines 599–602); the atlas has no player level and draws the middle case, `#ffffff`. A quest with no level above 1 shows none, as the game does (line 617).
- Description: 24 px `#a9a598`, leading 0, under the back button and above the objectives. The first journal entry, which opens the quest, is always shown; the later ones tell how it goes and wait for `quests.reveal` with the later stages, counted by `quests.hiddenEntries`. Scroll bar (journal 173): track `#384b5e`, 1.9 px, at 12 % (0.4 in the shape, 0.301 in the placement), thumb 24.1 × 50.35, ring `#392f28`, body `#4c3e35`. The panel uses the browser's thin scroll bar in those two colours.
- The panel itself: the map panel frame and fill (`frameMap`), 594 px wide, its rows 10 px inside. The frame sits above the scrollable rows. See section 9.2 for its stage placement. The journal's own columns (edge bitmaps at x 84.4, 656.85, 690.5, 1252.45, 1265.5 and 1827.45, the top line 568 px from x 88.9 at y 160.25) belong to the game's full-screen journal.
- Tracker over the map (worldmap 648), relative to the quest box's anchor (1874.1, 175.9): the title box is the map panel frame (616) 46.01 px tall, its top right corner at (+0.2, −0.6), as wide as the text plus 75; the title 24 px `#ffffff` right-aligned, ending 51.2 px left of the box's right edge, 10.55 px below its top; the quest pin icon (28 × 34.6, `#ffa900`) 38.2 px left of the right edge, 5.75 px down. The objective rows (644) 36 px apart, the first band's top right corner at (+0.15, +55.15): the band `#000000` at 0.749, 665.85 × 34; the text 23 px right-aligned, ending 50.9 px left of the band's right edge, 5.25 px down; the others at alpha 0.5 with `#dfdede` text and the objective pin (30 × 30) 33.65 px left of the right edge; the highlighted row with `#f0be38` text, the generic pin (27.4 × 27.4) 32.45 px left of the right edge and the track indicator (23.45 at 1.169, 27.41 × 27.41) 6.45 px right of the band's left edge. The track indicator is four `#ff9900` arcs, the same drawing as the journal's "tracked" marker. No track indicator on the quest box. The selected row shows the tracker's white selection (638), the band's size, with the map pulse. The atlas puts the tracker on the solid panel fill (`--w3-panel-solid`), so no map shows through its text, and lists under the quest's title the shown objectives not yet done, the same three as the journal's (`SHOWN_AHEAD`), or `quests.allDone`, then the text button Show all objectives (`quests.showAll`), which opens the quest in the journal. All rows read at full opacity on the solid fill.
- `quests.hidden` and `quests.reveal` use the atlas's text and buttons.

Compact rows (owner's critique, 2026-12-09: the game's 88 px rows showed six quests a screen). A row is 50 px (`h-12.5`): the type bar scaled to 42 px, the crest at 0.6, the title 20 px on the first line and the level, "Part N" and, with All regions, the region name 16 px on the second (`aria-description`, so the row's name stays its title). The row gradient is gone; hover fills the selection frame's box, which is 48 px tall here. The Mark as done toggle sits at the row's top right in its compact size.

Journal tools, above the groups: a filter field (`quests.filter`) that keeps the quests whose title has a word starting with each typed word, ignoring case and accents (the search's folding, `src/search/normalize.ts`); a switch Suggested order / A to Z (`quests.order`); a switch This region / All regions (`quests.scope`); and the Hide done check box. All regions asks for the other regions' quest indexes only when chosen, shows `quests.loading` meanwhile and `quests.loadFailed` with this region's list if they do not load; a quest of another region opens that region's page on it. The order, the scope and Hide done are saved in `atlas.journalView`; the filter text lives for the visit. Hide done is the journal's own: the legend's Hide found hides pins and no longer hides journal rows, so a done quest stays reachable for unmarking.

Journal order. Main quests follow the story: a quest comes after every quest its `after` names that is in the list, and among the quests free to come next the lowest suggested level goes first, then part, then the quest more listed quests start after (The Nilfgaardian Connection before the level-5 Ciri flashbacks it unlocks), then title. Quests that name each other as predecessors, directly or round a loop, are one unit: it is free to come next once every listed predecessor outside it is placed, it sorts at its members' lowest level, and its members follow one another by level. Skjall's Grave and Veni Vidi Vigo name each other, so they come together at level 28 with Child of the Elder Blood after them, not after Tedd Deireadh. Other types go by suggested level, then part, then title. A quest without a level sorts at the level of its nearest listed predecessor (the highest among those at one distance), else its nearest listed successor (the lowest), so a chain through it keeps its place. Part N of a title counts as following part N − 1, and a level found this way passes on to the quests linked to it, until none changes: "Kaer Morhen" takes The Beast of White Orchard's level from its successors, Lilac and Gooseberries takes it from "Kaer Morhen", and There Can Be Only One part 1 sorts with part 2, and the Skellige endgame behind "Final Preparations" with the quests before it. Where the chain leaves the region, the extract's `chainLevel`, the same rule over every region's quests (docs/data-sources.md, Chain level), stands in for the missing level: White Orchard lists Lilac and Gooseberries at level 3 and Kaer Morhen its prologue quest at level 3. A quest linked to none sorts last. A to Z sorts every group by title with the reader's collation.

Objectives. Each objective line has one done box, the game's check frame at its left with the atlas's tick when done; the second check box is gone. A text the quest repeats in later phases (the game writes a new objective for each phase) is one line, at its first place, and its box marks every copy. The lines read in play order, the order the quest graph activates the objectives (`playOrder`, docs/data-sources.md, Objective play order); the objectives the graph never reaches come after the reached ones in journal order, so a guess never pulls a late step into the three shown first, and a quest the graph says nothing about keeps the journal's order. Owner decision, 2026-12-10: the objectives the graph never reached (`orderUnknown`, docs/data-sources.md, Objective play order) are listed apart, after the ordered ones, under the heading "Order not known" (`quests.orderUnknown`, an `h3` in the group header's text style: 24 px uppercase muted, no frame) over a list of their own named by it, instead of falling where they sort; before, unreached main-path steps of In the Heart of the Woods, The Phantom of Eldberg and The Tufo Monster stood after "collect the reward". The reveal rule is unchanged: a flagged step is hidden like any other past the third not done, and the heading shows only when at least one flagged step is shown. A quest the graph reaches nothing of has no flagged step and no heading. The check boxes number on across both lists, so each keeps its own name for an agent. Until the reader reveals the later stages, the journal shows the objectives in play order up to the third one not marked done (`SHOWN_AHEAD`), repeats of a shown text included, and hides the rest behind `quests.reveal`; marking one done brings the next in. The journal's phases do not decide: a contract's first phase holds its kill, trophy and reward, and its second its first steps. The status line under an objective reads "Search this area", "A moving character, marked where they can be found", "Unlocks later in the quest", "Some places unlock later in the quest" or "Not marked on the map" (`quests.kind.*`, `quests.noPosition`).

Quest camera (`src/quests/quest-camera.ts`). Opening a quest from the journal fits the map to its shown objectives on the drawn floor (an indoor one at its entrance, an area with its radius), or its starts when no objective is marked, inside the part of the map no panel covers; a page opened on a quest does the same when the URL has no camera, as a quest chosen from another region in All regions opens it. Whether the page arrived without a camera is read on arrival, per region, since the map writes its first camera into the URL before the quests load; the fit runs once the region's map and quests are ready. Choosing an objective zooms to it, no closer than resolution 0.75 (`QUEST_CLOSEST_RESOLUTION`, close enough to tell the objective from the pins round it), and its markers take the pins' selection glow (section 7.2) until another line is chosen.

From 64 rem, the journal uses the full 594 px wherever it fits. At narrower panel widths, the journal caps the rows to the available space so objective text can wrap. The group header's arrow and label use right-side insets, the objective selection frame grows with the text, and below 64 rem the tracker body takes the column's width. The desktop tracker is 666 px wide with a 46 px title box. Its highlighted pin sits in a 28 px image, with the 27.4 px drawing at the left edge. The image's 4 px right inset leaves about 5 px after the drawing.

Hover. The journal toggle and tracker objectives lighten their fill. Group bands and titles brighten. Quest rows use the frame colour inside the selection frame's box (`--w3-sel-inset`, `--w3-sel-w`, `--w3-sel-h`), not across the full button, so the fill lines up with the header bands and the focus pulse, and fade in a second copy of the game gradient. Focus keeps the white selection pulse and accent outline. Actionable objectives retain the game’s hover background and brighten their text.

### 6.14 Quest type filter

Rows of the legend (section 6.5), one per quest type, with the type's accent bar (8 × 77) scaled to about 30 px tall and centred in the legend's icon box. Main quests, Secondary quests, Contracts and Treasure hunts are the visible captions in both the legend and journal. The legend toggles have their own accessible names, such as “Contract filter”, so an agent can choose the intended control. Each row's icon adds the type's letter box (section 12, Quest type mark), so the rows and the marks on the map pair without colour. A quest type with no quest in the region has no row, and a region with no quests has no Quests section; a row's badge reads done / total like the pin rows.

### 6.15 Pending, not-found and failure states

| State | Plan | Look |
|---|---|---|
| Region loading (`region.loading`) | Plan 03 | A paragraph 23 px `#b8aa98`, centred in the map area on `--w3-screen`. No spinner |
| Region not found (`region.notFound`) | Plan 03 | The message dialog's body without backdrop, title and message; the home link (`nav.home`) as the atlas's button |
| Region failed to load (`region.loadFailed`) | Plan 03 | The same without the link |
| No route (`notFound.message`) | Plan 01 | The same, with the home link |
| No map data (`home.noData`) | Plan 03 | The same |

Not prototyped; composed from prototyped elements.

### 6.16 World view

The start page is the game's world view: the universe layer of the map menu (`panel_worldmap.redswf`, `UniverseMapContainer` 781), which the player reaches by zooming out of a hub map. docs/data-sources.md, World view, lists its sources and the file `tools/extract/world-view.ts` writes. Boxes below are stage px of the container.

- Stage, fitted. Nothing on the world view scrolls sideways at any width (owner's ruling of 2026-12-09, "there is horizontal scroll on smaller screens"): the frame hides its sideways overflow and scrolls only up and down, and only in a window too short for 44 px hubs (below). One stage px is `--u` CSS px, the largest scale at which every hub icon and every label lies inside the window less a 10 px gutter on each side (`GUTTER`), and the icons, with 24 stage px below for their shadows (`ROOM`), inside its height less 72 px at the top for the title and the hint (`HINT_ROOM`), which is also their room above. `--u` is never under 44 px (`TARGET`, 2.75 rem) over the smallest side of a hub's link (Hub, below): 143.3 stage px in build 5.0, so 0.307. Where the height fit is smaller, the stage keeps 0.307 and the frame scrolls: 38 px at 740 × 360 and 800 × 360, 8 px at 844 × 390; from 1024 × 500 (0.397) nothing scrolls. The width fit always wins, so nothing scrolls sideways; on the desktop layout it never falls under 0.307 (0.55 at 640 px). The icons and labels scale together; a label's type is its 26 stage px, but never under 14 px (`LABEL_MIN`, 0.875 rem), the readable minimum. A label measures its own text: its width per px of type (`useLabelWidths`, a `ResizeObserver` on each label, so the arrival of the web font measures again), so the fit follows the text of any language, not the text field's box, which is up to 282 stage px wider than the text (Novigrad's). Before the first measurement a label counts 0.45 em a letter (`LETTER`). The width fit is taken about the middle of the icons and labels at their 26 px size; a label's reach from that middle is `a·u + w·f` stage-px terms, with `a` the distance of its fixed end plus 8 stage px for the shadow (`LABEL_SHADOW`), `w` its width per px and `f` = max(26 `u`, 14 px), so `--u` is one CSS `min()` of the height fit (raised to the 44 px floor by a `max()`), each icon's fit, and per label `half / (a + 26w)` and `(half − 14w px) / a`, with `half` = 50cqw − 10 px. The stage is then placed, in CSS, with the painting's middle at the frame's middle, so its darkened edges stay as far out of sight as they can on every side; a `clamp()` moves it off only as far as needed to keep every icon and label inside the gutter and under the hint, and its lower bound, the left or top edge, wins. In build 5.0 the labels reach past the icons only on the right, where "The Duchy of Toussaint" ends 168 stage px past the icons. The old 64 px of room let it leave the stage, and the stage scroll sideways, wherever the stage was bound by the window's width: below 660 px, and in any window narrower than 0.92 of its height, such as 768 × 1024. Measured, the labels are 14.4 px at 640 × 900 (`sm`), width-bound, and 23.6 px at 1920 × 1080 (23.1 px while the 24 px of room above the icons came on top of the hint's 48). The game instead keeps its 1920 × 1080 frame and pans to the current hub; the atlas has no current hub. Pan by drag was not added: the whole map fits at every width, so there is nothing to pan to, and dragging would compete with the page's own vertical scroll on a phone.
- Phone (below `sm`, 40 rem). Labels at 14 px no longer fit beside the icons below 640 px, so the map shows the icons alone, fitted to the window's width (its height from the icons' aspect, at most 75 % of the window's height) and never scrolling, and the "All regions" list (`home.allRegions`) under it names every region as text buttons: the hubs top to bottom, each with its camera, then the regions without one. The page scrolls as one, so the list ends with the attribution (section 6.3). The map's own hub links stay for the pointer but are hidden from assistive technology and out of the tab order, so the agent bridge and a screen reader see each region once. The smallest side of a hub's link is 51.6 px at 360 × 640 and 360 × 740 and 56.1 px at 390 × 844, over the 44 px touch target. The earlier phone map scrolled sideways with labels kept at 1 rem, and is gone with its scroll cue. With completion files each region's button has its completion meter under it, outside the link, so the link's name stays the region's (section 6.21); the "Other regions" buttons on the desktop layout carry the same meter.
- Title and hint (2026-12-10, replacing the "No introduction" ruling below after the fable critique found a first visit gave no idea what the site is). "The Witcher 3 Atlas" (`app.title`) in the header type, then "An interactive map of The Witcher 3, read from the game's own files. Choose a region to open its map." (`home.intro`) as a hint label, centred at the top, 10 px down. The stage keeps the 72 px under it free, so no hub or label sits under them; on a phone they are the lines above the map. When the data has completion files, a third line under the hint is the whole game's completion meter, "Whole game 200 / 2,616 · 7%" (section 6.21), 18 rem wide at most, and the room is 100 px (`COMPLETION_ROOM`, 6.25 rem) instead of 72 (`HINT_ROOM`, kept for data without the files). The extra 28 px cost, measured on the real data of 2026-12-10 against the same build at 72 px: scroll 150 px instead of 122 at 740 × 360 and 800 × 360, 120 instead of 92 at 844 × 390, 10 instead of 0 at 1024 × 500; labels 21.0 px instead of 21.6 at 1920 × 1080. (The 38 and 8 px of scroll in the Stage item predate the search header above the frame.)
- Search. The region page's search field (section 6.4) heads the world view too, at the top left with the region page's 10 px gutter and 330 px width (on a phone, the window's width less the gutters), so every region can be searched before one is opened (2026-12-10, M3 of the Fable critique). It sits in the page's flow above the painting, not over it: a field over the stage would cover hubs in short, wide windows, where the stage reaches the top. Its results lie over the painting. The "Other regions" list sits under it, and the title and hint keep clear of it from `sm`.
- Backdrop. The painting (2307 × 1517) and the darkened edges (2330 × 1547) at their places round the hubs, clipped to the stage's frame, the painting's middle at the frame's middle (Stage, above). At 1920 × 1080, 1440 × 900, 1280 × 800, 1024 × 768 and 768 × 1024 it covers the window to every edge: no column at either edge is black (luminance ≤ 12) at 30, 50 or 70 % of the height. The first fitted version centred the stage on the hubs and their labels, which Toussaint's long label pulls 85 stage px right of the hubs' middle, and left a black band of 33–59 px at the right edge at 1920 × 1080 and of about 20 px at 1440 × 900 and 1280 × 800 (the 2026-12-09 review). Only where the fit makes the painting narrower than the window, a short, wide window (1280 × 600: 1,117 px; 1024 × 500: 916 px; 844 × 390 at the 44 px floor: 708 px), does its darkened edge show on both sides alike, fading into the page background, `--w3-screen`. The painting is the one element written as a lossy WebP (docs/data-sources.md, Art files); it is not a fidelity target, as it is under every hub and a photograph-like painting.
- Hub. A link per hub, named by its label, in the tab order top to bottom. The game's hit area is the hub's transparent 88 × 92 rectangle (`mcCenterPosition`); the atlas's is the icon's `inactive` box (175 × 157 px; Skellige 178 × 159, Kaer Morhen 175 × 170), shadow included, and the label's box, which is inside the link, so the shield and its name are one target with one hover state. The icon boxes overlap their neighbours' shadow padding (Novigrad's bottom 18.1 stage px lies under Velen's box; Velen's and Vizima's corners and White Orchard's and Vizima's sides overlap too), so the link is the box cut at the middle of each overlap, across its shorter side (`hitBoxes`): Novigrad and Velen at y 17.8, Velen and Vizima at x 91.3, Vizima and White Orchard at x 234.6. No link then covers another, and each shield stays wholly inside its own (the shields' opaque parts are about 96 × 100 stage px, about 40 stage px in from the box's left and right). The icon is drawn over its link's box and takes no pointer, so the link alone takes the tap. The label's text takes no pointer either: its glyphs reach above its line box, over White Orchard's link in Vizima's case, so its box takes its taps. Every link's smaller side is at least 44 px at every size checked, and a tap 2 px inside each edge and corner, and on its label, lands on its own link (section 10).
- Hover, in CSS. Only the resting `inactive` icon ships; the extractor no longer writes the `active` frame (owner's ruling of 2026-12-09: "it can be done with CSS"). The game's `active` frame is the `inactive` one without its colour multiply of 179/256 (Kaer Morhen 172/256), so under the pointer, with keyboard focus and while its card is open, the icon takes `brightness(1.43)` (256/179), a soft glow `drop-shadow(0 0 10u)` in `--w3-accent` (`#ff9900`, the game's pin glow and track indicator), and `scale: 1.05`; the label turns from `--w3-text-label` to `--w3-text-title` (`#ffffff`). Each eases over 150 ms (section 8), in `src/ui/world-view.css`. The brightness also lifts the baked drop shadow, `#161210` to about `#1f1a17`, which no one sees under the glow. Focus adds the atlas's focus outline (section 12) round the icon and its label together: the label hangs outside the link's box, so the ring is a pseudo-element spanning both, sized from the label's measured width. Dropping the hover pictures saves 544,656 bytes per build 5.0 extraction (21 SVG files, seven hubs at three ratios), and 1,467 bytes of the world view's index.
- Region card. Pausing on a hub, with the pointer or keyboard focus, opens a card beside it after 350 ms and closes it 300 ms after the pointer leaves the hub and the card (the cluster card's delays, section 8); Escape closes it and leaves focus on the hub. It is UI SDK's Hover Card, one per hub, named "<hub> summary" (`home.card.label`); the agent bridge lists it under the hub's name with `setOpen`, and its text once open. The card is the game's map tooltip (section 6.8) at 288 px wide: the hub's name on the title band, a line "Shares its map with …" (`home.card.shared`) when another hub opens the same region (Novigrad and Velen), then Places and Quests: the region's map pins and journal quests, as the extractor counted them into the world view file (`totals`, docs/data-sources.md, World view), so the card needs no request. The region's files load only to count what is found, and only once something is: its pin and container IDs start with the region's ID, so a found pin or container in it loads its features and notable containers; a quest's ID names no region, so any found quest loads the quest index of each region whose card opens. A first-time visitor's start page fetches the world view file alone: a pointer over each hub and Tab through every hub fetched 3,889,541 bytes of region files in build 5.0 before the totals (24 files, Velen and Novigrad 1.76 MB) and fetches none after; with one White Orchard pin found, the same sweep fetches its manifest, features and notable containers, 100,123 bytes. A world view file without totals, from an older extraction, counts from the region's files as before. A count with any found shows "n of m found" (`progress.foundDescription`) by the region page's rule, a pin of a notable container found with its container (`src/data/region-summary.ts`); otherwise the total. It is placed against the hub's link, icon and label together, so it never covers them, 12 px off; of right, left, below and above, it takes the first side where it fits 10 px inside the window and covers the least of the other hubs (`cardSide`, with the card's height measured at 1440 × 900, 7.75 rem, 11 rem with the shared line on two lines). Novigrad's card goes above it at 1440 × 900 and Velen's to its left at 1280 × 800, where both first covered White Orchard and Vizima. The card holds no control and takes no pointer (`pointer-events: none`, as the pin-name tooltip), so a pointer moving on to the next hub reaches it through the card, and opening one hub's card closes the last at once (one open card, held by the page). A visually hidden status line repeats the open card ("Novigrad: places 833, quests 185", `home.card.announcement`), so a screen reader hears the counts without entering the card. Not on a phone, where a tap opens the region. In build 5.0: Kaer Morhen 63 places and 18 quests, White Orchard 125 and 15, Velen and Novigrad 833 and 185, Skellige 488 and 87, Toussaint 301 and 82. With completion files (2026-12-10, section 6.21) the card counts from them instead of the region files: Places is the sum of the pin groups of section 6.21 (General, Exploration, Buffs, Other, the hidden category), Quests the quest-type groups, both "n of m found" once one is found, and a third row is the region's completion meter, named "Completion of <hub>" (`completion.regionMeter`); the status line adds it ("Velen: places 833, quests 185, completion 140 / 1,209 · 11%", `home.card.announcementCompletion`). The start page then fetches no region file at all, found marks or not: the keys file loads once, the first time progress holds a found mark. The completion row makes the card 2.5 rem taller (`CARD_COMPLETION`; White Orchard's card measured 10.24 rem at 1440 × 900 on the real data).
- Camera. A hub the game opens at a set place carries that place as the region page's camera (`camera` in the file, metres and metres per pixel, as the URL). `mapMenu.ws` `GetAreaDefaultPosition` gives `AN_NMLandNovigrad` (−150, 450) and `AN_Velen` (−300, −100) in map units; `HubMap.as` `CenterOnPosition` sets the map container to them, where x is −x_world · k and y is y_world · k with k = 2 · texture size / world size, so x_world = −x · W / 2T and y_world = y · W / 2T. The map opens at its largest zoom (`ReinitializeMap`, `setActualScale(maxZoom)`), so the resolution is (W / 2T) / maxZoom. With the novigrad row of `minimap_settings.csv` (W 8625, T 1024, maxzoom 8.6) that is Velen (1263.4, −421.1) and Novigrad (631.7, 1895.1), both at 0.49 m/px. The other hubs open at the map's middle, as the game opens them, and have no camera.
- Label. The game's text, `map_location_<hub>` upper-cased (`UniverseArea.as` sets `tfLabel` from it), else the area's `localisationName`, else the region's name, 26 px `--w3-text-label` upper case in `$NormalFont`, at the text field's box inside its 2 px gutter, left or right aligned as the field is. Its shadow is the game's drop shadow at angle 0: 1 px to the right, blur 8 in three passes (σ² = 3 · (8² − 1) / 12, σ 3.97, a CSS blur radius of 2σ, 7.94 px), strength 2.5 drawn as three shadows, `#161210` (`--w3-world-shadow`).
- Hubs the build lacks. A hub whose world has no data is left out, as the game hides Toussaint without the expansion (`ShowToussaint(false)`). A region with no hub (Island of Mist, Spiral) and every region when the build has no world view are links of their own: the "Other regions" list of text buttons at the top left, 10 px down, 10 px in and 60 px in from 64 rem, under its caption (`home.otherRegions`, a hint label), first in the tab order as it is first on the screen. Its caption shares the hint's line; it sat 60 px down from 64 rem before, 50 px under the hint, on no shared line; without the world view the start page is the list of regions as before. The start page shows nothing until it knows which of the two it shows, so neither flashes.
- Other regions note. Under the "Other regions" caption, "Not on the world map: the game reaches them only through the story." (`home.otherRegionsNote`) in the sub colour says why those regions are apart.
- Back control. `WorldViewLink` (`src/ui/WorldViewLink.tsx`) links to `/`. The game's World Map button (`mcWorldMapButton`, frame 616, bound to Space, at the bottom right) became, by the owner's request of 2026-12-09, a back button: a 48 px square in the panel frame with a left arrow, named and titled "World Map", with no key. Under the pointer the panel takes the row's hover fill and the arrow brightens, an eased colour change. On `/design` as `shell/world-link/rest`.
- On the region page. The back control sits at the start of the region header, 5 px before the region menu (section 6.7), at (60, 7) on desktop, so its left edge lines up with the search field and the legend; below 64 rem the same row is the top row over the map (section 9.4).

The game's tooltip (the area's description and suggested level), the player and quest markers, and the crosshair are left out: they are the game's run-time state. The region card above is the atlas's own, from what the atlas ships.

### 6.17 Indoor maps

Indoor maps draw the plans in place on the map, as a street map draws a building's floors. The check box row "Indoor maps" (the shortcut list's check box row, section 6.11) turns them on; the choice is stored. On by default since 2026-12-09, as a street map shows indoor maps. Turned off, zoom alone draws no plan, but a plan chosen by Go inside or by a floor in the URL is still drawn, so going inside never changes the stored choice.

**Go inside.** Every way into an interior goes inside on the map: the card's Go inside, a click or tap on an entrance pin, Enter on the map with an entrance selected, and an entrance or indoor place chosen in search. It writes the floor to the URL (with the place as the selection, in one history entry it replaces) and, a frame after the write so the place's card is laid out, fits the plan into the part of the map no panel covers. Each panel that floats over the map names the side it covers (`data-map-cover`): the search box and the legend the left, the journal while open and the overview the right, the card and the notice bar the bottom; below 64 rem the top row the top, the bottom sheet at the height it rests at the bottom, and the side panel is beside the map, not over it. A covered side is padded by the panel's reach plus 16 px (`PANEL_GUTTER`), any side by at least 80 px (`EDGE_PADDING`); an axis with less than 96 px left open (`LEAST_OPEN`, about a house at the finest zoom) ignores its panels, so a narrow desktop with the journal open centres across instead of fitting a sliver. The zoom is the finest of the view's zoom levels that shows the plan whole in that part, never coarser than the plan's draw limit (1.5 or 0.5; a plan too big at that limit shows its middle there), and the level picker shows that floor pressed. With indoor maps off, the interior gone inside stays drawn until the user leaves it (a pan off it) or chooses a place elsewhere, on the map or in search; the stored choice does not change. The card's Go inside leaves once the user has gone into the place's plan and its level is the one drawn; a plan drawn by zoom alone keeps the button, which still fits it. A town cave draws because it is chosen. There is no dialog and no hover preview: the 2026-12-08 footprint squares and floor preview read as boxes over the map on every hover, and the owner asked for the street-map way.

**A plan follows its selection.** Ruling: a plan drawn because a selection chose it hides when that selection ends — Close, Escape, a click on the empty map, or choosing a place outside the plan (another pin, a quest start) — while a plan the player opened on purpose stays until they leave it — the card's Go inside, Enter on the map, or a level chosen in the picker or with `[` and `]` — because they asked for it. The reason: the 2026-12-10 owner report, a selected cave entrance drew its plan and, deselected, the plan stayed ("when I deselect cave the indoor map should hide"); the floor in the URL outlived the selection that had written it. The cost if wrong: a player who reads the plan after a click on a pin and meant to keep it has to press Go inside or a level button first; the other way round, every plan clicked into stays on the map until a pan.

How it is kept. The history entry's state says who wrote the URL's floor (`floorBy`): "selection" when a click on an entrance or an indoor pin, a search result, `N` or a card list chose it, nothing when the player did, a link included. A selection that ends with `floorBy` "selection" drops `floor` in the same write, which replaces the entry as every clearing does (section 6.12), and writes the dropped floor as `hiddenFloor`. Clearing the floor alone is not enough: with indoor maps on, the zoom draws a cave or a house wherever the view is over it, and Go inside has just fitted the view over the plan. A plan in `hiddenFloor` is therefore left out of every draw, focus and picker unless the floor chooses it, until the view leaves it: at a move's end, when the view's resolution is past the plan's draw limit (1.5 for a cave, 0.5 for a building) or the plan no longer holds the view (its box holds the view's centre or reaches the middle of the open part of the map, the focus rule under Levels on the map), `hiddenFloor` is dropped and the plan is drawn by zoom again, so panning to another plan or zooming out and in shows it. Choosing a place with a floor, Go inside and the picker drop `hiddenFloor` too. Choosing a pin inside the plan the player opened keeps the plan the player's. Back follows the entries: the entry the choice pushed still names its floor, so Back from a later choice returns to the selection with its plan, while Back from a cleared selection that was the first choice returns to the view before it, with no plan, as it returns the camera the choice moved. Cost if the dismissal is wrong: a player who zooms out and straight back in sees the plan return, though they dismissed it; and a plan too small to hold the centre of a moved view returns on the move's end.

**When a plan is drawn.** A cave from 1.5 m per screen pixel in (`CAVE_MAX_RESOLUTION`), a building from 0.5 (`BUILDING_MAX_RESOLUTION`). At 1.5 a 90 m cave such as the werewolf lair is 60 screen px, large enough to read its passages. A house's picture is about 8 m: at 0.5 it is 16 px, and further out it is only a speck over the artwork. The map's closest zoom is a quarter of the finest tile resolution (section 9.5), at or past the plans' own pixels in every region, so both thresholds are reachable and a plan can be read at its native size; the artwork upscales. A building's picture is drawn at 0.85 opacity, so the land around and above still shows through. A cave, or any plan that is not a building, is drawn opaque. The cave in focus is drawn over a shade: its own silhouette, blurred by 16 m (`SHADE_METRES`, the canvas at most 256 px, `SHADE_MAX_PIXELS`), drawn over itself three times (`SHADE_PASSES`) and filled black at 0.7 (`SHADE_OPACITY`). A 16 m blur alone thins out round a 5 m passage until the halo cannot be seen; each pass gains the faint edge back (alpha a becomes 1 − (1 − a)², so 0.12 becomes 0.64 after three), while the opacity still caps the darkest point. The ground over the level in focus dims around its passages, and the land far from it keeps its look. The first version shaded every drawn cave by 6 m: at 1.5 m per pixel that is a 4 px halo nobody saw, and the shades of every cave in view cost about 13 ms a frame at 4× CPU throttle inside the Novigrad sewers. One plan's shade bounds the cost, and the plan in focus is the subject; the halo is limited by its width, not its strength, so it got wider rather than darker. Measured after the change at 4× throttle: Novigrad at res 0.183 30.6 ms mean (the sewers are no longer drawn there unless chosen), 41.4 ms with its sewer chosen (55.5 before), the salt mine at res 0.366 28.9 ms.

**Caves under a settlement.** A cave whose picture box holds the centres of at least three building plans' pictures (`SETTLEMENT_BUILDINGS`), at least one per 20,000 m² of the box (`SETTLEMENT_SQUARE_METRES`), lies under a settlement, such as the Novigrad sewers or Beauclair's catacombs. Zoom alone does not draw it: a street map never draws the underground over the surface unless asked. It is drawn only when chosen, that is when the URL's floor is in it: from a link, an indoor pin or one of its entrances chosen on the map or in search, or a level picked. Choosing an entrance writes the floor it leads to, so a town cave without indoor pins draws too. Until then a click on the street above it clears the selection. One rule in `src/interiors/overlay.ts` decides "drawn": `hiddenUnderTown` picks which levels the overlay is handed, and the overlay applies the zoom limits per frame. A chosen settlement cave keeps the focus while the view's centre is in its box, even over the houses above it, or zooming past 0.5 would hand the focus to a house and drop the cave's floor (the chosen plan's rule, under Levels on the map). Zooming out past 1.5 or panning off it drops the floor, and the streets come back. In the real data (build 5.0.0.1145604) that is 22 of 332 caves: Velen 13 of 136 (the Novigrad sewers, vaults and prison caves, the bathhouse, the Brickmakers' village cave), Skellige 5 of 78 (Kaer Trolde's two, the impossible tower, the bear cave, Wet Belly's underwater cave), Toussaint 2 of 99 (the catacombs with 60 houses in their box, q703's mandrake interior), Kaer Morhen's keep and White Orchard's well cave. The density clause leaves out only the Byways salt mine: four houses in a box of 154,000 m², about one per 38,000 m², where the sparsest settlement cave, Kaer Trolde's, has about one per 10,000 m². It lies under fields and reads well drawn by zoom.

**Draw order.** Caves are drawn first, then buildings, then the plan in focus over both (z-index 1, 2 and 3; the shade at 0), so no house hides under an opaque cave and the focused cave wins where two caves overlap. Within one kind, higher pieces are drawn over lower ones.

**Levels on the map.** Each plan shows one level: the plan the URL's floor is in shows that floor's level, every other plan its lowest. The plan in focus is the chosen plan while its box holds the view's centre or reaches the middle half of the part of the map no panel covers, where Go inside puts it, so closing the card that pushed the plan up keeps it in focus; otherwise the one under the view's centre, the smallest when several overlap, so a house inside a cave's box wins. The chosen plan keeps its level out of focus, so a selected pin's level is drawn wherever the view is. Beside the plan in focus, 12 px (`PLAN_PANEL_GAP`) from its picture and centred on it, a map panel names the plan and holds its vertical level picker, the only floor control. Of the four sides it takes the one whose spot covers the fewest pins, right, left, below and above winning ties in that order, so it does not hide the plan's own signpost; each spot is held inside the part of the map no panel covers by the same gap, and a spot that the hold pushes onto the plan is taken last. The side is chosen only while the map rests, so the panel follows the plan without hopping during a drag. The 2026-12-09 review found the picker at the stage's left edge, far from the plan and in no way tied to it. **Plan names.** The data names no interior and links almost no entrance to its plan, so a plan takes the name of the nearest signpost or harbour within 150 m (`PLAN_NAME_METRES`) of its picture's middle, in the header type, as "Near Tretogor Gate": the signpost names the area, not the house, so a Novigrad house does not claim to be the gate; about 86 % of Velen's plans have one on the build of 2026-12-09. Only the plan in focus is named: neighbouring plans of one village would each repeat the village's name. A plan with no place within reach is not named. **Level picker.** one square button per level with a picture, highest first, 40 px on a desktop and 48 px below 64 rem, a touch target. Each shows the level's number formatted for the language after a glyph in the accent: a down arrow for underground, a bar for the ground floor or entrance level, an up arrow for upstairs; a floor whose place the data cannot tell has the number alone, its words in the accessible name. The one drawn is pressed, with the map selection frame. Its accessible name and title are the floor in words, such as "Floor 2 (upstairs)". A plan of one level shows no picker: its one button chose nothing, and the name now says the map shows an inside; with neither a name nor two levels there is no panel. `[` and `]` step the levels of the plan in focus.

**Level numbers and places.** A level's number counts the plan's floors lowest first, those without a picture included, so a plan whose second floor has no picture numbers its next level 3, on the badge, in the card and in the picker. Where a floor lies comes from heights, not the stored kind. The ground height at a plan is its lowest entrance's: an entrance pin stands on the outdoor threshold, and one linked to the plan wins over one only near it. A building without an entrance takes its own position, which the game places on the ground floor (789 of the real data's 1,009 buildings without an entrance have it within a metre of their lowest floor's bottom). A floor whose top lies more than 2 m under the ground height (`GROUND_TOLERANCE_METRES`) is underground; the lowest other floor is the ground floor; those above it are upstairs. The 2 m are a cellar's ceiling against a floor's own slack: the q301 house's cellar (top 0.3 m, ground 2.9 m), the witch hunters' prison's (2.5 against 4.7) and Uldaryk's house's in Skellige (54.8 against 58.8) are underground, while the small Velen houses whose position sits near the roof, 0.9 to 1.8 m over their one floor's top, keep that floor as their ground floor. A building whose every floor lies under its position, with no entrance, was placed by its roof, so its lowest floor is the ground floor. A cave's position is its lowest floor's bottom, which says nothing, so a cave without an entrance falls back to its picture names: one with a word for an underground space (cave, cellar, sewer, crypt, dungeon, tomb, catacomb, grave, vault, mine, pit, tunnel, burrow, barrow and the like, `UNDERGROUND_WORDS`) is underground, any other has no place: the Von Everec mansion's rooms, Olgierd's mansion, Corvo Bianco and the Trastamara mansion read "Floor 1", where the kind alone said underground. The words: "Floor N (underground)"; for a building "(ground floor)" and "(upstairs)"; for a cave, which has neither, "(entrance level)" and "(above the entrance)"; "Floor N" when the place is unknown. Against the kind rule, 347 of the real data's 1,737 floor labels change (build 5.0.0.1145604): 231 underground to no place, 100 cave levels at their entrance's height to entrance level, 9 cave levels above the entrance to above it, 3 cellars from ground floor to underground and the 3 floors over them to ground floor, 1 house floor from ground floor to upstairs.

**The whole plan.** A plan is all the pieces of one interior. The game cuts a cave into separately triggered pieces, each its own interior. The atlas joins entity-kind pieces that share their layer and picture name stem (the name without its trailing number) and whose picture boxes lie within 10 m of each other (`GROUP_GAP_METRES`). A component-kind building is already one plan. The levels come from the extractor (below). For data without them, the fallback rule stacks two floors when the smaller footprint lies at least half inside the larger (`STACKED_SHARE` 0.5) and the larger is at most 3 times its area (`STACKED_AREA_RATIO`). A floor the game has no picture of (57 multi-floor interiors on real data, 9 of them with no picture at all) cannot be drawn: the map draws its nearest pictured level, and its pins show with their badge. A plan with no picture at all gets no picker.

**The URL.** `floor` is the level drawn on the map. A link or a reload with `floor` flies to its plan and shows that level; a floor without a picture shows its nearest pictured level (the lower on a tie), and the URL keeps the floor. A pan off the plan drops `floor` from the URL, so the URL never names a plan the map does not show, unless the floor's plan is the selected pin's: the floor stays while the pin is selected. The fly's own `moveend` is its landing and keeps the floor, whether or not the plan in focus changed, so a fly that lands where nothing is drawn does not keep a stale floor on the next pan. Turning indoor maps off removes `floor` from the URL first, so the map goes back to the surface.

**Big pictures.** Each picture is a feature whose geometry is the picture's rectangle, so the source finds a big cave by its whole extent. OpenLayers also drops a picture whose anchor lies outside the view grown by the layer's `renderBuffer`, so the buffer is the farthest corner of the largest picture in pixels at the closest zoom.

**The level rule.** The extractor gives every floor of a plan its level from the pictures' drawn pixels; the trigger boxes are too loose to tell storeys from neighbours. Two pieces are compared on a 0.5 m world grid (`SAMPLE_METRES`); a pixel counts as drawn above alpha 16. Overlap is the share of the smaller piece's drawn points that the other also draws; difference is the mean channel difference out of 255 where both draw.

| Kind | Stacked when |
|---|---|
| Building (component kind) | Height ranges overlap by at most 1 m, and overlap is at least 0.2: an attic may cover a third of the floor below |
| Cave (entity kind) | Overlap at least 0.4, and either difference at least 25, or the height ranges overlap by at most 1 m with overlap at least 0.8 and difference at least 12 |

A cave's pieces repeat a stretch of their neighbour's border at overlapping heights, drawn the same; they differ where one passage runs over another. The second cave clause keeps the storeys of entity-kind buildings, such as Oriana's house, that are drawn alike. A piece's level is the length of the longest chain of stacked pieces below it, lowest first. Against the earlier box rule, 44 of 279 plans of two or more pieces change their level count over all regions; q111's cave becomes one level, the noonwraith tower keeps its six storeys. A difference of 25 for all kinds would merge house storeys and change 79 plans.

**Joined level pictures.** For a level of two or more pieces at yaw 0 and one scale, the extractor writes one lossless WebP: the pieces at their nearest whole pixel, lowest first, then each piece's fill again with its alpha times clamp(5 (r + g + b) / 255 − 1), which drops the dark outline. It is a fill filter baked once, so the map shows the cave without seams and without a filter at run time. Turned pieces, which only buildings have, are drawn as they are.

**Indoor pins.** The extractor gives a pin that stands inside a plan the floor it stands on, and a quest location the same floor by the same rule (`locateOnPicture`): inside the footprint and height range and, for a floor with a picture, within 1 m of a drawn pixel of it, which drops pins in the loose box around a cave; a floor without a picture counts by its box. The height range reaches 0.12 m below the floor's bottom, where objects standing on it sit (docs/data-sources.md, Indoor pins). Where several floors qualify the floor nearest in height wins, then the narrowest height range. An entrance stands on the threshold and gets no floor, and neither does a fast-travel pin (`RoadSign`, `Harbor`), which is outdoors by design even when a floor's box holds it. Herbs and containers take their floor by the same rule.

On the map a pin with a floor shows only while its plan is drawn at the pin's level; a pin without a floor always shows. The level badge (section 12) shows only when the pin's floor is not the one drawn at its spot, and its arrow points from the floor drawn to the pin's: on a drawn plan, for a floor without a picture, which the map never draws, down when its number is below the drawn level's, up when above; on a plan not drawn (zoomed out, or indoor maps off), the surface is what the map shows, so a ground floor or a floor of unknown place has no badge, an underground floor points down and an upstairs one up. No badge is ever a number without an arrow. The pin's name tooltip and its card say the floor in words. The selected pin always shows, with its badge when another level is drawn, so a pin whose card is open never vanishes; a Gwent player whose own pin its merchant's stands in for selects the merchant's pin, which then stays the same way. Quest markers obey the same rule: a marker on a floor not drawn is hidden, but a marker of the chosen quest stays, with the level badge right of its centre (an area's at its circle's centre). Hidden pins leave the clusters, so a cluster never counts a pin it does not draw. Choosing an indoor pin on the map writes its floor to the URL with indoor maps on, so the map draws its level, and the view moves to the pin; chosen in search, it goes inside. The shortcut list's dialog stops `[` and `]` as it stops the other map keys.

Hover. A level button lightens to the row hover fill and brightens its number, as a legend row does. The check box row brightens its label and its check box together.

Not prototyped; composed from prototyped elements.

### 6.18 Manual progress

The feature card, each cluster member, and each quest and objective row use the same game checkbox as Hide found. The quest detail repeats its quest's checkbox. An objective line that stands for repeated objectives (section 6.13, Objectives) marks them together, and **M** on it does the same. **M** toggles the focused objective, the selected place, the chosen quest start or the selected quest, in that order. A checked box reads Found on a place and Done on a quest, so its state is in its text. The keyboard guide and desktop hint bar list the shortcut; the hint bar reads "Mark as done" while a quest or an objective is the target, since quests are done, not found, "Unmark" while the selected place is already found, and "Mark as found" otherwise.

`atlas.progress` is stored through the progress atom and the browser key-value store. Version 1 stores a sparse `entries` record keyed by `feature:<FeatureId>`, `container:<ContainerId>`, `quest:<QuestId>` or `objective:<ObjectiveId>`. Herb points and merchants use the feature namespace. Herb IDs depend on the extractor's rounded coordinates, so a placement or rounding change can change their IDs. A merchant's phases share its base ID. A container and its linked map pins use the container ID. Quest objectives use the journal/entry ID pair and keep progress independently of their quest. Missing entries have no evidence.

Each record can hold a `manual` observation with `source: "manual"` and state `found`, plus a `save` observation with `source: "save"` and state `known`, `discovered`, `disabled`, `active` or `completed`. On 2026-12-09 the owner ruled that unmarking removes the manual observation, exposes any save observation, and drops an entry with no evidence left. Legacy `not-found` marks are discarded when read. Of the save states, discovered and completed count as found. The atlas stores both observations independently so future save-folder support can update its own evidence.

Current-version data is decoded entry by entry. Unreadable entries stay in storage through edits and import. A newer version is read-only and can be exported as stored. Its compatible entries still show on the map. When the stored record is damaged, Export downloads the original data and the notice offers Reset progress to start over. An origin-wide Web Lock serialises each read and edit, and storage events refresh the other open tabs. Browsers that lack the lock expose progress read-only.

The settings dialog exports the version and entries. Its `atlasBuild` joins the game build to the sorted content-hashed region manifest names. Import accepts JSON up to 4 MiB and checks IDs against the current atlas across regions, including the full catalogue. It reports a different build and gives the number of skipped IDs with up to ten examples. Merge takes incoming observations for the sources present in the file and preserves the rest. Replace keeps the validated imported entries. Confirming Reset replaces the stored record with an empty current-version record, including entries the atlas could not read.

### 6.19 Region overview

The inset and its toggle share the bottom-right map corner. The overview uses the map panel frame and the region layer's existing level-zero tiles. It contains the region bounds and keeps the same region art when a floor is drawn on the main map. The light rectangle marks the current camera's extent, clipped at the inset edges, and updates on each rendered pan or zoom frame.

A click centres the main view at the clicked point and preserves its zoom. A drag of 4 CSS px or more pans, retaining the grab point when the drag starts inside the rectangle. Touch uses the same interaction. Activating the inset with the keyboard or the UI SDK bridge centres on the region. The Show overview toggle saves an explicit preference in `atlas.overview`. With no preference, the inset shows from 64 rem, the desktop layout, and hides below it, where the panels share the small screen. Its frame follows the region's aspect ratio and fits within 13 × 8.5 rem on desktop, above the key hints. While it is visible, the journal gives it vertical clearance. Below 64 rem, upright, it sits above the bottom sheet's peek; its toggle is 44 px on a touch screen.

Between the inset and its toggle sit Zoom out and Zoom in (`overview.zoomOut`, `overview.zoomIn`), two buttons in one map panel frame, each as large as the toggle (36 px wide, 48 px tall from 64 rem, 36 px below, 44 px on a touch screen), with lucide's minus and plus in the muted text colour, the row hover fill and the map selection frame on focus. Each steps one zoom level about the centre, eased over 250 ms (section 8), and disables at its end of the zoom range. They name `+` and `-` in `aria-keyshortcuts`. Side by side above the toggle rather than beside it: at 1280 px a row of three would reach under the feature card, while the pair ends left of the card from 1256 px. The 52 px they add to the column raise the journal's clearance above the overview from 264 to 316 px.

The inset hides temporarily when its frame intersects the measured feature card. The unused frame keeps its dimensions for collision checks while hidden. The card keeps its base width and the toggle stays anchored in the lower right. The toggle and the zoom buttons each make the same rectangle check on their own box and hide while it intersects the card: the toggle from 1024 to 1223 px wide, where the card reaches the toggle's column, the zoom buttons from 1024 to 1255 px. Resizing, scrolling, or closing the card can bring the inset and toggle back without changing the stored preference. Below 64 rem the card sits in the panels, so it hides neither.

### 6.20 Reaching pins and quest starts without a pointer

Owner's ruling of 2026-12-10: the legend's previous and next buttons are unnecessary and removed. They had stood beside the count badge of every regional pin-type row, merchant row and quest-type row, with a "7 of 76" readout and a live region that announced each stop, and walked the nearest-first order of the row's pins or quest starts. A legend row is now its toggle and its badge, and the label column takes the width the buttons held.

What still reaches a pin or a quest start without a pointer:

- Any place, merchant or catalogue spot: search (`/` or Mod+K, section 6.12) lists places, and choosing one selects the pin, opens its card and brings it into the open map, or goes inside for an indoor one (section 6.17). The agent bridge reaches the same field.
- Any pin in view: with the map focused, N and Shift+N select the next or previous pin the map draws where no panel covers it, regional, merchant and catalogue pins alike (section 6.12); Enter on a selected entrance goes inside.
- A link with `sel` and no camera opens on its pin by the zoom rule below.
- A quest: search lists quests, and the journal lists every quest in the open region; either opens the quest in the journal and fits its objectives, and while a quest is open the map draws that quest's start alone.
- A quest start's own card (the quest's title, type, level, Mark as done and the guide links) opens only from a click or tap on the "!" on the map or a link with `start`; no key or bridge control opens it for a quest that is not open in the journal. The journal's quest detail shows the same title, type, level and guide links and its own Mark as done, so no fact is unreachable, but the card is a gap in keyboard and bridge reach, recorded here on 2026-12-10.

A link that selects a pin lands the pin in the middle of the part of the map no panel covers, at the zoom already shown when that is at or closer than the place-name zoom (`PIN_ZOOM`, 1 m per CSS px, where other places' names appear, section 7.6), and otherwise at the place-name zoom; an indoor pin's limit is the closer of that and the zoom its plan draws at (section 6.17). Such a move never zooms out. If Indoor maps is off, or the plan's zoom is past the finest, the link goes inside (section 6.17), which draws that one plan.

### 6.21 Completion

Owner's request of 2026-12-10: how much of a region, and of the game, the player has found. The figure is the legend's badges summed (section 6.5), so it follows their rules: counted over the region's whole inventory, other floors and rows hidden by filters included; Hide found and the filters never change it. A thing is found by the progress rule of section 6.18 (a manual mark, or a save state of discovered or completed).

- Groups, in this order: the pin categories General, Exploration, Buffs, Other and the hidden-by-default category (its rows have badges too), the quest types Main, Secondary, Contracts and Treasure hunts, Notable containers, Merchants. Each counts what its legend rows count: a pin type's features (a pin standing for a notable container counts under the container's key, as its badge), every quest of the region's quest index by type, the notable containers no pin stands for, the merchants with a position. Herbs and All containers have no badge and stay out: the 2,000-odd containers would drown the figure. Two pins of one container count twice, as the two badges do, so the figure always equals the badges' sum. Groups with a zero total are left out.
- Figure. "found / total · percent", "60 / 157 · 38%" (`completion.figure`), the numbers through the formatter and the percent through `Intl.NumberFormat` with no decimals, floored, so 100% means every one is found. Under it a 6 px bar in the legend's frame colour on the row fill, its filled part the accent (`#ff9900`), square ends as the game's track: UI SDK's Meter, `role="meter"` with its value and maximum, and a value text by i18next count ("60 of 157 places and quests found, 38%", `completion.value`).
- Region page. A Completion block heads the Filters panel, above the legend's settings, actions and rows: the meter labelled "Region completion" with the caption "Completion", then a Collapsible "Completion by category" (`completion.details`, closed by default) whose panel lists each group's "found / total", in two columns where the legend has two. Placed there because the legend is where the badges are, it covers no map (the panel already does), and on a phone it is the top of the Filters tab; a figure on the map itself, as a floating box, would cover pins at every size. Hide counts hides the block with the badges. The block names its groups by the legend's category names, the journal's quest types and the catalogue's row names.
- World view. The game total is the title's third line (section 6.16), each hub's card has its region's meter, and the phone list and the "Other regions" buttons have one under each button. There is no figure under the hubs on the map: a second label per hub would crowd the labels' fit (section 6.16) and repeat the card.
- Load. The start page reads the totals file (2,133 bytes, 449 gzip, on the real data of 2026-12-10) listed in `atlas.json`, so every figure is there before any region file. Found counts need the keys file (168,563 bytes, 45,851 gzip), loaded only once progress holds a found mark: a first-time visitor never fetches it. The region page counts from the region's own files, which it has loaded anyway, so it needs neither. When a file fails, no figure is shown that the files cannot back:
  - The keys file failing while progress holds a mark leaves the found counts unknown, not 0: every figure reads its total alone, "2,616 places and quests" (`completion.totalOnly`), with no bar and no percent, and the card's Places and Quests show their totals. An empty bar or "0 / 2,616 · 0%" would tell a player with marks that nothing is found.
  - The totals file failing is treated as data without the files: the card counts from the world view file (section 6.16), with no meters.
  - On the region page, the block shows only once the features, notable containers, quest index and merchants have all loaded. A file that fails hides it, rather than show a figure short of that file's groups that disagrees with the world view. docs/data-sources.md, Completion files, has the counts and how to reproduce them.
- Agents. The meters are UI SDK parts with unique names ("Whole game completion", "Region completion", "Completion of <hub>"), the details trigger is the disclosure "Completion by category"; the agent test reads the region's meter and its categories and checks that a found mark raises them.

### 6.22 Item view

From any item, the player sees every place that gives it as pins on the map (owner, 2026-12-10). The view is the URL's `item` parameter, the item's name string ID, so a view is a link and Back closes it. Opening a view adds a history entry and opening the same item again replaces it; Clear and Escape replace the entry, as clearing a selection does (section 6.12). The parameter is a number because the router reads `item=1077` as one; `itemOf` turns it back into a string ID.

Entry points. A search item row (section 6.4); "Where to get it" in every item popover, in merchant stock and container contents; and, in a diagram's or formula's popover, the crafted item and each ingredient, whose names are buttons named "Where to get {item}". The panel's own diagrams open theirs, and its quest links open the quest. The atlas lists no quest's item rewards, so a reward is reached through the item's view, under "Reward in". A nameless item, one whose name string has no text (ar, 2026-12-10, names it by its kind word in lists), has no view and no button: it has no search row either, and a view titled by its kind word would stand for every nameless item of that kind. A link to one still opens and is titled "This item" (`items.unnamed`). A Gwent card in stock resolves by its name string ID too: its sources are the players it is won from and the places that sell or hold it. Opening from search clears the selection, the quest start and the floor; opening from a popover keeps the card and its selection, so the player returns to the place they came from with Escape. A search choice lands on the page's region when it has a source, else on the region with the most sources; an item only a craft gives stays on the page, and from the world view, which has no page region, goes to the region with the most sources of its diagrams, else the first region. "Where to get it" shows only when the item has a name (below) and, if the search file is already loaded, a row in it: the check never fetches the file, so before the first search or view the button shows and the view says what it knows.

The panel. Its heading is "Where to get {item}" (`items.heading`), the words in `--w3-sub` and the name in its quality colour, with the item's icon. Then a line for the page's region, "Here: Picked at 1,460 spots · Sold by 35 merchants" (`items.here`), or "None in this region" (`items.noneHere`); "Show all on the map" (`items.fit`) when the region has a source; "Crafted from" with a button per diagram or formula, which opens that diagram's view; "Reward in" with the quests that give it; and "Other regions", one button per region with a source, in the atlas's order, its counts on a second line. Clear (`items.close`, named "Clear Where to get {item}") ends the view and moves the focus to the legend's toggle, back in the panel's place, or below 64 rem to the map the panel lay over. A short list: regions and diagrams, never single places, since the places are the pins. While the search file loads it reads `items.loading`, `items.failed` if it does not load, and `items.unknown` for an item the file does not hold, with no pins.

Placement. From 64 rem the panel takes the legend's place in the left column at the legend's wide width, and the legend hides while the view is open, since its filters do not apply to the view's pins (below): it stays mounted with its state, `inert`, so neither the keyboard nor the agent bridge reaches it. The completion block at the top of the Filters panel (section 6.21) hides with it until the view closes. Below 64 rem the panel sits under the top row: in the side layout inside the side panel, at most 45 % of the small viewport high, so the panels under it keep room; in the sheet layout over the map, at most 35 %, so the map between the top row and the sheet's peek stays the larger part. Both scroll inside.

Pins. The view's pins are drawn on a highlight layer just above the pins layer (`HIGHLIGHT_PIN_LAYER_Z`), grouped as the map groups pins, and every other pin and objective layer drops to 0.3 opacity (`DIMMED_OPACITY`), still readable as context but clearly behind; layers that mount later dim too. Dimming, not hiding, keeps the player's bearings (signposts, the place they came from). With no source in the region nothing dims. Pins that glide while a zoom splits or joins their clusters (section 7.2) keep their layer's opacity: OpenLayers draws a dimmed layer onto its own canvas and composes it at 0.3, but hands `postrender`, where a glide is drawn, the full-opacity target, so the glide sets the layer's opacity on that context itself. The highlight layer glides at full strength. A source is: each plant of a herb kind; a merchant that sells the item; a fixed container that holds it; a Gwent player it is won from. Random loot is not a source: a draw from a pool is no place to go. The highlight layer ignores the legend's category, expansion and Hide found filters: the player asked for this item, and a hidden source would read as a missing one. A source that is a pin of the page shows as that pin, so clicking it opens its card; the others, herbs and containers the page does not draw, are built from the search file's spot as catalogue pins. A spot without a position is left out of the map but still counted.

Camera. Opening a view fits all of the region's sources into the open map once, never closer than the place-name zoom (`PIN_ZOOM`, section 6.20), from search or from a card alike (review ruling, 2026-12-10: sources are spread, so fitting is what helps); choosing the same item again fits again, and so does "Show all on the map". The fit waits for the sources it needs: the search file, the page's pins and, for a herb, the plants' file; if the plants' file fails, the other sources are drawn and fitted without the plants. A link with a camera keeps it.

Load. The view needs the search file alone (docs/data-sources.md, Search index), about 117 KB gzipped on build 5.0.0.1145604, loaded once and shared with the search field. On that build, from a local preview at 1920 × 1080, the panel showed its counts 175 ms after a popover's "Where to get it" on a freshly loaded page and 181 ms after a search choice.

Agent names. "Where to get {item}" (the popover's button), "Clear Where to get {item}", "Show all on the map", "Crafted from {diagram}", "{region}, {counts}" for an other-region button, and the quest links' own names.

## 7. Map symbols

### 7.1 Sprites and scale

- Each symbol is the game's pin sprite frame, a list of fills, strokes, clips, bitmaps and filtered groups in the game's stage units, read by the extractor, which writes each as picture files, one per device pixel ratio 1 to 3 and per scale (map and legend): an SVG, or a lossless WebP where the frame is one bitmap drawn no larger than its pixels (docs/data-sources.md, Art files). Every stroke is at least one device pixel wide, as Flash draws it. OpenLayers shows the map's picture for the map's pixel ratio as an `Icon` of the image's natural size with `scale` = CSS width ÷ natural width and the anchor in the image's pixels: an `Icon` sized in CSS pixels crops a raster at ratio 2 or 3 to its top-left quarter or ninth (QuestObjective at ratio 2: 15.40 % of pixels differing; 0.00 % at ratios 1 to 3 for Alchemic, MonsterNest, QuestObjective, RoadSign and QuestReturn drawn by OpenLayers against the same file in an `img`, Plan 04 Task SVG). The legend shows its picture as an `<img>`.
- Scale on the map: 1.5 × 1.3227 = 1.984. The pin sprite's placement inside MapPinIco is 86,686 / 65,536 = 1.3227 (game files, a 16.16 fixed-point matrix value), and `StaticMapPinDescribed.configUI` sets the icon to `UNSELECTED_PIN_SCALE` 1.5 (ActionScript). A road sign (stage bounds 13.1 × 16.3) is therefore 26 × 32.3 px; the 2019 screenshots measure road signs 28–31 px tall.
- Scale in the legend: 117,964 / 65,536 = 1.8 (game files: the filter list renderer's placement of the pin sprite).
- Each picture puts the symbol's origin where JPEXS 26.6.0, the reference renderer, puts it in its export of the frame (381 and 401 twips into a canvas of 791 × 878 twips, with 2 stage px more on each side), between pixels, in a picture of whole CSS px: 83 × 92 with the anchor at (39.797, 41.781) on the map, 76 × 84 with the anchor at (36.29, 38.09) in the legend. So the check compares JPEXS's render unresampled (section 11.6). The map draws the picture on a whole device pixel. The phone legend row places its `<img>` at whole CSS px, the anchor rounded 0.44 px right of and 0.26 px above the exact place. The desktop legend centres the symbol within its row (section 6.5).
- Collectibles the movie has no frame for (docs/data-sources.md, Collectibles) are white vector symbols the atlas draws in the white pins' look (section 7.4): a hollow tree a forked trunk with a dark hollow, a beehive three honeycomb cells. Neither is labelled: a hollow tree takes the atlas's name `pin.hollowTree`, a beehive the item's name `item_name_honeycomb`. A corpse container is drawn with the atlas's skull (section 7.4) instead of the `Container` frame.
- 8 px of room round each sprite for the selection glow. A selected sprite grows on each side until the whole glow fits: the glow is centred on the anchor at the pin's scale, 33.85 stage px × 1.984 = 67 px across, wider than most view boxes plus 8 px. A symbol's own filters need none: their reach is inside the symbol's view box.

### 7.2 Look

Catalogue pins use the Container, Herb and merchant frames. The dense herb and All containers layers keep nearby points grouped even if general grouping is off. They group by world-space cells 40 CSS px wide (`DENSE_CELL`), and 8 CSS px (the stack distance) at the split zoom. The cell stays at 40 px when the grouped layer's distance dropped to 28 px (section 12, 2026-12-10): a grid cannot tell touching pins apart, since two points in one cell can lie a cell's diagonal apart and two in neighbouring cells can coincide, and a narrower cell would draw up to twice the groups of layers of 10,104 and 16,606 points, whose zoom cost is measured below. Half-octave zoom steps keep the groups stable through animation while the layers continue to draw during drags and zooms. The grouped main layer steps in quarter octaves counted from the split resolution (`splitResolution`): every zoom level, √2 apart, is a step but the farthest, the zoom-out limit, so each level clusters at its own resolution; during a pinch a cluster's membership lags the zoom by up to an eighth of an octave. A view that rests off a level clusters at the nearest step, so the 28 px distance becomes 25.7–30.5 px (28 × 2^±⅛): the zoom-out limit, a view fitted to a clicked cluster, a pinch or trackpad zoom, a link's `res`. With the half-octave steps used until 2026-12-10 it was 28 × 2^±¼, 23.5–33.3 px, so two median pins side by side (section 12) could overlap by 1.7 px or stand 8.1 px apart ungrouped; with the quarter steps they stand 0.5–5.3 px apart. Above the split the step is never the split's own, whose 8 px stacks only the split zoom shows, as in the dense layers; within an eighth of an octave above it the distance is 30.5–33.1 px (28 × 2^¼ × split ÷ resolution). Selecting a clustered pin takes it out of its cluster as a cluster of its own, drawn over its glow; the other members stay together as one cluster, without reclustering, and deselecting restores the original cluster. A selection on a hidden level uses a standalone marker.

Measured on 2026-12-09 on real data (game build 5.0.0.1145604; Velen has 10,104 containers and 16,606 herb points in 31 kinds), at `/velen-novigrad?x=863.3&y=579.1&res=3.09`, 1920 × 1080, an unminified production build served by `vite preview`, in Playwright's headless Chromium in two setups: software (SwiftShader, as CI runs it, 16.7 ms vsync) and GPU (`--enable-gpu --use-angle=d3d11`, RTX 3080, 13.3 ms vsync). Frame intervals come from `requestAnimationFrame`, so they snap to whole vsyncs. The zoom rows are three runs per setup; the herb toggle (10 clicks) and the hover (80 moves) one run each.

| Scenario | Metric | Software | GPU |
|---|---|---|---|
| Zoom: All containers on, 6 wheel steps in and 6 out, 450 ms apart | Frame interval p95 / worst frame / frames over 50 ms | 50 ms / 217–233 ms / 8–10 | 26.7 ms / 200–213 ms / 6–7 |
| Herb toggle: all 31 kinds picked, one kind (166 points) toggled 10 times | Click to next paint (Event Timing), median (max) | 80 (88) ms | 80 (96) ms |
| Hover: All containers on, 80 pointer moves over the map | Hit test per move / frame interval p95 | 0.3 ms / 33.3 ms | 1.9 ms / 13.4 ms |

Before the taint-free icons, the spatial-index hit test, the herb diff and the main layer's half-octave steps, the same runs measured: zoom 50–67 ms / 383–400 ms / 11–13 (software) and 40 ms / 307–547 ms / 9–11 (GPU); herb toggle 128 (136) and 120 (136) ms; hover 1.2 ms and 117 ms per move, frame p95 33.3 and 293 ms. The worst frame left is the first draw of a newly loaded tile level: in the GPU runs, 146 ms of tile drawing in a frame of 197 ms of OpenLayers script; the other renders take 6.1 ms of script at the median and 16.1 ms at the 95th percentile.

| Element | Look | Source |
|---|---|---|
| Symbol | The game's shape and colours, in the extractor's picture files (section 7.3) | game files |
| Selected | The game's pin glow (worldmap class `PinGlow`, frame 0, extracted as the symbol `pinGlow`, 33.85 × 33.85, written as picture files like a pin): the glow bitmap, 31 × 30 placed at 0.8516 inside the symbol, and four `#ff9900` arcs; centred on the pin under the symbol, at the pin's scale and no other factor; drawn above other pins | game files; the glow's scale against the game is not verified |
| Hovered | The selection glow at 0.5 (`HOVER_GLOW_OPACITY`) under the pin or cluster, drawn above other pins; the pointer turns to a hand over it | atlas |
| Quest start | A quest-start "!" takes the selection glow when it is the chosen start (`start` in the URL) and the hover glow under the pointer; a start is looked up within 48 px (`START_REACH`) only where no drawn pin is under the pointer: a pin wins hover and click, and a start on a pin (a notice board) is listed on that pin's card | atlas |
| Dimmed | Every colour × 0.6, so white becomes `#999999` | game files (disabled pins `#999999`) |
| Found | The pin type's `Disabled` frame where one is present, including numbered variants that share their type's disabled frame. Other pins, objective marks and fully found neutral clusters use 0.45 opacity. A found pin or fully found cluster also carries a tick box: the level badge's frame, 18 px square, its right edge 5 px left of the pin's centre and its middle on the symbol's lower edge, mirroring the level badge, with lucide's check of the found check boxes (section 6.5), 12 px, in the accent. The 2026-12-09 review could not tell a found pin from the others in a pile; the disabled frames of some types differ little from their normal ones. A mixed-progress cluster keeps its ordinary style as long as it has an unmarked member | game frames, atlas tick and fallback |
| QuestAvailableBaW | The symbol's glow of section 4.5, an SVG filter in its picture | game files |
| Label | `tfLabel` of StaticMapPinBase (worldmap 567): 23 px, `#ffffff`, centred on x −2 from the pin's point (the field from −241, 478 wide), its baseline 34.68 px below it (the field at y 12.35, then the 2 px gutter and 18100 / 20480 × 23), whatever the symbol; the field is not scaled with the icon. The canvas sets it at 23 × `fontScale` (section 7.3), so its capitals are as tall as the DOM's | game files |
| Label shadow | Section 4.5: `#000000`, σ 0.866 px, offset 1 px at 45°, drawn twice (strength 2) | game files |
| Clusters | Atlas, section 12 | atlas |

- Clusters split at the deepest zoom levels. Atlas rule (2026-12-09): from the finest artwork at its own pixels down to the finest view (one zoom level, `SPLIT_LEVELS`, at twice the finest view's resolution, `splitResolution`), every pin is drawn alone. A view up to 0.5% above the split counts as at it, since the URL keeps a resolution to three digits (Vizima's 0.22, the Spiral's 0.326) and zoom levels are √2 apart. Only pins within 8 CSS px of each other (`STACK_DISTANCE`) still stack, since no zoom shows them apart; a click on any cluster at or past the split zoom opens its card (section 12). On the build of 2026-12-09, pairs of pins shown by default that stay under 4 px apart even at the finest view number Toussaint 7 (two of them 0.04 and 0.07 m apart), Skellige 1 and Velen 1; with a distance of 0 they drew as overlapping sprites that neither a click nor the card could tell apart. Evidence on the build of 2026-12-09, Velen at 1920 × 1080 with 40 px clusters: 69 clusters holding 160 pins at 0.732 m per pixel, 42 holding 96 at 0.366 (the finest artwork's own pixels) and still 30 holding 64 at 0.183, the finest view (Toussaint 29). A smaller distance does not cure it: within 20 px, 30 groups remain at 0.366; within 10 px, 22. Splitting at the finest view alone would leave 42 clusters at the artwork's own pixels, one zoom step before the pins can be read; splitting there with a distance of 0 left only the exact stacks (Velen 2, Toussaint 2, Kaer Morhen 1, every other region none), while the coarser levels keep the clusters (then 40 px, 28 px since 2026-12-10, section 12) that make a whole region readable. With the 8 px stacks below, Velen shows 17 groups that open a card at 0.366 m per pixel and 8 at 0.183, every one of them a pair; at 0.366 they lie 2.9 m or less apart, at 0.183 1.46 m or less.
- Pins, clusters, labels and objective markers update continuously during drags (OpenLayers' `updateWhileInteracting`); they are also drawn anew on every frame of an animated pan (`moveTo`), but while a zoom animates (`ZOOM_DURATION_MS`) pins and names keep the frame drawn when it began, transformed, and are clustered and placed once it lands (`ZoomFrozenLayer`: OpenLayers' `updateWhileAnimating` is one switch for both), avoiding repeated replay-group and cluster rebuilds mid-zoom. Pins are drawn 250 CSS px past the map's edge (`PIN_RENDER_BUFFER`): half the game's 478 px label field, wider than any symbol, so a pin just outside the edge still brings its name in. The widest label of the build of 2026-12-09 is 298 px (Velen), so its half is inside that buffer. Clusters are recomputed only when the resolution crosses a half-octave step: never during a pan, and once when a zoom settles. The grouped clustering is a grid pass with OpenLayers' own rule: a pin claims the unclaimed pins inside the box of the cluster distance round it, tested as OpenLayers tests its buffered extent, rounding included (a test of `|q − p| ≤ d` dropped pins exactly 7.32 m apart at 0.183 m per px). On the extract of 2026-12-10 it gives OpenLayers' clusters in all 1,274 clusterings compared, at 40 px and again at 28 px with the quarter-octave steps (8 regions, pins and containers' spots, 19 resolutions, split at none, 0.22 and 0.366, a selected pin's remainder, fanned pins), with centres within 6e-12 m. Measured on Velen at 1920 × 1080 with a Playwright trace, a drag keeps 60 frames per second (frame interval p95 16.8 ms before and after); the work per animation frame during a zoom rose from a mean of 1.0 to 1.5 ms (p95 3.8 to 5.5–6.7 ms).
- Signposts (RoadSign) and harbours, the fast-travel points, never join a group or a stack, at any zoom and with grouping on or off. The game always draws them, they are sparse (Velen 112 signposts and 11 harbours in 5.4 km), and their names show at every zoom (section 7.6), which a pin inside a group could not carry. Atlas ruling of 2026-12-09: with grouping on, Velen's farthest zoom drew 7 signpost names against 56 with grouping off; with the rule it draws 55. A fast-travel pin can overlap a group or another pin at the far zooms; it draws above the groups.
- "Group nearby pins" off (section 6.5) draws every pin alone at every zoom. From the place-name zoom in (1 m per CSS px, section 6.20), pins whose centres lie within 30 CSS px of each other on both axes (`FAN_DISTANCE`, about a symbol's median width of 29.6 px), which would draw over each other, fan out: each is drawn on a ring round their middle, 36 px from its neighbours (`FAN_SPACING`), in data order from the left, so each can be read and clicked. The pins keep their spots in the data, so search and the URL use those. Farther out the pins draw at their own spots and may overlap there, and only the top one takes a click on the map; search and the legend still reach the others. The 2026-12-09 review found Lindenvale's armourer's table, grindstone and Gwent player drawn on top of each other.
- Objective markers (Plan 05) use the game's QuestObjective pin frames where the extractor can draw them (section 13) and the pin radius circle `#ffcc00` at 0.298 with a 0.3 px line. Not prototyped on the map.
- Quest starts at a place, or a moving character's known place, are drawn with the game's quest-available pin, QuestAvailable, QuestAvailableHoS or QuestAvailableBaW (`docs/data-sources.md`, Where a quest starts), through the same picture `Icon` as the pins (section 7.1); found, at the pins' found opacity. An area start keeps its circle and draws the pin at its centre, so a small circle at overview zoom still shows the start. The three pictures are within at every ratio in the app's check (section 11.6), share / SSIM on the map at ratios 1, 2 and 3: QuestAvailable 29.96 % / 0.9570, 13.88 % / 0.9590, 10.05 % / 0.9671; QuestAvailableHoS 10.62 % / 0.9965, 3.72 % / 0.9974, 2.54 % / 0.9980; QuestAvailableBaW 38.07 % / 0.9460, 35.12 % / 0.9667, 36.41 % / 0.9744.
- The live map draws place names according to section 7.6. The design reference above uses the game's original label treatment.
- Selecting a pin pulls it out of its cluster. Its former cluster mates remain together as one cluster.
- A map label is the pin's own name only. A pin without one is not labelled; the type name is not drawn on the map.

### 7.3 How colours reach the canvas

The pins are the extractor's picture files and keep the game's colours whatever the theme: an SVG drawn as an image cannot read the page's custom properties, and recolouring each picture per theme would mean one file per theme (Plan 04 Task SVG; until then the canvas mapped each colour role of the pin model to a `--w3-pin-*` token). The canvas draws the atlas's own marks: the badge, a cluster's count box and the label. It cannot use CSS variables, so `src/map/tokens.ts` resolves each token through a hidden probe element's computed `color`:

```ts
/** Colours and the font the canvas needs, read from the same CSS custom properties the DOM uses. */
export interface MapTokens {
  readonly outline: string
  readonly accent: string
  readonly quest: string
  readonly label: string
  readonly shadow: string
  readonly badgeFill: string
  readonly badgeText: string
  readonly badgeEdge: string
  readonly font: string
  readonly fontScale: number
}
```

- `fontScale` stands in for `font-size-adjust`, which the canvas lacks: `--w3-cap` over the face's own cap height per em, measured on a 1000 px "H" (1.077 for the atlas face). Every canvas text size is multiplied by it, so the label's and the badge's capitals are as tall as the DOM's (section 3.3). It applies `--w3-cap` in every locale, while the DOM sets `font-size-adjust: none` for `:lang(ar|ja|ko|zh)`; in those locales the canvas's label and badge text is therefore set larger or smaller than the DOM's by the face's cap ratio (roadmap Task 6). The tokens are read again once the fonts are ready (`refreshWhenMapTokensReady`, `readMapTokens`), which measures `fontScale` on the loaded face, not a fallback.
- The canvas does not follow a token change by itself. After one: read the tokens again, clear the style cache, call `layer.changed()`. A test checks that the badge's pixel follows `--w3-row` after this and the pin's ring does not change.
- The map's pixel ratio is fixed when the map is created.

### 7.4 One source of shapes

The extractor reads the pin sprite's frames from the world-map movie of the installed game at build time and writes them as picture files into the build output, which is never committed. There is no fallback symbol set: the first version's repository-drawn symbols are removed. The extractor's tests build synthetic symbols in the model's form; the app's tests load synthetic pictures, SVG data URLs in the pin box (`pinArtSet` in `tests/browser.ts`).

Four symbols are not frames of the world-map sprite. The extractor writes them in the model's form with the other symbols (`collectibleSymbols` in `tools/extract/collectible-symbols.ts`, the skull and the shared drawing kit in `tools/extract/white-pin.ts`), so the map, the legend, the cards and the search rows show the same pictures. All four follow the white pins, such as `Container`, their larger side at most 320 twips, the size of the world-map icons: white fills under a 10-twip `#343433` outline with round joins, dark details over them.

- `HollowTree`, `Beehive` and `GwentPlayer` are drawn by the atlas, since the game has no pin for them (owner's ruling of 2026-12-10): a forked trunk with a dark hollow; three honeycomb cells; three cards fanned as the game's deck picture `cg700_base_deck` holds them, with a pip on the front card. The game marks no Gwent player on its map (docs/data-sources.md, Gwent). Their fidelity boxes are exempt (section 11.6).
- `Corpse`, the pin of a corpse container, is a white skull seen from the front (owner's ruling of 2026-12-10): a cranium and jaw in one outline, 234 × 272 twips as `Container` is 233 × 266, two eye sockets, a nose and two gaps between three teeth in `#343433`. Lane aj had drawn it as the cross of the movie's `EnemyDead` frame (a white line over a dark one), and the owner found it "weird, not telling what it is": on the map it read as a close mark or an error, not as a body to loot. The game has no corpse pin to match, since `EnemyDead` marks a killed enemy, which `UpdateEntityPins` never sends (docs/data-sources.md), so the skull is the atlas's own like the three above and its fidelity boxes are exempt (section 11.6). The extractor no longer reads the `EnemyDead` frame for it; the frame is still one of the movie's 136 symbols, written like the others and used by no pin. The skull is always written, whether or not a region has a corpse, so a missing frame cannot leave an unresolved row. Its selected state is the glow every selected pin gets (section 7.1), drawn behind the pin; the dark gaps of the teeth are 14 twips wide, 1.4 px on the map at pixel ratio 1, where they blur to grey, and 2.8 px at ratio 2 (the browser test `tests/map/corpse-pin.browser.test.ts` draws the skull at both ratios and reads its sockets, nose, bone and teeth).

### 7.5 The game's pin labels

The pin sprite has 136 frame labels (game files). Grouped by the game's filter groups; names only:

| Group | Labels |
|---|---|
| General | RoadSign, Harbor, NoticeBoardFull, NoticeBoard, PlayerStash, PlayerStashDiscoverable, Horse |
| Quests | StoryQuest, ChapterQuest, SideQuest, MonsterQuest, TreasureQuest, QuestReturn, HorseRace, NonQuestHorseRace, BoatRace, QuestBelgard, QuestCoronata, QuestVermentino, QuestAvailable, QuestAvailableHoS, QuestAvailableBaW, QuestObjective, QuestObjectiveOther |
| Exploration | Entrance; NotDiscoveredPOI and _1 to _3; MonsterNest and _1 to _3, Disabled; TreasureHuntMappin and _1 to _3, Disabled; SpoilsOfWar, Disabled; BanditCamp and _1 to _3, Disabled; BanditCampfire, Disabled; BossAndTreasure and _1 to _3, Disabled; Contraband, Disabled; ContrabandShip, Disabled; RescuingTown and _1 to _3, Disabled; DungeonCrawl, Disabled; Hideout, Disabled; InfestedVineyard and _1 to _3, Disabled; Plegmund, Disabled; WineContract, Disabled; KnightErrant, Disabled; SignalingStake, Disabled; Boat |
| NPCs | Shopkeeper, Archmaster, Blacksmith, Armorer, Hairdresser, Alchemic, Herbalist, Innkeeper, Enchanter, Prostitute, Torch, WineMerchant, DyeMerchant, Cammerlengo |
| Buffs | PlaceOfPower, PlaceOfPowerDisabled, Whetstone, GrindStone, ArmorRepairTable, AlchemyTable, MutagenDismantle, Bookshelf |
| Named in the filter lists, with no group definition | Rift, Teleport, MagicLamp, Bed, WitcherHouse |
| Others | Quest, BoatBuilder, Container, MonsterHunt, Enemy, EnemyDead, Player, racetrack, MonsterClue, Camp, DwarvenFurnace, PlaceOfPowerStrong, FistFight, GenericFocus, Companion, QuestGiverStory, QuestGiverChapter, QuestGiverSide, HorseRacingNPC, User1 to User7, Herb, Cave, Stables |

"Disabled" names the label with that suffix, such as MonsterNestDisabled. 130 labels are vector shapes. Two frames carry a filter, and the extractor writes each as a `Filter` layer: QuestAvailableBaW's glow (section 4.5) on its first placement, a vector frame counted among the 130, and QuestReturn's drop shadow (below). The other six are drawn from the same frames (game files: the world map movie's pin sprite 565, and for QuestReturn the font of `gameplay/gui_new/fonts.xml`):

| Label | What the frame holds | How the canvas draws it |
|---|---|---|
| Enemy | DefineSubImage 395, the 32 × 32 px rectangle at (976, 454) of the movie's texture `panel-worldmap{aba26261}_i1.dds` (1024 × 1016, DXT5, one mip), as a clipped smoothed bitmap fill of a 16 × 16 px square (−7.75 to 8.25) at bitmap scale 0.5; colour transform ×0.3086 (79/256) on red, green and blue, +176 on red | The crop with the colour transform applied to its unpremultiplied pixels, as an image clipped to the square; bilinear, no mipmaps |
| EnemyDead | Enemy's frame, with a cross under it: two strokes 1 px wide, `#000000`, round caps and joins, 10 × 10 px | The same image over the strokes |
| HorseRacingNPC | The same sub-image in a 14.16 px square at bitmap scale 0.4426; +176 on blue instead of red | As Enemy |
| QuestObjective | DefineSubImage 560, the 128 × 128 px rectangle at (0, 258), through the matrix (0.0585, −0.0585, 0.0585, 0.0585): turned 45°, inside a diamond 15 × 15 px | The crop as an image through that matrix, clipped to the diamond |
| QuestObjectiveOther | DefineSubImage 562, the rectangle at (130, 258), the same way | As QuestObjective |
| QuestReturn | A text field (DefineEditText 436) with the text "?", font class `$NormalFont`, which `fonts.xml` maps for English to "PF Din Text Cond Pro" in `fonts_en.redswf` (DefineFont3 1, glyph 31, ascent 18,100 of 20,480 per em); size 36 px, `#d9b495`, left aligned, scaled 0.5796 × 0.5167 in its group, with the drop shadow of section 4.5 on the group | The glyph's outline from that embedded font, placed as Flash lays out a field (a 2 px gutter, then the margin and indent; the first baseline at the gutter plus the ascent), filled, under the shadow |

The map draws QuestReturn as this font character, not as the HUD minimap's vector question mark: the world map movie's own frame holds the text field, and nothing in the world map refers to the HUD movie.

### 7.6 Place names

Show place names sits next to Indoor maps, starts on and saves in `atlas.placeNames`. The label layer uses each individually drawn regional pin's own game string, including signposts, harbours, settlements and named points of interest. A pin whose name is only its type's name, as the game names its grindstones "Grindstone", has no label either: the map would print the kind over the place (2026-12-10). Unnamed pins remain eligible for the hover tooltip. Labels reuse the filtered pin layer's cluster source, so a multi-pin cluster reads as one symbol and only a selected pin extracted from a cluster can carry its name. Signposts and harbours never join a cluster (section 7.2), so their names draw at every zoom, placed as the next paragraphs say. A click on a drawn name selects its pin.

The separate layer uses the original 23 px label sprite with its cap-height adjustment, white fill and double drop shadow (sections 7.2 and 7.3). Below its pin a name keeps the original baseline where there is room and moves lower for a tall pin or level badge. Three layers share one overlap group, in this z order: ordinary names (19), the pins (20), fast-travel names (21), the quest marks (22) and the hovered or selected name (23, `HIGHLIGHT_LABEL_LAYER_Z`). OpenLayers declutters the ordinary names' sprite boxes, settlement markers first, and drops one that meets a name of a layer above. Fast-travel names and the hovered or selected name are never decluttered: the layer places them itself. A hub's name that takes its last tier sits under the quest marks (Hubs, below), while a hovered or selected name rises above them, so it always reads. Hit-testing is unchanged: a pin or a mark under the pointer wins over a name. Stable IDs resolve ties.

A fast-travel name takes the first of four sides of its pin, below, right, left and above, that is clear of other names and of every pin and cluster badge. Below comes first, so a name with room stays where the game's labels sit. The sides beside and above touch the pin's symbol box (its view box without the glow room); below keeps the baseline. "Clear" compares the label's sprite with each pin's symbol or badge box, and the label's text, without its 4 px shadow room, with the sprites of names placed before it, so two names keep that room between them. When no side is clear of the pins, the other names and the panels, the name waits for a closer zoom, unless it is hovered or selected; the hovered or selected name takes its first side and is drawn over the pins, the other names and the quest marks. The 2026-12-09 lane review saw signpost names such as "Hanged Man's Tree" and "Glory Gate" drawn over pins and badges when this rule still let a name fall back onto the pins. A harbour and its signpost with one name are one destination with one name (below), so either one's name may cover the other's pin, as it may its own. Signposts are placed before harbours; within each, hubs come first, then by ID. The layer places the names once per resolution and turn of the view, and again when the pins or their filters change or the view comes to rest after a pan, never during one; the placement looks at nearby pins through the cluster source's spatial index.

Pins come first for the other names. An ordinary name takes the first of the same four sides whose text, without its shadow room, is clear of every pin and cluster badge; when none is, it waits for a closer zoom. Names among themselves are still decluttered as above. The 2026-12-09 review saw names over pins and badges at a close zoom and in the far views.

No name, fast travel or not, runs under a panel over the map: the ones a camera fit keeps clear of (`data-map-cover`, section 9.5) and the controls only names keep clear of (`data-label-cover`: the key guide and the two toggles under the legend, the desktop key hint bar, the row of the world view link and region switcher, the closed journal's button, the side panel, the plan panel with its level picker, and the open search results and their status line). A side whose text would reach under one is never taken, and a name with no side left waits, as a name with every side on another name does. The layer reads the panels on the first frame at rest after a move, with the view's centre, and places the names again when they or the centre changed; during a drag a name may pass under a panel until the drag ends. A panel that opens, closes or changes size while the map rests asks for one frame: a `ResizeObserver` watches the panels and a `MutationObserver` the page for panels that appear or leave, so collapsing the legend brings back the names it covered without a pan. The watchers belong to the names: they stop when the layer leaves the map and while "Show place names" is off, and the first frame after the names return reads the panels again. The `MutationObserver` keeps to the whole page, since the search results mount in a portal under the body, but a change that adds, removes or marks no panel reads nothing. A panel the page moves by its style, as the plan panel beside its plan, asks for a frame too. The review found Velen's far view cutting "Lornruk" and "Abandoned Tower" at the legend's edge.

**Hubs.** A signpost's or harbour's rank is the number of the region's pins within 250 m of it (`HUB_METRES`), counted once per region from the region's pin file, every world pin the extract places but the low-value kinds below, so a filter changes no rank, and neither does the merchant list loading. A Gwent player who trades at a merchant's spot is one pin there, which the map draws as the merchant's pin or the player's by the filters, so the pair counts once. A merchant with no Gwent pin of its own is only in the merchant list and does not count: counting it would make the rank wait for that list. 250 m holds a town's notice board, merchants and points of interest and not the next village's: on the build of 2026-12-10 the top of Velen is Hierarch Square (44), St. Gregory's Bridge (34), Tretogor Gate (31), Southern Gate and Gate of the Hierarch (30) and Oxenfurt Gate (25), and of Skellige Urialla Harbor (18), Larvik, Lurthen and Yngvar's Fang (16) and Kaer Trolde Harbor (14). The higher rank places first, a signpost before a harbour of equal rank, then the ID; a harbour at the heart of a town claims its side before a signpost with no pin near it (2026-12-10, R2-1: the priority of the kind was compared before the rank, so every pinless signpost came first). The top quarter by rank (`HUB_SHARE`, those with any pin near) may, when no side is clear, take the first side whose sprite covers nothing but a group's badge or a low-value pin (`LOW_VALUE`: containers, hollow trees, beehives, herbs, beds and magic lamps, the catalogue's finds and the kinds the game's map menu lists last). Failing that it may also cover the pin of a lone signpost or harbour ranked below it, first one outside the top quarter, then a lesser hub's: a navigation hub matters more than a lesser signpost's icon (ruling of 2026-12-10). The covered pin keeps its clicks and its hover, since the map hit-tests pins before names. A name never covers another name, a panel, the map's edge, its text's room, a quest mark of the quest layer (a start's pin by its ink, its type letter, its level badge or an objective's dot; an area's circle is no mark), the pin of a signpost or harbour ranked above it, or a single pin of any other kind, such as a notice board, a merchant or a quest start. The edges hold in every tier and for the ordinary names too, and so do the quest marks with one exception (re-review R2 and its ruling, 2026-12-10): a top-quarter name that finds no side in any tier may, as its last tier, take a side whose only remaining obstacles are quest marks. Fast-travel names are drawn under the quest layer, so every "!", type letter, level badge and objective dot is painted over such a name and its halo. An ordinary or lesser name never goes under a quest mark. A badge is the right thing to cover: it stands for pins the player opens by zooming in. The 2026-12-10 re-review found the default views naming a lighthouse and a grotto but not Novigrad, Oxenfurt, Crow's Perch or Kaer Trolde, since every signpost had one priority and the ID decided.

On the build of 2026-12-09 at 1920 × 1080, the region's far views (Velen at 3.09 m per CSS px, Skellige at 3.89, and Novigrad, Velen's far zoom centred on the city) showed 65 of 83, 31 of 42 and 48 of 64 drawn names meeting a pin or badge other than their own; with names kept off the pins none did, and Velen drew 20 names, Skellige 12 and Novigrad 18. On the extract of 2026-12-10 (`93742da`) with the rules above, at 1920 × 1080 Velen draws 29 names, Novigrad 25 and Skellige 19, of them 9, 8 and 3 hubs under a quest mark, and at 390 × 844 (phone, touch) 15, 10 and 8, with 14, 7 and 3 under a mark; no other name lies under a mark or covers a pin outside its tier, and none runs past an edge. Of the five top hubs whose pins lie in the open map, at 1920 × 1080 all are drawn but Tretogor Gate in Velen and Novigrad, whose sides meet Hierarch Square's name and pin; at 390 × 844 Tretogor Gate and Gate of the Hierarch wait in Velen, Gate of the Hierarch and Southern Gate in Novigrad and Yngvar's Fang in Skellige, each for names, higher-ranked pins, a contraband pin or the edge. In Velen's far view the median frame of a wheel zoom took 4.6 ms against 3.0–3.7 ms before the placement, with an unchanged 95th percentile; a pan is unchanged at 3.9–4.2 ms.

Roadsigns and fast-travel harbours are eligible for labels at every zoom. Other places become eligible at 1 m per CSS px, when a 10–15 m building occupies 10–15 px and settlement blocks are readable on the map art. Selected and hovered places can show their label at any zoom when their category and expansion are shown. Clustering and decluttering apply to the other places.

The label layer draws one name for equal names that denote one place. It compares names after removing markup, differences in case, punctuation, whitespace and a leading “The.” When either pin is a signpost or a harbour, equal names within 500 world metres are one destination: a harbour and its signpost lie up to 238 m apart (Eldberg Lighthouse, Skellige), and the nearest two distinct signposts with one name are 1,771 m apart (Crossroads, Velen). Other equal names are one place only within 16 m, one building (the 10–15 m of the tier above): two Gwent players both named Merchant 51 m or 57 m apart in Velen and Novigrad are different people, and Velen's Grindstones 136 m apart are two grindstones. On the build of 2026-12-09, 41 same-name pairs of places lie within 2 km. The old 64 m rule merged 21 and left 16 harbour and signpost pairs drawn twice; this rule merges all 36 harbour, notice board and signpost pairs and keeps the four Grindstone pairs and the two Crossroads signposts. Roadsigns win over harbours, and fast travel wins over ordinary points. For two ordinary points the catalogue's available distinctions give settlement markers priority over named buildings, then individual points of interest. The source carries no settlement size field. Labels with the same name farther apart are kept. The layer reuses its duplicate decisions during a pan and updates them when the candidates or zoom tier change.

Below 64 rem names draw at 0.8 of their size (`--w3-map-label-scale`, 18.4 px for the 23 px sprite) (2026-12-09 follow-up critique, M1), a CSS custom property the canvas reads with the other map tokens and reads again when the width crosses 64 rem. Pins group at the same 28 px as on a desktop: the symbols are drawn at the same size, and the owner's rule of 2026-12-10 (section 12) groups pins when they almost touch. The critique's wider phone groups (60 px, `--w3-map-group-scale` 1.5) were dropped with it.

## 8. Motion

| What | Duration | Source | Reduced motion |
|---|---|---|---|
| Selection pulse, map | 1.25 s, 30 steps, 1 → 0.398 → 1, endless | game files (611) | Off; the frame stays at full strength |
| Selection pulse, journal | 1.16667 s, 35 steps, 1 → 0.398 → 1 | game files (112) | Off |
| Selection pulse, check box row | 1.45833 s, 35 steps, 1 → 0.41 → 1 | game files (406) | Off |
| Pan or focus move the atlas starts | 250 ms (`MOVE_DURATION_MS`) | Plan 04 | Instant |
| Interactive zoom (wheel, double-click, +/- buttons, keyboard) | 120 ms (`ZOOM_DURATION_MS`); wheel starts with 0 ms debounce and stacks rapid ticks onto the in-flight target | atlas | Instant; wheel notches less than 80 ms apart are one gesture, so the camera is written once at its end |
| Pins that join a cluster or split from one at a zoom step | 120 ms (`GLIDE_MS`, the zoom's `ZOOM_DURATION_MS`), OpenLayers' `easeOut`, from the first frame after the zoom lands | atlas | Instant: the clusters change with no glide |
| A pin's name on hover | At once, on the pointermove whose hit test finds the pin; gone when the pointer leaves it or the map starts to move | atlas | Unchanged |
| Hover before a cluster's card | 350 ms (`HOVER_DELAY_MS`); at once while another card shows | atlas | Unchanged; a delay, not motion |
| A cluster's card after the pointer leaves | 300 ms (`CLUSTER_CARD_GRACE_MS`), time to reach the card; it stays while the pointer is on it or the focus is in it | atlas | Unchanged; a delay, not motion |
| Dialog open and close | Instant | game files (the overlay shows at once) | Instant |
| A world view hub under the pointer or focus | 150 ms ease-out: brightness, glow, scale and label colour | atlas, as the text buttons' hover (section 6.16) | Instant |
| Hover or focus before a world view hub's card, and after the pointer leaves | 350 ms and 300 ms, the cluster card's | atlas | Unchanged; delays, not motion |

- Pin glides (owner's request of 2026-12-10). When a zoom step changes a cluster's members (section 7.2), a cluster that splits sends its pins out from its own spot to theirs, and pins or clusters that join glide to the new cluster's spot, which then shows; a cluster whose members stay does not move. The pin layer keeps its clusters while a zoom animates and makes them once it lands (section 7.2), so the glide runs after the zoom, from where the clusters were drawn to where the zoom's clustering puts them. A step during a glide starts the next glide from where the pins are drawn; so does a recluster during one, as when the indoor levels shown change at `moveend`. The glide is drawn over the pin layer on OpenLayers' render loop, in its `postrender`, from the clusters the step made: the layer leaves the gliding clusters, and the place names their names, out of its frame until the glide ends, then draws them once from the placement already made; no React render, no clustering and no name placement runs per frame. Hit tests already answer for the clusters' final spots.
- Ruling (2026-12-10, lane an2): the glide lasts one zoom step, `ZOOM_DURATION_MS` (120 ms), not 250 ms — the glide was set to the length of a zoom step, and the zoom step became 120 ms; with clustering deferred to the landing, the glide is the only motion after the camera stops, and at 250 ms pins settled 250 ms after a wheel burst ended, the lag the owner called sluggish, while 120 ms ends within a step of it (real data, Novigrad at 1920 × 1080, `.superpowers/sdd/2026-12-10/an2-shots`). Cost if wrong: a split of many pins is harder to follow; one constant in `pin-motion.ts` changes it.
- Ruling (2026-12-10, lane an2): the glide's clock starts with the first frame begun after the clusters were made, not when they were made — on real data the landing task (clusters, pin replay, decluttered names and the React render at `moveend`) took 60–80 ms, more than half a 120 ms glide, so the pins appeared at their ends; the frame shows the pins at their old spots for one frame longer. Cost if wrong: the glide ends one frame later than the zoom's timing suggests.
- Ruling (2026-12-10, lane an2): a glide that ends while the next zoom animates keeps drawing its pins at their ends until the zoom lands — the pin layer's frame, kept while a zoom animates, lacks the clusters the glide hid, so without this they vanish for the rest of a wheel burst. Cost if wrong: none seen; the pins are drawn in `postrender` a few frames longer.
- Ruling (2026-12-10, lane an2): a gliding pin's name comes back at the glide's end by a restyle of the three name layers from the placement already made, never by placing names again — the hover change (lane an) skips the name layers when neither data nor hover changed, so the glide's end left the names out until the next zoom. A test counts the cluster reads that placement makes: none at the glide's end. Cost if wrong: the names of pins that glided could hide again; the test fails first.
- Ruling (2026-12-10, lane an2, fix round): pins and names keep being drawn during an animated pan and stop only during an animated zoom — with OpenLayers' `updateWhileAnimating: false` on both kinds, a pan to a search result or a selected pin showed the pins and names beyond the old edge only when it landed, 250 ms later. A pan keeps the resolution, so it neither reclusters nor places names again: each frame rebuilds only the pin and name replays. Cost if wrong: the pan's frames cost that rebuild; a test checks the switch in each kind of animation.
- Ruling (2026-12-10, lane an2, fix round): a wheel gesture ends its interaction as OpenLayers' MouseWheelZoom does, with the last step's direction, the pointer as anchor and 100 ms on a view constrained to whole zoom levels, and without MouseWheelZoom's old Firefox correction of `DOM_DELTA_PIXEL` by `devicePixelRatio` — OpenLayers 10.11 itself no longer has that correction, and `WheelZoom` keeps to its current normalisation so one notch covers the same distance as the interaction it replaces. Cost if wrong: Firefox on a high-density screen zooms that ratio further per notch than Chromium; one branch in `wheel-zoom.ts` adds it back.
- Camera writes (lane ba, 2026-12-10). At each `moveend` the map writes its camera to the URL (a replaced history entry) and to the region's stored view. Only the small component that hands the camera to the map reads either; the region page reads every other search key and history key on its own, so a pan or zoom renders the map component alone, not the page, its panels or the quest journal. An event that needs the camera, such as choosing an objective, reads the URL's camera when it runs. A test counts the page's renders across a pan and a zoom. On real data (Novigrad, 1920 × 1080) React work per camera write fell from 17.5 ms to 3.5 ms; what is left are renders that follow a real change at that zoom, such as the indoor plans shown.
- Glide drawing (lane ba). A glide asks for each gliding cluster's style once, at its first frame, and keeps the z-sorted styles and the path's box for the rest of the glide; each frame moves one shared point and draws, with no sort and no allocation per pin. A test counts the style requests: one per pin across every frame of a glide.
- A wheel zoom taken off the map mid-scroll ends the interaction it held and drops its idle timer, so the view does not stay interacting and still sends `moveend`. A test removes it mid-scroll.
- Ruling (2026-12-10, lane ba): a glide keeps the styles it began with — the glide lasts 120 ms, a selection change ends it at once, and the gliding clusters are out of the layer's hit test, so no hover can restyle them meanwhile; re-asking each frame cost a sort and a style per pin. Cost if wrong: a found-state or label change during a glide shows at its end, 120 ms late.
- Ruling (2026-12-10, lane ba): the place names are drawn as before; a measured name cost was not there to cut — on real data (Novigrad) a wheel burst calls `save`, `drawImage` and `restore` about 150 times a frame for under 1.5 ms of main-thread time, and the long `restore` calls the profiler gives to the decluttered names (single calls up to 26 ms in landing frames) are the GPU catching up with new tiles: they go away when the same burst runs a second time over tiles already drawn, stay when the label sprites are rasterised in advance, and move to the pins' `restore` with the names turned off. Cost if wrong: a name-drawing cost unseen in headless Chromium stays; `.superpowers/count-calls.mjs` measures it per frame.
- Ruling (2026-12-10, lane ba): choosing an objective reads the URL's camera at the click instead of following it in the page — the page no longer renders per camera write. Cost if wrong: none seen; the value is the same one the page held.
- The durations and steps above are the game's; the atlas eases one pulse per period, rounded as section 2.4 says.
- The reduced-motion block in the stylesheet sets every animation and transition to 0 s and one iteration. A test confirms the pulse stops under it.
- The game's other timings (MapMenu ANIM_TIME 0.22 s, the tab highlight 47 frames at 30 fps) belong to transitions the atlas does not have.

## 9. Layout

### 9.1 Breakpoints

| Width | Layout |
|---|---|
| From 64 rem (1024 px) | A window-filling map with panels anchored to edges (section 9.2) |
| Below 64 rem, upright | A window-filling map, one top row over it and the panels in a bottom sheet (section 9.4); the `sheet` variant |
| Below 64 rem, turned | A 20 rem side panel and the map beside it at full height (section 9.4); the `side` variant |
| Below 48 rem | The atlas's own text at type scale 0.8 |

Upright and turned follow CSS `orientation`, so a square or tall window narrower than 64 rem takes the sheet. `useLayout` reads the same two queries for the parts React places.

### 9.2 Map screen at 1920×1080

On 2026-12-09 the owner dropped both navigation bars. The map and vignette fill the window. The top panels move up 110 px, and the lower panels move toward the bottom with room for the key hints and attribution.

| Part | Position | Anchor | Source |
|---|---|---|---|
| Map | 0, 0 to 1920, 1080 | All four edges | The game's `mcVisibleArea` (0, 110 to 1920, 970); extended to fill the window |
| Vignette | Fitted to the map and clipped at its edges | All four edges | Worldmap 786; mask at root depth 2, `clipDepth` 184 |
| Region box | 60, 10 | Top left | Atlas; the game's timeline keeps it offscreen at y −770.25, and the 2019 build showed it under the legend |
| Search field | 60, 68, 512 × 50 (448 below `2xl`) | Top left, aligned with the legend | Atlas (sections 6.4 and 6.5) |
| Filters toggle | 60, 128, 48 px tall | Top left, 10 px under the search field | Atlas (section 6.5) |
| Legend | 60, 186, as wide as the search field; at most to y 914 | Top left, 10 px under the toggle | Atlas; collapsible, solid fill; on a first visit open from 90 rem (1440 px) and closed below, then as the user leaves it (`atlas.legendOpen`) |
| Shortcuts | 60, 924, 136 × 42 | Bottom left | Atlas, 4 px above the Indoor maps row |
| Indoor maps | 60, 970, 42 px tall | Bottom left | The check box row (overlay 406, section 6.17) |
| Fan-work attribution | 4 px from the left and bottom edges | Bottom left | Atlas (section 6.3) |
| Quest journal toggle | right edge x 1874, top y 10, 48 px tall | Top right, on the region box's row | The game's quest box at (1874, 175), worldmap 648 |
| Quest panel | top y 68, right edge x 1874, 594 px wide; bottom inset 316 px with the overview and at least 80 px otherwise | Top right, under the toggle | Atlas (sections 6.13 and 6.19) |
| Back control and region menu | back 60, 10, 48 × 48; menu from x 112 | Top left | Atlas header (sections 6.7 and 6.16) |
| Overview and toggle | right edge x 1874, bottom y 1012 | Bottom right | Atlas overview (section 6.19) |
| Feature card | anchor bottom at y 1014, left edge x 702 | Bottom centre | Worldmap 656, where the anchor bottom was y 974 |
| Key hints | last label ends at x 1788, label baseline y 1040 | Bottom right | The game's hint module spans x 137.65 to 1788.25, with labels at y 1006 |

The vignette mask in the game starts 95.75 px from the top and −2.25 px from the left, and ends 104.25 px from the bottom and 2.25 px from the right. The picture is 2930.5 × 1053.5 px at (−524, 1) on the 1080p stage, with alpha 0.5 in the PNG. The atlas rounds the mask-relative offsets to (−522, −95) and the picture size to 2931 × 1054, then expresses both as fractions of the 1920 × 880 mask so the vignette stretches with the map.

- The 32 px caps end 32 px from the bottom, so the hints start 64 px from the bottom. The Indoor maps row ends 4 px above them, giving its 68 px inset. The journal ends at least 16 px above the hints, giving its 80 px inset when the overview is hidden. With the overview showing, the journal ends 8 px above its frame.
- The card's bottom edge sits 18 px above the hints, or 82 px from the bottom. Its box leaves 16 px below it inside the anchor (section 6.8), so the anchor inset is 82 − 16 = 66 px.
- The 42 px Indoor maps row, 4 px gap, and 42 px Shortcuts button add 88 px above the row's 68 px inset, so the group's top is 156 px from the bottom.

The desktop legend opens under its Filters toggle and scrolls only when it fills the room down to the Shortcuts button. Its height budget is the window height less 352 px: 186 px above it (the 10 px top row gutter, 48 px region box, 10 px, 50 px search field, 10 px, 48 px toggle, 10 px) and 166 px below (10 px clear of the 88 px group and its 68 px inset). At 1080p that is 728 px, at 800p 448 px. The search popup stacks above the legend with an opaque fill and keeps its own scroll budget of the window height less 537 px, with a 164 px minimum for a 23 px group label and three 47 px result rows. That gives 543 px at 1080p and 231 px at 768p.

### 9.3 Journal at 1920×1080

| Column | Edge bitmaps at x | Source |
|---|---|---|
| Quest list | 84.4 and 656.85 | game files (panel edges); the screenshot agrees to 0.5 px |
| Objectives | 690.5 and 1252.45 | same |
| Description | 1265.5 and 1827.45 | same |

The group header at (91.2, 164.7), the first quest row's box at (79.85, 230.21), rows 88.2 px apart; the detail header at (690.45, 165.05).

### 9.4 Below 64 rem: phone and small tablet

Atlas rule from the 2026-12-09 follow-up critique (M1, M2): below 64 rem the map fills the window, upright and turned, and the panels share one container instead of stacking in a scrolling page. It replaces the earlier column with a fixed or scrolling map, which left the map under half the screen once a panel was open and needed scroll handling for every panel and card.

| Part | Upright (390 × 844) | Turned (844 × 390) |
|---|---|---|
| Map | The whole window | The window right of the side panel, at full height |
| Top row | Back control, region menu and a search button, 48 px tall, 10 px from the top and sides (`--spacing-w3-top-row`, 68 px with its gutters) | The same row at the top of the side panel |
| Search | The search button swaps the row for the field and a close button; a choice, the close button or Escape in the empty field brings the row back | The same |
| Panels | Tabs Place (while a card or quest start is chosen), Quests and Filters in a bottom sheet | The same tabs in a side panel 20 rem wide (`--spacing-w3-side-panel`), solid fill, framed |
| Tracker | Over the map's top right, under the top row, while the journal is not shown | Over the map's top right |
| Level picker | In the panel beside the plan in focus (section 6.17), held below the top row and above the sheet | In the panel beside the plan in focus, on the map right of the side panel |
| Overview toggle | Above the sheet's peek, bottom right | Bottom right of the map |
| Attribution | At the end of the Filters tab | The same |

The bottom sheet is a UI SDK `Drawer`: open, non-modal (the map stays usable and focus is not trapped), not dismissible, with three heights (snap points):

- Peek, 6.5 rem (`--spacing-w3-sheet-peek`): the handle and the tab row.
- Half, 50 % of the window.
- Full, the window less the top row, so the top row and the search button stay reachable.

The handle (`layout.handle`, "Resize the panels") is a 44 px tall button: a drag moves the sheet, a press steps to the next height, the arrow keys step up and down without wrapping, and Home and End go to the peek and the full height. A scroll gesture on the content of a sheet below full raises it before the content scrolls (`expandOnScroll`). Choosing a tab raises a resting sheet to half; a press of the tab in front keeps the sheet where it is. A new card brings the Place tab to the front and raises a resting sheet to half; closing that card lowers it again, unless the user moved the sheet in between. Each tab panel scrolls inside, with 4 px of room for a focused row's outline. The drawer keeps its full height for its snap points, but what it holds ends at the screen's bottom at each height, so a wheel, a scroll into view or a list's last row reaches the end at half height too. Focus entering a tab panel of a sheet at its peek, by Tab from the tabs for one, raises it to half, so the focused control is on screen. Escape with focus inside the sheet acts as anywhere else (section 6.12): the drawer would otherwise take it.

Turned, the side panel holds the top row, the progress notice and the tabs; nothing lowers there, so the second press of `F` or `Q` shows the other tab (section 6.12). A card or the journal opens in the panel, so the map keeps its whole height and the 524 px beside a 20 rem panel at 844 × 390 (420 px at 740 × 360).

The parts that float over the map name the side they cover (`data-map-cover`, section 6.17): the top row, the tracker, and an invisible stand-in for the sheet at the height it rests at, since the sheet itself renders in the top layer. A selection or a chosen quest start comes to the middle of the part of the map no panel covers; a sheet raised, a tab changed or the journal or legend opened moves the camera only when the selected place would be covered (section 9.5).

| Screen | Map open at peek | Map open at half |
|---|---|---|
| 390 × 844 | 672 px | 354 px |
| 360 × 740 | 568 px | 302 px |
| 844 × 390 | 524 × 390 px | the same |
| 740 × 360 | 420 × 360 px | the same |

The Shortcuts button and its dialog are for keyboards: on a touch screen (`pointer: coarse`) the Shortcuts button is gone. The keys still work with a keyboard attached.

### 9.5 Map camera

Atlas rule (2026-12-09), for usability on the web: the owner found the old default, the whole region fitted inside the map, left empty bands.

- Without a camera in the URL or a stored view, the region opens covering the map, like CSS `background-size: cover`: centred on the region's extent, at the resolution where the extent fills the map on both axes (`coverResolution`), so no empty band shows on either axis.
- A covering view cannot zoom out past cover (`zoomOutLimit`), and the limit follows the map's size when the window changes. A pan may bring the centre to the extent's edge, so any place, including one under the journal or the legend, can be dragged or searched into the open middle of the map; bands may show at the edge then (OpenLayers' `constrainOnlyCenter`). Measured on the build of 2026-12-09 at 1920 × 860, the old rule, a pan stopping where the map's edge met the extent's, kept 83 of Velen's 419 pins and 79 of Skellige's 308 under the journal for good.
- The zoom levels are twice apart up from the finest view, the coarsest at the limit (`zoomLevels`); OpenLayers takes them as its `resolutions`, so a limit off the grid of powers of two does not shift the finest zoom. When the limit lies less than √2 above the next power of two, that level is dropped, so the first step from the default view is between √2 and 2√2: a wheel notch moves a third of a level, so a shorter first step made the wheel look dead (White Orchard's step was ×1.002 at 1920 × 860).
- The finest zoom is the finest artwork enlarged four times (`ENLARGEMENT`), the coarsest the coarsest artwork. Four reaches the indoor plans' own pixels in every region (section 6.17): the finest art over four against the plans' metres per pixel is Velen 0.0916 : 0.0916, White Orchard 0.061 : 0.061, Skellige 0.114 : 0.114, Toussaint 0.122 : 0.122, Kaer Morhen 0.122 : 0.244, the Isle of Mists 0.114 : 0.228, the Spiral 0.0815 : 0.163 and Vizima 0.055 : 0.195. A rule per region from the plans' pixels would need a manifest field for no visible gain. The 2026-12-09 review asked whether the outdoor zoom should stop one step earlier, since at the last step the art is enlarged four times and pixelated. Kept: in Velen, White Orchard, Skellige and Toussaint that last step is the one that reaches the plans' own pixels, so a cap would blur every plan there; a cap only where the plans reach their pixels a step earlier would change the view's steps after the plans load, and with them the cluster split and the cluster zoom. No move to an outdoor spot goes past the finest artwork's own pixels: the cluster zoom stops there (section 12) and a link to an outdoor pin at 1 m per CSS px (section 6.20). Only a move to a plan, drawn at its own pixels, and the player's own zoom go further. The cover and contain rule below still compares against the finest artwork itself. Where cover is coarser than the coarsest artwork, the coarsest wins, which still covers.
- A region whose cover would enlarge its finest artwork past its own pixels contains instead, as before: the whole region fits, bands may show, the view zooms out to the coarsest artwork and its centre may reach the extent's edge (`fitFor`). This keeps a small region sharp and zoomable on a large screen. On the build of 2026-12-09 that is Vizima on maps wider or taller than about 2050 px and the Isle of Mists on maps wider than about 2980 px or taller than about 1990 px; every other region covers a 3840 × 2160 screen. A region without artwork contains too: it has nothing to cover. The default view is chosen when the map is created; the zoom-out limit is chosen again on every change of the map's size.
- A selection keeps its place in view (finding D2 of the 2026-12-09 follow-up critique). A pin chosen in search, a focused objective and a chosen quest start come to the middle of the part of the map no panel covers, measured from the panels' `data-map-cover` sides as Go inside measures them (section 6.17), with the same 16 px gutter and 96 px least open room. A panel that opens later, the journal, the legend, a raised sheet, a tab or a card, moves the camera only when it covers a selected place that lay in the open part; a place the user panned off the map or under a panel stays there. Whether a place lay open and whether a panel now covers it are judged from each panel's own box, grown by the 16 px gutter, and the 16 px along the map's edges, not from the side it names, so a place in the strip beside the overview inset lies open and the journal opening over it moves the camera; the sides set only where the camera puts a place. A click on a pin never moves the camera, unless its card then covers it. A link with a selection opens with it in view the same way, unless it names a floor, whose fly to the plan places the view (section 6.17). A move under way, such as Go inside, is left alone. The plan in focus is read again whenever these panels change or the data that fills them arrives, since it depends on their boxes.
- A camera in the URL, or the stored view, wins over the default view. It is held to the same limits, so a link made on a larger screen opens zoomed in to cover.
- A link that selects a pin (`sel`) without a camera opens on that pin by section 6.20's zoom rule, in the open part of the map; a stored view does not win over the pin.
- Without a camera, a stored view or a selection, a region whose pins span less than half its extent on both axes opens fitted to its pins in the open part of the map, never closer than the place-name zoom, on the finest level that still holds them all. On the build of 2026-12-09 that is the Isle of Mists (its pins span 0.18 × 0.24 of the region), the Spiral (0.17 × 0.08) and Vizima (0.06 × 0.03), whose cover view showed mostly empty art; the next smallest, Kaer Morhen, spans 0.39 × 0.65 and keeps cover.

### 9.6 Spacing

One scale, checked at 1920 × 1080, 1440 × 900, 1280 × 800, 1024 × 768, 390 × 844 and 844 × 390. Classes use Tailwind's 4 px steps and the theme tokens; a px value appears only where a game measure sets it, with a pointer to its section here.

| Between | Gap | Where |
|---|---|---|
| Panels and the window's edge | 10 px (`--spacing-w3-edge-gutter`, `2.5`) | Every edge below 64 rem, and the inside of the sheet and the side panel; the desktop top row's top and the card's sides. Not the journal's right: the journal and its toggle end at the game's quest box, x 1874 at 1920 (`--spacing-w3-journal-right`, 46 px, section 9.2) |
| Stacked panels | 10 px | Search field, Filters toggle and legend; journal toggle and journal; the tab row and its panel below 64 rem |
| Grouped controls | 4 px (`1`) | The Shortcuts button over Indoor maps; the back control and the region menu; the attribution's 4 px inset |
| Rows inside a list | 4 px (`1`) | Card details, merchant and loot lists, the loot pools' rows; the card scrolls inside its height cap, so its lists stay dense |
| Card actions | one row, 10 px apart (`gap-2.5`), each as tall as the tallest | Feature card, quest-start card, quest detail; they wrap only when the row runs out |

- The desktop top row sits 10 px from the top: the back control and region box, and the journal toggle on the right, all 48 px tall, so their bottoms meet at y 58. The tracker title takes the same 48 px (`--spacing-w3-tracker-title`).
- The left column's edge is x 60 (`left-15`) for everything on it: the header, search field, Filters toggle, legend, Shortcuts button and Indoor maps row.
- The legend and search field share one width: 28 rem, and 32 rem (512 px) from `2xl` (section 6.5).
- Ruling 11's panels over the map, the journal, the feature and cluster cards, the pin tooltip and the legend, use the solid panel fill (`PANEL_SOLID`), so map labels never show through their text. The tracker over the map keeps the game's objective band, `#000000` at 0.749 (section 6.13), through which map labels show faintly, as in the game.

## 10. Accessibility

- Contrast: section 5.2. Where the game's colours fail, section 5.3.
- Focus: a 2 px solid `--w3-accent` outline at 2 px offset on every focusable element, unlayered so that the generated `outline-none` cannot remove it: 9.12:1 on a panel over the screen, 7.75:1 over the light map. Rows add their pulsing selection frame. In forced colours the outline stays.
- Forced colours: the game's frames are images and disappear; the frame becomes one `CanvasText` hairline and selected rows a 2 px `Highlight` line. Checked in Chromium's emulation only.
- Upper case: always CSS `text-transform` on sentence-case text, only where the game's code upper-cases (section 3.3). `lang` on `html` must be the active locale.
- Screen readers: decorative symbols and bitmaps are `aria-hidden`. Done, failed and hidden states have text, not only a colour. Not tested with a screen reader. Below 64 rem the sheet is a non-modal dialog named "Map panels" and the side panel a complementary region of the same name; their tabs are a tab list ("Choose a panel") whose tabs name their keys, and the handle names its action. Nothing lies under the map any more, so swipe navigation reaches only what shows.
- World view hubs take taps over at least 44 × 44 px at every size, phones and short, wide windows (740 × 360) included, the 2.5.5 size for touch: a window too short scrolls up and down instead (section 6.16). `tests/app/world-view.browser.test.tsx` checks the link's size and, with `elementFromPoint`, that a tap at its edges, corners, middle and label lands on that link and no other.
- On a touch screen (`pointer: coarse`, the `pointer-coarse` variant) every control below 64 rem and on the map is at least 44 × 44 px, the 2.5.5 size: the top row, the tabs and the handle, legend rows, legend actions, check box rows, quest and objective rows, tracker rows, search results, the cluster card's rows, the overview toggle and the About link. A check box's own box stays smaller inside its 44 px row, whose label takes the tap. `tests/routes/region-phone.browser.test.tsx` measures them under touch emulation at 390 × 844 and 844 × 390.
- WCAG 2.5.8 sets a 24 × 24 px target minimum. Desktop legend rows are 30 px and category buttons are 21 px tall. The category buttons meet the spacing exception with 2 px below and 4 px above. Legend actions are at least 35 px tall, the Indoor maps row is 42 px tall, quest rows are 91 px tall, and the main buttons and search field are 47–50 px tall.
- Page title: the selected place or quest start, the open quest and the region, most specific first, then the atlas, as "Lindenvale · Novigrad · Velen – No Man's Land – The Witcher 3 Atlas" (`app.titlePart`, `app.pageTitle`); it follows the URL, so tabs, bookmarks and history name what they show. Other pages keep "The Witcher 3 Atlas".
- Right-to-left: the game mirrors text alignment in `isArabicAligmentMode`; a full right-to-left page was not prototyped.

## 11. Fidelity

The prototype's harness (`pnpm run fidelity`) renders every element and state the atlas uses at device pixel ratios 1, 2 and 3 and compares it with the game's original. References, by group: renders of the game's model by the extraction's renderer, validated against JPEXS 26.6.0 renders of the same elements; JPEXS renders directly where JPEXS draws the element; crops of the game's screenshots where one exists. Thresholds: a pixel differs above 24/255; a group is within thresholds against its calibration at most 2 points of differing share worse and 0.005 SSIM lower; screenshot groups SSIM at least 0.80 and differing share at most 20 % at threshold 48. Text is compared by measured properties (size, colour, letter spacing, case, baseline, aligned edge); glyph differences are a font difference, expected, and are not counted. The app's own check compares the built app with the same references; its results are in section 11.6.

### 11.1 Results by group

Within thresholds of compared, at each device pixel ratio.

| Group | What it compares | @1 | @2 | @3 |
|---|---|---|---|---|
| calibration map | the harness's own error: the extraction's renderer against JPEXS at the map scale | 130/130 | 130/130 | 130/130 |
| pins map | pin symbols on the map (×1.984) against JPEXS renders | 130/130 | 130/130 | 130/130 |
| calibration legend | the same calibration at the legend scale | 130/130 | 130/130 | 130/130 |
| pins legend | pin symbols in the legend (×1.8) against JPEXS renders | 130/130 | 130/130 | 130/130 |
| calibration z20 | calibration at zoom 20 | 130/130 | — | — |
| geometry z20 | pin geometry at zoom 20 against JPEXS | 130/130 | — | — |
| model fault z20 | the model alone against JPEXS (share at most 3 %, SSIM at least 0.995) | 129/130 | — | — |
| model fault map | the same at the map scale, ratio 2 | — | 129/130 | — |
| screenshot map pins | pins on the map against the 2019 4K capture | — | 9/9 | — |
| screenshot legend icons | legend icons against the 2019 capture | — | 5/5 | — |
| screenshot legend rows (DOM) | the legend rows' icon area on the map screen against the 2019 capture | — | 5/5 | — |
| calibration bitmap and text pins map | the six bitmap and text symbols: the canvas against JPEXS's render of the same model, map scale | 6/6 | 6/6 | 6/6 |
| bitmap and text pins map | the six against JPEXS renders of the game's frames (×1.984) | 5/6 | 5/6 | 6/6 |
| model fault bitmap and text pins | the six's model alone against JPEXS, every scale and ratio (share at most 3 %, SSIM at least 0.995) | 30/36 | — | — |
| calibration bitmap and text pins legend | the same calibration at the legend scale | 6/6 | 6/6 | 6/6 |
| bitmap and text pins legend | the six in the legend (×1.8) against JPEXS renders | 5/6 | 6/6 | 5/6 |
| calibration ui parts | the extraction's renderer against JPEXS for interface parts | 57/63 | 57/63 | 50/63 |
| ui parts vs JPEXS | the prototype's interface parts against JPEXS renders | 42/49 | 47/49 | 47/49 |
| render validation vs JPEXS | the model renders used as references, against JPEXS | 35/47 | 37/47 | 42/47 |
| calibration composites | the model render against itself through the harness | 92/92 | 92/92 | 92/92 |
| composites vs model render | every element and state of the prototype against the model render | 89/92 | 89/92 | 91/92 |
| screenshot ui elements | design-time elements against the 2019 screenshots | — | 2/9 | — |
| app pins map | the app's 130 vector symbols on `/design` at the map scale against JPEXS renders (section 11.6) | 130/130 | 130/130 | 130/130 |
| app pins legend | the same at the legend scale | 130/130 | 130/130 | 130/130 |
| app bitmap and text pins map | the app's six bitmap and text symbols at the map scale against JPEXS renders | 5/6, open 1 | 5/6, open 1 | 5/6, open 1 |
| app bitmap and text pins legend | the same at the legend scale | 5/6, open 1 | 5/6, open 1 | 5/6, open 1 |
| app composites vs model render | the app's frames, interface symbols and selected pins against the model render | 185/186, open 1 | 185/186, open 1 | 185/186, open 1 |
| app ui parts vs JPEXS | the app's interface symbols and frame corners against JPEXS renders of the game's sprites | 18/18 | 18/18 | 18/18 |

The app rows count the run before the collectibles. The collectibles run (section 11.6) added HollowTree and Beehive, which raised the app's pins at the map and legend scales to 132 of 132 at every ratio.

### 11.2 Map symbols

| Symbols | Reference | @1 | @2 | @3 | Numbers (median share, lowest SSIM, over the ratios) |
|---|---|---|---|---|---|
| 130 vector symbols, map ×1.984 | JPEXS render | 130/130 | 130/130 | 130/130 | 7.86 %, 0.8687 |
| 130 vector symbols, legend ×1.8 | JPEXS render | 130/130 | 130/130 | 130/130 | 9.43 %, 0.7852 |

The model alone against JPEXS (model fault) is within for 129 of 130 symbols; QuestAvailableBaW is outside because the model has no filters and the game draws that symbol with a glow (section 4.5), which the canvas adds.

Since Plan 04 Task 7 the extractor reads both of the movie's filters, QuestAvailableBaW's glow and QuestReturn's drop shadow, into the model as `Filter` layers; the extractor writes them into the pins' pictures (Plan 04 Task SVG). The prototype's model above had no filters, so the phase 1 and 2 numbers for QuestAvailableBaW were measured with the glow the canvas added. Plan 04 Task 16 measures the file's glow.

The six symbols that are not vector shapes (section 7.5), against JPEXS renders of the game's frames, each judged against its own calibration (the canvas against JPEXS's render of the same model). Numbers are share / SSIM at ratios 1, 2 and 3.

| Symbol | Scale | @1 | @2 | @3 | Model alone | Cause when outside |
|---|---|---|---|---|---|---|
| Enemy | map ×1.984 | within, 0.00 % / 0.9865 | within, 0.00 % / 0.9913 | within, 0.00 % / 0.9894 | within (worst 0.00 %) |  |
| Enemy | legend ×1.8 | within, 0.00 % / 0.9898 | within, 0.00 % / 0.9889 | within, 0.00 % / 0.9883 | within (worst 0.00 %) |  |
| EnemyDead | map ×1.984 | within, 4.51 % / 0.9899 | within, 2.63 % / 0.9916 | within, 1.36 % / 0.9894 | within (worst 0.00 %) |  |
| EnemyDead | legend ×1.8 | within, 4.33 % / 0.9901 | within, 4.03 % / 0.9797 | within, 1.70 % / 0.9889 | within (worst 0.00 %) |  |
| HorseRacingNPC | map ×1.984 | within, 0.00 % / 0.9871 | within, 0.00 % / 0.9876 | within, 0.00 % / 0.9882 | within (worst 0.00 %) |  |
| HorseRacingNPC | legend ×1.8 | within, 0.00 % / 0.9854 | within, 0.00 % / 0.9869 | within, 0.00 % / 0.9863 | within (worst 0.00 %) |  |
| QuestObjective | map ×1.984 | within, 18.02 % / 0.9529 | within, 9.62 % / 0.9551 | within, 9.21 % / 0.9655 | within (worst 0.00 %) |  |
| QuestObjective | legend ×1.8 | within, 22.59 % / 0.9516 | within, 13.41 % / 0.9435 | within, 10.93 % / 0.9781 | within (worst 0.00 %) |  |
| QuestObjectiveOther | map ×1.984 | within, 18.02 % / 0.9634 | within, 9.62 % / 0.9595 | within, 9.21 % / 0.9667 | within (worst 0.00 %) |  |
| QuestObjectiveOther | legend ×1.8 | within, 22.59 % / 0.9577 | within, 13.41 % / 0.9500 | within, 10.93 % / 0.9784 | within (worst 0.00 %) |  |
| QuestReturn | map ×1.984 | **outside**, 47.37 % / 0.7763 | **outside**, 31.76 % / 0.9324 | within, 21.70 % / 0.9540 | **outside**, 9.90 %–30.88 % | The drop shadow. JPEXS draws the same filter differently under the game's text field than under the same glyph as a shape: the two JPEXS renders differ by 9.90–30.89 % of pixels with the filter and by 3.11 % (map @1) and 3.23 % (map @2) without it, so the glyph and its layout match and the shadow does not. JPEXS's blur also reaches further right and down than left and up (a test square at the QuestReturn values: 1 px on the left and top, 3–4 px on the right and bottom at the map zoom), while the canvas centres it, as a distance of 0 asks. Neither is known to be Scaleform's; a capture of the running game would settle it. Within at map @3 and legend @2. |
| QuestReturn | legend ×1.8 | **outside**, 46.07 % / 0.7708 | within, 24.68 % / 0.9309 | **outside**, 24.51 % / 0.9534 | **outside**, 12.43 %–30.89 % | The drop shadow. JPEXS draws the same filter differently under the game's text field than under the same glyph as a shape: the two JPEXS renders differ by 9.90–30.89 % of pixels with the filter and by 3.11 % (map @1) and 3.23 % (map @2) without it, so the glyph and its layout match and the shadow does not. JPEXS's blur also reaches further right and down than left and up (a test square at the QuestReturn values: 1 px on the left and top, 3–4 px on the right and bottom at the map zoom), while the canvas centres it, as a distance of 0 asks. Neither is known to be Scaleform's; a capture of the running game would settle it. Within at map @3 and legend @2. |

### 11.3 Elements and states

Numbers are the worst over the ratios compared: the share of pixels differing by more than 24/255 (48/255 against screenshots) and the lowest SSIM. A cause is given for every element outside its thresholds.

| Element | State | Reference | Result @1 / @2 / @3 | Numbers | Cause when outside |
|---|---|---|---|---|---|
| frame.changeMenuArrow | over | model render | within / within / within | share 0.00 %, SSIM 0.9990 |  |
| frame.changeMenuArrow | over | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9974 |  |
| frame.changeMenuArrow | up | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| frame.changeMenuArrow | up | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9982 |  |
| frame.closeX | down | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| frame.closeX | down | JPEXS render | within / within / within | share 1.72 %, SSIM 0.9953 |  |
| frame.closeX | over | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| frame.closeX | over | JPEXS render | within / within / within | share 2.30 %, SSIM 0.9949 |  |
| frame.closeX | up | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| frame.closeX | up | JPEXS render | within / within / within | share 1.72 %, SSIM 0.9953 |  |
| frame.topTab | disabled | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| frame.topTab | selected_up | model render | within / within / within | share 0.70 %, SSIM 0.9998 |  |
| frame.topTab | up | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| icons.mouse | left | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| icons.mouse | left | JPEXS render | within / within / within | share 2.69 %, SSIM 0.9971 |  |
| icons.mouse | middle | model render | within / within / within | share 0.00 %, SSIM 0.9982 |  |
| icons.mouse | middle | JPEXS render | within / within / within | share 2.76 %, SSIM 0.9969 |  |
| icons.mouse | pan | model render | within / within / within | share 1.48 %, SSIM 0.9906 |  |
| icons.mouse | pan | JPEXS render | **outside** / **outside** / **outside** | share 17.45 %, SSIM 0.9550 | The movie embeds its own bitmap for this icon; the prototype draws the texture atlas's bitmap (`texture.cache`), whose pixels differ (red channel MAE 19.7 at ratio 1) |
| icons.mouse | right | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| icons.mouse | right | JPEXS render | within / within / within | share 2.72 %, SSIM 0.9970 |  |
| icons.mouse | scroll | model render | within / within / within | share 0.96 %, SSIM 0.9930 |  |
| icons.mouse | scroll | JPEXS render | **outside** / **outside** / **outside** | share 89.84 %, SSIM 0.0937 | The movie's frame 6 holds a placeholder (a white disc and a red marker, visible in the JPEXS render); the game puts the scroll icon from the texture atlas there at run time, as the prototype does. The reference is not the run-time look |
| journal selection (112) | frame 1, alpha 1 | JPEXS render | **outside** / within / within | share 34.18 %, SSIM 0.9987 | Ratio 1 only: the 1.15 px rings are 1.15 device px wide at ratio 1, and the two renderers spread each ring's anti-aliasing over two rows differently (share 34.18 % against a calibration of 28.64 %); within at ratios 2 and 3 and at the pulse's low frame |
| journal selection (112) | frame 17, alpha 0.398 | JPEXS render | within / within / within | share 0.36 %, SSIM 0.9990 |  |
| journal.titleStroke | main (crop journal-detail-header) | 2019 screenshot | — / **outside** / — | share 26.88 %, SSIM 0.5245 | The 2019 capture shows a different quest type band behind the header; not settled without a capture of build 5.0 |
| journal.groupHeader | up (crop journal-header-closed) | 2019 screenshot | — / within / — | share 2.80 %, SSIM 0.9741 |  |
| journal.groupHeader | open_main (crop journal-header-open) | 2019 screenshot | — / within / — | share 0.11 %, SSIM 0.9687 |  |
| journal.questRow | selected_tracked_new (crop journal-quest-row) | 2019 screenshot | — / **outside** / — | share 34.46 %, SSIM 0.8500 | A different crest in the 2019 capture, the row gradient and second line 8–11 levels brighter there, and the run-time list layout against the design-time state |
| journal.crests | panel_journal_filters_area_any | model render | within / within / within | share 0.00 %, SSIM 0.9994 |  |
| journal.crests | panel_journal_filters_area_any | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9978 |  |
| journal.crests | panel_journal_filters_area_bob | model render | within / within / within | share 0.00 %, SSIM 0.9972 |  |
| journal.crests | panel_journal_filters_area_bob | JPEXS render | within / within / within | share 0.80 %, SSIM 0.9976 |  |
| journal.crests | panel_journal_filters_area_kaer_morhen | model render | within / within / within | share 0.00 %, SSIM 0.9995 |  |
| journal.crests | panel_journal_filters_area_kaer_morhen | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9978 |  |
| journal.crests | panel_journal_filters_area_no_mans_land | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| journal.crests | panel_journal_filters_area_no_mans_land | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9981 |  |
| journal.crests | panel_journal_filters_area_prolgue_village | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| journal.crests | panel_journal_filters_area_prolgue_village | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9983 |  |
| journal.crests | panel_journal_filters_area_skellige | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| journal.crests | panel_journal_filters_area_skellige | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9978 |  |
| journal.crests | panel_journal_filters_area_velen | model render | within / within / within | share 0.00 %, SSIM 0.9994 |  |
| journal.crests | panel_journal_filters_area_velen | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9976 |  |
| journal.crests | panel_journal_filters_area_wyzima | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| journal.crests | panel_journal_filters_area_wyzima | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9978 |  |
| journal.dropDownArrows | closed | model render | within / within / within | share 0.00 %, SSIM 0.9990 |  |
| journal.dropDownArrows | closed | JPEXS render | within / within / within | share 4.22 %, SSIM 0.9838 |  |
| journal.dropDownArrows | opened | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| journal.dropDownArrows | opened | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9979 |  |
| journal.groupHeader | contract | model render | within / within / within | share 0.00 %, SSIM 0.9999 |  |
| journal.groupHeader | down | model render | within / within / within | share 0.05 %, SSIM 0.9999 |  |
| journal.groupHeader | focused | model render | within / within / within | share 0.30 %, SSIM 0.9997 |  |
| journal.groupHeader | open_main | model render | within / within / within | share 0.08 %, SSIM 0.9998 |  |
| journal.groupHeader | over | model render | within / within / within | share 0.05 %, SSIM 0.9999 |  |
| journal.groupHeader | secondary | model render | within / within / within | share 0.00 %, SSIM 0.9999 |  |
| journal.groupHeader | selected_up | model render | within / within / within | share 0.08 %, SSIM 0.9999 |  |
| journal.groupHeader | treasurehunt | model render | within / within / within | share 0.00 %, SSIM 0.9999 |  |
| journal.groupHeader | up | model render | within / within / within | share 0.05 %, SSIM 0.9999 |  |
| journal.listTypeHeader | contract | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| journal.listTypeHeader | contract | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9983 |  |
| journal.listTypeHeader | main | model render | within / within / within | share 0.00 %, SSIM 0.9982 |  |
| journal.listTypeHeader | main | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9964 |  |
| journal.listTypeHeader | secondary | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| journal.listTypeHeader | secondary | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9975 |  |
| journal.listTypeHeader | treasurehunt | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| journal.listTypeHeader | treasurehunt | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9958 |  |
| journal.objectiveRow | done | model render | within / within / within | share 3.82 %, SSIM 0.9949 |  |
| journal.objectiveRow | failed | model render | within / within / within | share 4.81 %, SSIM 0.9916 |  |
| journal.objectiveRow | over | model render | within / within / within | share 0.00 %, SSIM 0.9982 |  |
| journal.objectiveRow | selected_up | model render | within / within / within | share 0.00 %, SSIM 0.9999 |  |
| journal.objectiveRow | tracked | model render | within / within / within | share 25.54 %, SSIM 0.8713 |  |
| journal.objectiveRow | up | model render | within / within / within | share 0.00 %, SSIM 0.9999 |  |
| journal.questRow | completed | model render | within / within / within | share 1.62 %, SSIM 0.9989 |  |
| journal.questRow | contract | model render | within / within / within | share 0.73 %, SSIM 0.9990 |  |
| journal.questRow | down | model render | within / within / within | share 0.42 %, SSIM 0.9998 |  |
| journal.questRow | failed | model render | within / within / within | share 0.48 %, SSIM 0.9995 |  |
| journal.questRow | new | model render | within / within / within | share 0.60 %, SSIM 0.9994 |  |
| journal.questRow | over | model render | within / within / within | share 0.75 %, SSIM 0.9983 |  |
| journal.questRow | secondary | model render | within / within / within | share 0.75 %, SSIM 0.9990 |  |
| journal.questRow | selected_tracked_new | model render | within / within / within | share 1.92 %, SSIM 0.9986 |  |
| journal.questRow | tracked | model render | within / within / within | share 3.25 %, SSIM 0.9966 |  |
| journal.questRow | treasurehunt | model render | within / within / within | share 0.75 %, SSIM 0.9990 |  |
| journal.questRow | up | model render | within / within / within | share 0.76 %, SSIM 0.9994 |  |
| journal.scrollArrow | up | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| journal.scrollArrow | up | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9992 |  |
| journal.scrollBar | f0 | model render | within / within / within | share 0.06 %, SSIM 0.9999 |  |
| journal.scrollThumb | up | JPEXS render | within / within / within | share 4.48 %, SSIM 0.9981 |  |
| journal.titleStroke | contract | model render | within / within / within | share 0.43 %, SSIM 0.9995 |  |
| journal.titleStroke | contract | JPEXS render | **outside** / within / within | share 0.98 %, SSIM 0.9878 | As main: ratio 1 only, share 0.94 % |
| journal.titleStroke | main | model render | within / within / within | share 0.43 %, SSIM 0.9998 |  |
| journal.titleStroke | main | JPEXS render | **outside** / within / within | share 2.48 %, SSIM 0.9789 | Ratio 1 only (within at 2 and 3), share 2.48 %: attributed to the band bitmap being resampled once at the stretched size, where JPEXS resamples per nine-slice cell |
| journal.titleStroke | secondary | model render | within / within / within | share 0.43 %, SSIM 0.9998 |  |
| journal.titleStroke | secondary | JPEXS render | **outside** / within / within | share 0.98 %, SSIM 0.9847 | As main: ratio 1 only, share 0.95 % |
| journal.titleStroke | treasurehunt | model render | within / within / within | share 0.43 %, SSIM 0.9993 |  |
| journal.titleStroke | treasurehunt | JPEXS render | **outside** / within / within | share 0.98 %, SSIM 0.9868 | As main: ratio 1 only, share 0.94 % |
| frame.closeX | up (crop map-close-x) | 2019 screenshot | — / **outside** / — | share 17.06 %, SSIM 0.4490 | The 2019 top bar differs from build 5.0's (the screenshot predates the tab row) |
| map.filterRow | up (crop map-legend-row) | 2019 screenshot | — / **outside** / — | share 64.12 %, SSIM 0.8522 | The comparison uses the design-time band (348.5 px); the game sizes the band to the label at run time, and the band is translucent over a map that differs |
| map.tooltip | f0 (crop map-tooltip) | 2019 screenshot | — / **outside** / — | share 28.87 %, SSIM 0.8811 | Translucent panel over a different map; the design-time height 280.92 px against the run-time height computed from the text |
| map.questTrackerItem | f0 (crop map-tracker-objective) | 2019 screenshot | — / **outside** / — | share 46.76 %, SSIM 0.9280 | Design-time band width against the run-time width (70 + textWidth); translucent band over a different map |
| map.worldMapButton | f0 (crop map-world-button) | 2019 screenshot | — / **outside** / — | share 18.95 %, SSIM 0.6344 | The game's code shrinks the button's frame at run time; the 2019 frame's left edge is 63 px further right |
| map.filterRow | disabled_icon | model render | within / within / within | share 0.16 %, SSIM 0.9999 |  |
| map.filterRow | selected_up | model render | within / within / within | share 0.28 %, SSIM 0.9999 |  |
| map.filterRow | up | model render | within / within / within | share 0.82 %, SSIM 0.9994 |  |
| map.frame595 (595) | native | JPEXS render | within / within / within | share 1.69 %, SSIM 0.9993 |  |
| map.frame595 | f0 | model render | within / within / within | share 1.32 %, SSIM 0.9998 |  |
| map.frame790 (790) | native | JPEXS render | within / within / within | share 1.69 %, SSIM 0.9993 |  |
| map.frame790 | f0 | model render | within / within / within | share 1.18 %, SSIM 0.9996 |  |
| map.nameBanner | f0 | model render | within / within / within | share 1.43 %, SSIM 1.0000 |  |
| map.objSelector | f0 | model render | within / within / within | share 5.73 %, SSIM 0.9931 |  |
| map.objSelector | selected | model render | **outside** / within / within | share 8.15 %, SSIM 0.9947 | As questSelector/selected: the track indicator's sub-pixel strokes (ratio 1 only) |
| map.panelFrame (616) | native | JPEXS render | within / within / within | share 1.69 %, SSIM 0.9993 |  |
| map.panelFrame | f0 | model render | within / within / within | share 1.69 %, SSIM 0.9996 |  |
| map.pinGlow | f0 | model render | within / within / within | share 2.47 %, SSIM 0.9957 |  |
| map.pinGlow | f0 | JPEXS render | within / within / within | share 9.83 %, SSIM 0.9844 |  |
| map.pinGlow | f8 | model render | within / within / within | share 2.57 %, SSIM 0.9943 |  |
| map.pinGlow | f8 | JPEXS render | within / within / within | share 9.71 %, SSIM 0.9883 |  |
| map.questSelector | f0 | model render | within / within / within | share 1.89 %, SSIM 0.9941 |  |
| map.questSelector | selected | model render | **outside** / **outside** / within | share 9.27 %, SSIM 0.9947 | The only differing region is the track indicator (sheet): its strokes are thinner than one device pixel and are drawn at least one device pixel wide, as Flash draws them; the frame and band match |
| map.questTrackerItem | f0 | model render | within / within / within | share 5.73 %, SSIM 0.9931 |  |
| map.scrollThumb | over | model render | within / within / within | share 0.00 %, SSIM 0.9999 |  |
| map.scrollThumb | over | JPEXS render | within / within / within | share 2.05 %, SSIM 0.9999 |  |
| map.scrollThumb | up | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| map.scrollThumb | up | JPEXS render | within / within / within | share 2.05 %, SSIM 0.9994 |  |
| map.selectionPulse (611) | frame 1, alpha 1 | JPEXS render | within / within / within | share 29.76 %, SSIM 0.9988 |  |
| map.selectionPulse (611) | frame 15, alpha 0.398 | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9991 |  |
| map.selectionPulse | f0 | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| map.tooltip | f0 | model render | within / **outside** / within | share 2.40 %, SSIM 0.9990 | Ratio 2 only, share 2.40 % against 0.27 % + 2: the tracked tag's track indicator (sub-pixel strokes); the untracked state, without it, is within |
| map.tooltip | untracked | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| map.trackIndicator | f0 | model render | within / within / within | share 76.24 %, SSIM 0.8774 |  |
| map.trackIndicator | f0 | JPEXS render | within / within / within | share 32.08 %, SSIM 0.9894 |  |
| map.worldMapButton | f0 | model render | **outside** / **outside** / **outside** | share 3.42 %, SSIM 0.9985 | One differing region, a single device-pixel row at the bottom of the key cap (sheet), share 2.04–3.42 %, SSIM at least 0.9985: the key cap's bottom line lands on a different device row |
| shared.buttonEx | over | model render | within / within / within | share 0.00 %, SSIM 0.9990 |  |
| shared.buttonEx | over | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9975 |  |
| shared.buttonEx | up | model render | within / within / within | share 0.00 %, SSIM 0.9990 |  |
| shared.buttonEx | up | JPEXS render | within / within / within | share 0.00 %, SSIM 0.9975 |  |
| shared.checkbox | off | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| shared.checkbox | off | JPEXS render | within / within / within | share 14.13 %, SSIM 0.9982 |  |
| shared.checkbox | on | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| shared.checkbox | on | JPEXS render | within / within / within | share 9.91 %, SSIM 0.9977 |  |
| shared.checkboxRow | selected_up | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| shared.checkboxRow | up | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| shared.dialog | f0 | model render | within / within / within | share 0.26 %, SSIM 0.9990 |  |
| shared.keyboardButton | f0 | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| shared.keyCap | over | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| shared.keyCap | over | JPEXS render | within / within / within | share 9.56 %, SSIM 0.9978 |  |
| shared.keyCap | release | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |
| shared.keyCap | release | JPEXS render | within / within / within | share 9.56 %, SSIM 0.9976 |  |
| shared.keyCap | up | model render | within / within / within | share 0.06 %, SSIM 0.9999 |  |
| shared.keyCap | up | JPEXS render | within / within / within | share 9.56 %, SSIM 0.9973 |  |
| shared.textInput | f0 | model render | within / within / within | share 0.00 %, SSIM 1.0000 |  |

### 11.4 Text

66 text fields of the model. Properties (size, colour, letter spacing, case): 66 of 66 match. Positions (the largest deviation over ratios 1, 2 and 3), against a tolerance derived from the measuring method on the reference alone (cap top 1.50 px, baseline 0.67 px, aligned edge 0.67 px): 52 of 65 measurable fields within. Glyph shapes and ink widths differ: a font difference, expected, not counted.

| Field | Outside by | Cause |
|---|---|---|
| map.filterRow/up mcArrowsContainer/tfCounter | aligned edge +1.00 px | Centred digits 7 % wider in the atlas face: the ink's centre moves by 1 device px at ratio 1 and 0.5 px at ratios 2 and 3 (font difference) |
| map.filterRow/disabled_icon mcArrowsContainer/tfCounter | aligned edge +1.00 px | Centred digits 7 % wider in the atlas face: the ink's centre moves by 1 device px at ratio 1 and 0.5 px at ratios 2 and 3 (font difference) |
| map.tooltip/f0 txtDescription | baseline -1.00 px | Ratio 1 only (1 device px, the measuring step at ratio 1); 0.5 px or less at ratios 2 and 3 |
| map.tooltip/f0 txtTracked | aligned edge +1.00 px | Left edge 1 device px at ratio 1, 0.5 and 0.33 px at 2 and 3: the left side bearing of the first capital in the two faces (font difference) |
| journal.questRow/down tfSecondLine | baseline +1.00 px | Not isolated. The field's place is the same as in the up state in the model and in the prototype, and the up state is within; the pressed state adds the selection under the field, which changes which pixels pass the ink threshold |
| journal.questRow/down textField | baseline +1.00 px | As tfSecondLine: 1 device px at ratio 1, 0.5 and 0.33 px at 2 and 3; not isolated |
| journal.groupHeader/over textField | baseline +1.00 px | Ratio 1 only (1 device px); within at 2 and 3. The hover band is brighter under the label |
| journal.objectiveRow/over textField | baseline +1.00 px | Baseline 1 device px at ratio 1 only; cap top −1 px at all ratios: the dense-band rule measures a cap height of 15–15.5 px in the reference and 16.3–17 px in the prototype (the faces spread ink differently) |
| shared.keyboardButton/f0 textField | baseline +1.00 px | The key letter sits 0.5–0.67 px lower at ratios 2 and 3 (1 device px at ratio 1). Not isolated |
| shared.checkboxRow/up textField | cap top -6.00 px | The dense-band rule finds the x-height in the reference and the cap top in the prototype (measured cap height 12 against 16–18 px) because the faces spread ink differently over "Missing Ingredients", which has two capitals; the baseline matches (0.00 px) |
| shared.checkboxRow/selected_up textField | cap top -6.00 px | As up: the dense-band rule picks the x-height in one face and the cap top in the other; baseline −0.33 px |
| frame.topTab/up txtLabel | cap top -3.00 px | Ratio 1 only: at 16 px the dense-band rule measures a cap height of 9 px in the reference and 12 px in the prototype; at ratios 2 and 3 the deviation is 0.67 px or less |
| frame.topTab/disabled txtLabel | baseline +1.00 px, aligned edge -1.00 px | A #000000 label on the dark tab: the ink threshold catches only part of each anti-aliased edge; 1 device px at ratio 1 and at most 1 px at ratio 2 |

The app's pin label against the game's field, `tfLabel` of StaticMapPinBase (worldmap 567), measured on the map's canvas at ratio 4 (Plan 04 Task 16), not on `/design`. The `/design` box `pins/label/rest` (exempt from the pixel comparison, section 11.6) is a CSS sample, `w3-pin-label`: the same 23 px under `font-size-adjust: cap-height 0.707` (at 230 px its capitals measure 163 px, where the canvas's `fontScale` gives 162.61), colour and two shadows of 0.71 px offset and 1.73 px blur, which Chromium draws within 1 level of the canvas's at ratios 1 to 4 (Plan 04 Task SVG fix round 1). It differs from the map only in place: it sits in a CSS line box at the box's top left, not 34.68 px below a pin's point.

| Property | Game | App | Result |
|---|---|---|---|
| Size | 23 px | 23 px × `fontScale` 1.077 (section 7.3): capitals 16.25 px tall, the game face's 0.707 × 23 = 16.26 | match |
| Colour | `#ffffff` | `#ffffff` (`--w3-pin-label`) | match |
| Letter spacing | 0 | 0 | match |
| Case | as written (`htmlText`) | as written | match |
| Alignment | centred on x −2 from the pin's point | ink centred 2.13 px left of the point (the face's side bearings) | match |
| Baseline | 34.68 px below the pin's point | 34.68 px | match |
| Shadow | drop shadow `#000000`, blur 2 × 2 in 3 passes, distance 1 at 45°, strength 2.0078 | σ 0.866 px, offset 1 px at 45°, drawn twice | approximated (section 13) |

The first version set the label 22 px, at the face's own cap height, centred under the symbol's view box and 1 px below it, with a shadow of σ 1 px.

### 11.5 Whole screens

The map and journal screens at 1920 × 1080, ratios 1 and 2, against the model's screens; regions judged with the screenshot thresholds: 18 of 18 within.

| Screen | Ratio | Region | Share | SSIM | Result |
|---|---|---|---|---|---|
| map | 1 | pin category button: frame and arrows | 0.00 % | 1.0000 | within |
| map | 1 | legend rows 1-6: right arrows | 0.00 % | 0.9996 | within |
| map | 1 | top band | 0.52 % | 0.9937 | within |
| map | 1 | bottom band | 0.00 % | 1.0000 | within |
| map | 2 | pin category button: frame and arrows | 0.00 % | 1.0000 | within |
| map | 2 | legend rows 1-6: right arrows | 0.00 % | 0.9991 | within |
| map | 2 | top band | 0.52 % | 0.9914 | within |
| map | 2 | bottom band | 0.00 % | 1.0000 | within |
| journal | 1 | left column frame | 0.46 % | 0.9426 | within |
| journal | 1 | middle column frame | 1.44 % | 0.9655 | within |
| journal | 1 | right column frame | 0.00 % | 0.9993 | within |
| journal | 1 | parchment and seal (journalRootBg) | 0.07 % | 0.9983 | within |
| journal | 1 | top band | 0.00 % | 0.9998 | within |
| journal | 2 | left column frame | 0.42 % | 0.9473 | within |
| journal | 2 | middle column frame | 1.15 % | 0.9737 | within |
| journal | 2 | right column frame | 0.00 % | 0.9994 | within |
| journal | 2 | parchment and seal (journalRootBg) | 0.08 % | 0.9983 | within |
| journal | 2 | top band | 0.00 % | 0.9998 | within |

### 11.6 The app

`pnpm run fidelity` (`tools/fidelity/run.ts`, Plan 04 Task 16) compares the built app's boxes on `/design` with the same references by the method above: the same pixel threshold, registration, footprint, window and SSIM options (`tools/fidelity/metrics.ts`), and the same thresholds. The references and their calibration numbers are in a folder outside the repository, named by `ATLAS_FIDELITY_REFERENCE`, whose `manifest.json` has the form of `tools/fidelity/manifest.ts`. Where that form differs from the form in the plan's Task 16 brief:

- An entry's calibration numbers are keyed by ratio, and each key is optional. A record with the keys 1, 2 and 3 would otherwise need all three. The check refuses an entry that lacks the numbers of one of its own ratios, and an entry that lists a ratio twice.
- `exclude`: rectangles made transparent before comparing, in CSS px of the compared images, scaled by the ratio and rounded outward to whole device pixels. They are blanked in both images, or only in the app's against an opaque reference. They hold the text and run-time content that the prototype blanked, because glyph differences are not counted (above; text is compared by its properties, section 11.4).
- `background`: the colour put behind both images. Without it the background is the prototype's: the map's base colour `#8a7350` for a transparent reference, and the median of the outer 2 px ring of an opaque one.
- `targetCrop`: the part of the app's capture that is compared, in CSS px scaled by the ratio. It removes the 12 px padding round a `/design` box, so the reference keeps its own canvas.
- `exemptions`: boxes that are not compared, each named with the section that says why. The coverage rule counts them as covered. `results.md` lists each with its reason under its own heading, the console counts them, and an exemption for a box that is not on `/design` fails the run. They are the cluster badge (`pins/badge/rest`), the single-category cluster's count box (`pins/cluster-one-type/rest`) and the level badges (`pins/level-below/rest`, `pins/level-above/rest`), which have no original (section 12), and the pin label (`pins/label/rest`), which is text (sections 7.2 and 11.4).

An entry judged against a screenshot (fixed thresholds) is compared as opaque; every other entry is judged against its calibration.

Scope: fidelity is per element. Every game element on `/design` is compared on its own: the pins (map, legend and selected), the frames, the interface symbols, the world view's hub icons (`world/<hub>/rest`, section 6.16; the `world/<hub>/hover` boxes left `/design` with the hover pictures on 2026-12-09, and their seven manifest entries are no longer built), and the interface parts JPEXS exported. The composite boxes and the screens are the atlas's own layout, built from game elements; they are not fidelity targets, because the atlas adds features the game does not have. The composites left out are `legend/row/*`, `keys/hint/rest`, `dialog/checkRow/*`, `dialog/shortcuts/rest`, `shell/tab/selected`, `shell/region-name/rest`, `shell/world-link/rest`, `card/feature/rest`, and the other composite boxes of `/design` (buttons, search, quest panel). Their geometry is tested against the game's fields instead (the drawing fixes below). The groups `app screens` and `app screenshot map pins` are not built for the same reason; the pins are compared per element against JPEXS renders.

The check ran on 2026-12-09 against this branch's build with the real game's extraction, with 476 entries built from `reference/ui-reference/`, at ratios 1, 2 and 3, last after Plan 04 Task SVG moved every game element from the app's canvas to the extractor's SVG and WebP files (sections 4.3 and 7.1, docs/data-sources.md Art files). Within of compared, and open:

| Group | @1 | @2 | @3 |
|---|---|---|---|
| app pins map | 130/130 | 130/130 | 130/130 |
| app bitmap and text pins map | 5/6, open 1 | 5/6, open 1 | 5/6, open 1 |
| app pins legend | 130/130 | 130/130 | 130/130 |
| app bitmap and text pins legend | 5/6, open 1 | 5/6, open 1 | 5/6, open 1 |
| app composites vs model render | 185/186, open 1 | 185/186, open 1 | 185/186, open 1 |
| app ui parts vs JPEXS | 18/18 | 18/18 | 18/18 |

The collectibles run below raised app pins map and app pins legend to 132/132 at each ratio.

1,419 of 1,428 comparisons are within; none is outside; 9 are open, all QuestReturn's: the same counts as the canvas's run before Task SVG. Its entries carry the open cause: "QuestReturn's drop shadow: JPEXS draws this filter differently under a text field than under a shape, and neither JPEXS's blur nor the canvas's is known to be Scaleform's; a capture of the running game would settle it." (The cause is the manifest's, written while the canvas drew the pins; the blur is now the SVG filter's.) Share / SSIM, and the thresholds an entry passes beyond when it does:

| Entry | @1 | @2 | @3 |
|---|---|---|---|
| pins/QuestReturn/map | 48.68 % / 0.7814 (share above 30.19 %, SSIM below 0.8088) | 30.58 % / 0.9402 (share above 29.13 %) | 21.04 % / 0.9575 (within) |
| pins/QuestReturn/legend | 45.45 % / 0.7722 (SSIM below 0.8144) | 26.77 % / 0.9299 (within) | 25.23 % / 0.9560 (share above 20.90 %) |
| pins/QuestReturn/selected | 4.01 % / 0.9384 (within) | 2.47 % / 0.9898 (within) | 1.64 % / 0.9931 (within) |

Collectibles (docs/data-sources.md, Collectibles), checked on 2026-12-09 against a real extraction of the same build, with six entries that the reference builder writes (`build/collectibles.ts`, used by `build/pins.ts` and `build/selected.ts`). `pins/HollowTree/{map,legend,selected}` are the Container's references and calibrations, because the picture is that frame. `pins/Beehive/map` and `legend` are the honeycomb icon read from the game's texture cache through the app's extractor, resampled bilinearly at device pixel centres with the edges weighted by the area covered (section 4.3 describes the game's bitmaps that way), 320 twips across on the anchor. No JPEXS render exists for an icon the movie lacks, so they have no calibration room: the margin alone judges them (share 2 %, SSIM 0.005). `pins/Beehive/selected` is the glow of every selected pin under that render, with the glow's calibration as the looser part. Since the extraction stores no view boxes for interface elements any more, the builder reads them through the app's own extractor (`appUiElements` in `build/common.ts`); a full rebuild with `ATLAS_APP=<an app checkout whose public/ holds a real extraction> node build/build.ts` reproduced the other 490 entries byte for byte. The rebuild works only in the order merge, extract, rebuild: the builder writes the six entries only when the `public/` that `ATLAS_APP` names holds HollowTree and Beehive symbols, and a checkout without them drops the six silently, so the next run fails on boxes it does not compare. All 18 comparisons are within: HollowTree map 9.94 / 2.56 / 0.91 %, legend 12.28 / 3.16 / 4.33 %, selected 1.28 / 0.31 / 0.09 % at ratios 1, 2 and 3; Beehive map and legend 0.00 % with SSIM 0.9999 or more, selected 0.03 / 0.00 / 0.00 %. They show only that the app draws the icon where and how the ruling says, not fidelity to a game pin, as the game has none. The run hides the fixed fan-work notice while it captures boxes: two more pins moved five pin boxes under it, and the notice then counted as up to 94 % of their pixels.

The hollow tree, the beehive, the Gwent player and the corpse (section 7.4) have no game original since 2026-12-10, so their `map`, `legend` and `selected` boxes are exemptions of the reference folder's manifest, section 12. The corpse's boxes were compared with a cross drawn from the game's `EnemyDead` frame until lane ap replaced the cross with a skull; the reference folder is outside the repository, so its manifest and the corpse's reference images need the same edit as the other three: the corpse's `map`, `legend` and `selected` entries move to `exemptions`.

Exempt and not compared: `pins/badge/rest`, `pins/cluster-one-type/rest`, `pins/level-below/rest` and `pins/level-above/rest` (section 12) and `pins/label/rest` (section 11.4, whose table holds the label's measured properties). Not compared yet: Plan 05 Task 5B's quest frames `frames/frameHeader/rest`, `frames/frameHeaderDown/rest`, `frames/frameHeaderFocus/rest`, `frames/frameSelectJournal/rest`, `frames/frameSelectObjective/rest` and `frames/frameSelectTracker/rest`, which Plan 05 Task 5 Step 9 measures and adds; the run lists them as not compared and fails on them until then.

"app composites vs model render" compares the frames (`frames/*`, 7), the interface symbols (`symbols/*`, 43) and the selected pins (`pins/*/selected`, 136) with the model renders. "app ui parts vs JPEXS" compares the same `/design` boxes with JPEXS's render of the game's sprite wherever JPEXS exported it (`game-ui/jpexs-index.json`) and the box puts the sprite's origin on a whole device pixel of the render at every ratio, so the render is copied, never resampled; each is judged against that sprite's `calibration ui parts`. It also checks the model renders the first group uses. Share / SSIM at ratios 1, 2 and 3:

| Box | @1 | @2 | @3 |
|---|---|---|---|
| `symbols/pinGlow/rest` | 9.90 % / 0.9845 | 2.81 % / 0.9901 | 3.32 % / 0.9936 |
| `symbols/groupArrowOpen/rest` | 0.00 % / 0.9999 | 0.00 % / 0.9978 | 0.00 % / 0.9978 |
| `symbols/questBar*/rest` (4) | 0.00 % / 0.9996 or more | 0.00 % / 0.9973 or more | 0.00 % / 0.9964 or more |
| `symbols/checkOff/rest` | 14.13 % / 0.9982 | 12.96 % / 0.9984 | 8.70 % / 0.9986 |
| `symbols/checkOn/rest` | 9.91 % / 0.9980 | 6.73 % / 0.9977 | 4.55 % / 0.9979 |
| `symbols/changeArrow/rest` | 0.00 % / 0.9994 | 0.00 % / 0.9989 | 0.00 % / 0.9989 |
| `symbols/crest*/rest` (7) | 0.00 % / 1.0000 | 0.00 % / 0.9990 or more | 0.00 % / 0.9974 or more |
| `frames/frameMap/rest`, top left corner (616) | 0.00 % / 0.9993 | 0.00 % / 0.9999 | 0.00 % / 0.9998 |
| `frames/frameSelectMap/rest`, top left corner (611, frame 1) | 20.31 % / 0.9943 | 7.53 % / 0.9983 | 5.29 % / 0.9981 |

A frame is compared by its top left corner, which Flash never scales, because the app's frame box has its own size. Not compared with JPEXS, and compared with the model render only: `groupArrowClosed` and `crestToussaint` (the sprite's origin 1.65 px, and 1.70 × 1.75 px, from the view box's: a fraction of a device pixel at every ratio), `trackIndicator` and the four `questDetail*` (drawn at their placement's scale, larger than the sprite's bounds), and the symbols and frames JPEXS was not run on (the legend's arrows, `legendDisabled`, `tooltipDelimiter`, `dialogHeader`, the tab's icon and band, `questRowGradient`, `objectiveCheck`, `objectiveOver`, the tracker's pins, and the frames other than 616 and 611).

The world view's hub icons (section 6.16) were compared on 2026-12-09, before the hover pictures were dropped, in their own run against a real extraction of the same build, with 14 entries of the group "app world view hubs vs model render" (seven hubs at rest and hover). Each reference is the hub's `mcIcon`, resolved from `UniverseMapContainer` with the icon at its `inactive` or `active` frame, so in the container's coordinates, as the extractor's boxes are. The model renders the icon without its filter, and the builder draws the drop shadow under it by Flash's rule: one box blur of blurX × blurY device px over the render's alpha, times strength, offset by the distance (`build/world.ts` of the reference builder). The model's own drop shadow is not Flash's: `page.js` gives the canvas `drop-shadow(dx dy blur/2)`, and Chromium takes that length as σ (a probe with 20 px measured σ 19–20), so for blur 43 the model draws σ ≈ 21.5 where one box pass has σ 12.4. Against the model's own shadow every comparison was outside (share 3.3–3.9 %), whichever blur the extractor drew. The calibration is EXACT, as no prototype number exists. The reference and the extractor follow the same rule, one pass as one box blur, so the 0.00 % below shows that the extractor implements the rule, not that the rule is Scaleform's; the rule rests on Flash's definition of `quality` as a pass count and on the shield diagnostic below, and a capture of the running game would settle it (section 13). All 42 comparisons are within: share 0.00 % at every ratio, SSIM 0.9972–0.9978, 0.9979–0.9981 and 0.9977–0.9980 at ratios 1, 2 and 3. The control, the extractor's earlier Gaussian of the same σ against the same references, is outside at ratio 1 (SSIM 0.9935–0.9942) and within at ratios 2 and 3 (0.9964–0.9971). On the pixels the shield covers opaquely, no pixel differs by more than 21 at any ratio. The references live in the owner's builder folder, which is git-ignored, with the others: `reference/fidelity-reference/build/world.ts`, hooked into `build/build.ts`, and the 14 `world/` entries of its `manifest.json`. They are rebuilt with `ATLAS_APP=<an app checkout whose public/ holds a real extraction> node build/build.ts` run in that folder; `--only "world view"` builds that group alone but writes a manifest of those entries alone, so a partial build is merged back into the full manifest by hand.

How the check measures, where it differs from the prototype's harness:

- A box is cut out of its element screenshot at its position rounded to whole CSS px (`boxInCapture`), because Chromium paints an image there while Playwright clips to the whole CSS px round the box's rectangle.
- The references draw a line thinner than one device pixel one device pixel wide, as Flash and the app do; they are rendered by an exact copy of the model library (no rounding to 0.01 px), and the specs of the tab icon, the tracker's pins and the map selection are resolved from their game placements. A selected pin's calibration is the looser of its two parts' (the pin's map calibration and the glow's composite calibration): the larger share and the lower SSIM, which loosens its limit against either part's alone.
- The model is fitted to the extractor's element where the two differ: `build/ui.ts` `placed()` scales the model by the view boxes when they differ by more than 1 %, and positions it by the two bounds when neither the element's own coordinates nor its placement fits. In this run only the tab's icon took a scale, 0.5530 (`tabIconMap`, `tabIconMapSelected`: the model's 85 px icon against the 47 px placed one), and no element took a position from the bounds. The frame references are nine-sliced to the app's whole-px box with the app's slice (`css9`), so the frame comparison is close to self-consistent (under 1 px of stretch); their corners are checked against JPEXS above.

Drawing fixes this check made (each with tests): the pin boxes at JPEXS's placement in whole-px pictures (section 7.1); the extractor's nine-slice by the scaling grid (section 4.1); the interface symbols as images of whole px, their bitmaps sampled bilinearly without mipmaps, and the feature card's band box at its image's size (section 4.3); the frames nine-sliced to whole px, and `/design`'s frame boxes at whole px (section 4.1); the tracked objective's pin keeping its drawing's place in the whole-px image (section 6.13); the legend icon's origin (section 6.5). Geometry fixed against the game's fields: the search field's text (section 6.4), the dialog's header, title and message (section 6.10), the key hint and the check box row (sections 4.4 and 6.11), the text buttons' and the region name's baseline (sections 6.7 and 12), and the pin label (sections 7.2 and 11.4).

Plan 04 Task SVG redrew every compared element from the extractor's files and ran the check before and after on the same references. Median share before → after, at ratios 1, 2 and 3: app pins map 7.77 / 4.78 / 3.63 % → 7.77 / 4.75 / 3.63 %; app pins legend 9.26 / 5.27 / 3.39 % → 9.25 / 5.25 / 3.36 %; app composites 0.82 / 0.49 / 0.33 % → 0.85 / 0.59 / 0.47 %; app ui parts 0.00 % → 0.00 %. 794 of the 1,428 comparisons have the same share. The largest increases are QuestAvailableBaW, whose glow is now an SVG filter (map @1 32.68 → 38.07 %, within), and `symbols/trackIndicator/rest` at ratio 3 (2.96 → 20.03 %, within). The least room left under a threshold: `pins/QuestObjective/legend` at ratio 2 and `symbols/tabSelectedBand/rest` at ratio 1, 0.0007 and 0.0009 above their SSIM limits (0.0051 before), and `pins/QuestObjective/map` at ratio 1, 0.88 points under its share limit (2.00 before). Drawing fixes of that task (each with tests): a bitmap drawn smaller than its pixels sampled on the device pixels by the extractor, its edge and its clip covered by area and the two multiplied (section 4.3; the clip alone took QuestObjective's map picture at ratio 1 to SSIM 0.9421, below its 0.9479, and the anti-aliased clip of an `OffscreenCanvas` put `symbols/trackerPinObjective/rest` outside, where the area model gives 0.00 % at every ratio); a stroke of at least one device pixel written into each ratio's file (section 4.1); `will-change: transform` on an SVG symbol (section 4.3); the map's `Icon` at the image's natural size (section 7.1). Both SSIM entries with under 0.001 of room, and `symbols/questBarTreasureHunt/rest` at ratio 3 against the model render, with 0.0023 (fix round 3 below), are fragile: a Chromium update that takes one outside is that room running out, not a drawing regression, and their limits stay as they are.

Its fix round 1 wrote every element that is one bitmap as a lossless WebP at every ratio, where the enlarged ones had been SVGs embedding the bitmap (section 4.3). The counts stayed the same; 83 comparisons moved, all within, all at ratios 2 and 3: the crests, quest bars, change arrow and group arrows against JPEXS rose to SSIM 0.9987 or more, the bitmap pins Enemy and HorseRacingNPC from 0.9865–0.9910 to 0.9951–0.9971, and against the model renders the lowest is now `symbols/changeArrow/rest` at ratio 3, 0.9968 (0.9983 before). QuestReturn's ratio 2 and 3 numbers above moved with the merge of the atlas branch before that round, not with its drawing. The same round gave the `/design` label sample the map label's size and shadow (section 11.4); `pins/label/rest` stays exempt, and every comparison kept its numbers.

Its fix round 3 wrote the enlarged one-bitmap symbols that fill their box at the bitmap's own pixels, scaled by the browser, except `dialogHeader`, `legendDisabled` and `changeArrow`, which that scaling put outside (docs/data-sources.md, Art files). Every status stayed the same; 65 comparisons at ratios 2 and 3 moved. Against the model renders the crests, quest bars and tab icons rose to SSIM 0.9973 or more; against JPEXS the crests fell to 0.9974 or more and the quest bars to 0.9964 or more, all within. The least room left: `symbols/questBarTreasureHunt/rest` at ratio 3, 0.0023 above its SSIM limit.

## 12. The atlas's own elements

These have no original in the game. Each is built from the game's tokens and the nearest original element, and none is counted as a match.

| Element | Derived from | What is taken |
|---|---|---|
| Search field | the text input (overlay 34, `shared.textInput`) | `frameInput`, the white fill at 0.098, 28 px `#cba084`, the placeholder at 0.7 over the panel fill; the map selection frame on focus |
| Filter list below 64 rem | the legend (worldmap 623) | the same rows in the Filters tab of the bottom sheet or side panel (section 9.4) |
| Level badge | the cluster badge's count box | on an indoor pin whose floor is not the one drawn at its spot (section 6.17): a box 18 px tall (`LEVEL_BOX_HEIGHT`), at least as wide, of the cluster badge's fill (`--w3-row`) with its 0.9 px line (at least one device px) in the accent (`#ff9900`); inside, an accent arrow 8 × 11 px (`LEVEL_ARROW_WIDTH`, `LEVEL_ARROW_HEIGHT`, a 5 px head on a 2 px shaft) pointing from the floor drawn to the pin's, always, then 2 px (`LEVEL_ARROW_GAP`) and the level number 15 px (`LEVEL_TEXT`) `#ffffff`, with 3 px insets (`LEVEL_BOX_INSET`); its left edge 5 px right of the pin's point (`COUNT_BOX_OFFSET`), centred on the symbol's bottom edge, so it never covers the symbol or the cluster count's place above it. Single pins, and quest markers right of their centre. The square box with an arrow keeps it apart from a cluster's round count; the first version showed a bare "1" on every indoor pin, which read as a count, and the second one still on a ground floor seen from another. `/design` shows `pins/level-below/rest` and `pins/level-above/rest`, drawn from the same sizes and arrow outline (`src/map/pin-symbols.ts`) |
| Quest type mark | the level badge (above) | the start "!" is coloured by expansion in the game, so its quest type needs a cue that is not colour: a letter box, the level badge's box (18 px, `--w3-row` fill, 0.9 px accent line) with the type's letter 15 px `#ffffff` (`quests.mark.*`: M main, S secondary, C contract, T treasure hunt). Its right edge 6 px left of the pin's anchor (`MARK_SIDE`) and its top 2 px above it (`MARK_DOWN`, −2), measured from the anchor because the picture's box holds glow room. Drawn from the first zoom step in from the view's zoom-out limit, on any region and screen size (a resolution at least 1 % below the view's largest, `MARK_STEP`; a step is a factor of √2 or more), and not at the whole view, where the letters crowd; faded with a found start. The legend's Quest types rows show the same letter in a box beside the type bar (section 6.14). The game's pin art itself is unchanged |
| Region switch | the region box (worldmap 792) | the box as a button when the atlas offers another region; not prototyped |
| Shortcut dialog | the message dialog (overlay 400) | the dialog with key hints (214) and a check box row (406) |
| Fan-work attribution | the game’s quiet text over a panel fill | 12 px `--w3-text-quiet`, on `--w3-panel-solid` |
| Text buttons | the region box (worldmap 792) | frame 616 with the panel fill, 24 px `#a08968` upper case centred, the baseline 31.51 px below the top as in the region box (section 6.7); hover label `#ede0ce` (the open group header's colour); pressed: the map's white selection frame; disabled `#635f5e` |
| Cluster badge | the legend counter (worldmap 612) and the panel frame | a disc 30 px across of `#000000` at 0.749 with a 0.9 px `#45362d` ring, the count 20 px `#ffffff`; a single-category cluster shows its symbol with the count in a box of the same look |
| Focus outline | the accent (`#ff9900`, the track indicator) | 2 px solid outline, 2 px out (WCAG 2.2) |
| Card buttons | as text buttons | under the tooltip's description |
| Cluster card | the legend (worldmap 623) in the panel frame | a panel beside the cluster, 20 px from its point (`CARD_OFFSET`, past the badge's 15 px radius), flipped or held inside the map, placed again when its size changes; a row per pin as a legend row: its type's symbol and its name (the type's name when it has none, numbered when names repeat), sorted by type name, then name; at most 8 rows (`CLUSTER_CARD_ROWS`), then "+N more" in the row text. Each row is a button that selects its pin as a click on the pin does |
| Pin name tooltip | the map panel frame and the pin label | the panel frame with the panel fill, the pin's name as the feature card titles it (the type's name when it has none) in the map label's type (`w3-pin-label`), one line; 20 px right of the pin's point (`TIP_OFFSET`), centred on it, flipped left or held inside the map at the edges; not a target for the pointer. Single pins only: a cluster shows its card. Not for a pin whose name the map already shows, as its label or as the selected pin's card, so a name never shows twice |
| Other regions on the world view | the text buttons | the regions the world view has no hub for, at the top left (section 6.16) |
| Level picker | the map panel frame and the map selection frame | a column of square buttons in the panel, the pressed one with the selection frame and the row hover fill (section 6.17) |
| World view hint | the hint label | "Choose a region to open its map", centred at the top (section 6.16) |
| World view hub hover | the game's `active` frame | the frame's brightness as a CSS filter, the pin glow's accent as a soft drop shadow, a 5 % scale (section 6.16) |
| Region card | the map tooltip (worldmap 656) | the panel, the title band and the body type, 288 px wide, with the region's counts (section 6.16) |
| Catalogue filters | the legend row and its sprite column | Container and herb icons, merchant kind symbols, the counter and the pressed and hover states from section 6.5 |
| Catalogue card details | the tooltip and the legend row band | Thin frame dividers, a scroll area, and the game's item-quality colours for common, master, magic, relic and set (section 2.2) |
| Guide links and preferences | the legend row and framed text buttons | Compact provider toggles in the legend and outward links with hover and focus states in cards and quest details |
| Found toggles | the legend row, map focus frame and game check box | The same checked and unchecked states as the legend, with a compact checkbox beside each cluster member |
| Progress badges and Hide found | the legend counter and check box row | Found and total counts in one badge and an independent filter before clustering |
| Progress settings | the message dialog, panel frame and text buttons | JSON export, import with merge and replace, skipped ID report, and confirmed reset |
| Item icons | the inventory grid's item pictures | The game's own icon (docs/data-sources.md, Item icons) before each item line in container contents and merchant stock: `size-8` in a line, `size-16` in the popover, `object-contain` so a 64 × 128 sword keeps its shape, lazy-loaded with `alt=""` beside the name it repeats. An item without an icon keeps the same box, empty, in the row fill with the frame line. The name keeps its quality colour |
| Item popover | the inventory tooltip (its facts, not its layout) and the panel frame | `w-72` in the panel frame with the solid panel fill (`bg-w3-panel-solid`), since the tooltip fill lets the legend show through. The larger icon, the name in its quality colour (the popover's title), the type and rarity, the stats, required level, weight and price as a two-column list, the set bonuses (the pieces needed and the game's bonus text, or the game's "not available yet" line), the description; a diagram or formula shows what it crafts and its ingredients with their icons. A main stat or required level the player's level sets reads "Scales with level" (`catalog.scalesWithLevel`), everywhere for an item the game levels to the player and in merchant stock for one with a level range (docs/data-sources.md, Item tooltip). It is UI SDK's Popover, one per line, so each line is a control of its own name for the agent bridge: it opens at once on hover, with no delay and no close delay (owner feedback, 2026-12-10: "remove delay"), without moving focus, and a click or tap pins it. The line's button spans the row up to a quest link (icon, name, quantity, level bounds and the empty space), so the hover fill, the focus outline and the hover target cover the whole row ("hoverable item should be full width"); the rows touch, so moving the pointer down a list shows one popover after another with no gap. Enter or Space on a line opens it and moves focus to its scroll box ("Item details", `catalog.itemDetails`), which the arrows, Page Up, Page Down, Home and End scroll; Escape closes it and returns focus to the line. Keyboard focus alone no longer opens it, as the tooltip did: the trade for a popover a keyboard can scroll. It opens on the left of the place card ("details hover card can be on the left"), its top aligned with the hovered row, and flips to the right of the card only when the left has no room for `w-72` plus its 4 px gap and 8 px margin at the current window width; with room on neither side it sits under or over the line, so it never covers the line. It stays in the window and sizes to its content: it has no scrollbar and no track, and only a popover taller than the window scrolls inside its frame, with the card's scrollbar. It had one twice. First its height was capped by the room under the row; then, after that was fixed (owner feedback, 2026-12-10: "it still has scrollbar", on Orens, 149 px of content), the scroll box still drew a 10 px track: the last line of text ("Can be exchanged for crowns…", 1.15 line height) has a box 1 px taller than the line, so the box's `scrollHeight` was 150 against a `clientHeight` of 149 and `overflow-y: auto` reserved a track and arrows. The box now ends in `pb-0.5`, which takes that pixel. Neither the old check (`scrollHeight <= clientHeight + 1`, which allowed exactly that pixel) nor headless Chromium (it hides scrollbars, so no track shows) could see it: `tests/ui/scrollbars.browser.test.tsx` runs in a `scrollbars` Vitest project whose browser draws scrollbars as a user's does and asserts `offsetWidth - clientWidth` is 0 and `scrollHeight <= clientHeight` exactly, on short items and on rows low in the window. Its data loads with the first opened popover of its shard (docs/data-sources.md, Item tooltip). Lines of one name in one section add their place, "Fixture Coin (2 of 2), Stock" (`catalog.itemInNumbered`); a quest item's link adds its item's name, "Quest: The Fixture Errand (Fixture Seal)" (`catalog.questLinkOf`), or the line's whole name where another line of the card shares it, so every quest item keeps its link and every name on the page is unique Under the details the popover has "Where to get it" (`items.open`, named "Where to get {item}" for the agent), outside the row, so the row's full-width hover target stays whole; it closes the popover and opens the item view (section 6.22). A diagram's crafted item and ingredients do the same from their names. A nameless item has neither (section 6.22) |
| Gwent cards | the deck builder's card view | Each card a row: the small art (`h-13 w-9`, from a 72 px wide file), the name and a short line. A click opens the row in place: the large art (`h-55 w-38`), loaded only then, and a list of faction, type, range, strength and ability, then the card's quote. The words are the game's, except that English reads "Row", "Strength" and "Ability" for the tutorial titles "Unit Card Combat Row", "Unit Card Strength" and "Unit Card Special Ability" (owner's ruling, 2026-12-10); another language keeps the game's titles (`gwent.label.*`). The Gwent player's section lists the reward cards first, left-aligned in the card's column (section 6.8) |
| Quest links | the journal's quest row colour | A quest name in the quest colour, underlined, that opens the quest in the journal; plain quest-coloured text when the quest is not in the journal. In a Gwent section or an item line the link's name adds what links it, the player, the card or the item, "The Fixture Errand (Fixture Card Player)" (`catalog.questLinkOf`), so it never shares a name with the journal's row or another card's link; the visible text stays the title |

Clustering and hits are the atlas's, not the game's. Pins whose centres lie within 28 CSS px on both axes (`CLUSTER_DISTANCE`, OpenLayers' box rule) form one cluster, on a phone too; at a view resting between zoom levels, such as the zoom-out limit, 25.7–30.5 px, and up to 33.1 px just above the split (section 7.2). Owner's rule of 2026-12-10: "icons should almost touch each other then merge". 28 px is about one drawn symbol: over the pins of all regions on the extract of 2026-12-10 (1,830, each symbol's view box at the map's scale of section 7.1), the median symbol is 25.2 px wide and 27.2 px tall (10th to 90th percentile 23.8–31.9 and 23.3–37.0); so at a zoom level two median pins side by side group once they are 3 px apart, one above the other once 1 px apart. One distance, not a rule per pair of symbols, keeps OpenLayers' clustering and the grid pass that matches it (section 7.2). Until then the distance was 40 px, which grouped median pins 15 px apart. Velen's default pins (DEFAULT_FILTERS, the whole region, split 0.366) before and after: at 0.732 m per px 120 clusters holding 348 pins, now 96 holding 274; at 1.464 139 holding 488, now 133 holding 411; at the region view 3.09 136 holding 618 with 322 drawn, now 151 holding 566 with 389 drawn; at the split, 0.366, and at 0.183 the 8 px stacks are unchanged, 37 holding 76 and 25 holding 50. Two lone pins still overlap where a symbol is taller or wider than 28 px: at every resolution above the split, at most 4 such pairs in Velen, the worst by 6.2 px (fast-travel pins, which never group, left out). Each keeps most of its sprite uncovered, and a click hits the sprite on top where they overlap and the other everywhere else (`HIT_TOLERANCE` below). A click or a tap on any cluster opens its card where it is, without moving the map, and that card stays until a row is chosen, the map moves, Escape is pressed or the map is clicked elsewhere; hover does not exist on touch, so the tap is the way in there. Choosing a row selects that pin and zooms in only as far as the cluster's pins need to part: the coarsest zoom level under the closest pair's distance on either axis over 40 px (`separatingResolution`), but never finer than the finest artwork's own pixels (`ENLARGEMENT` times the finest view, section 9.5), and never out. The chosen pin then lands in the middle of the open map; if the cap stops short of parting them, it is still drawn alone as the selection. Pins at one spot never part, so choosing one of them leaves the zoom. The 2026-12-09 review found the old click, a fit to the cluster's extent with 80 px of padding, jumped from region zoom to the finest view (Velen 3.09 to 0.095 m per px), the art four times enlarged and the pins at the screen's edges, with no list to choose from. Hovering a cluster shows the same card after the hover delay (section 8); a hovered card also closes when the map moves. While a card shows, Escape closes only the card, from the map or from the card: it does not reach the page's Escape, which clears the selection. A dialog or a text field, such as the search, takes its own Escape first. A card row's accessible name is the pin's name with "(map pin)" after it (`map.cluster.row`), so it never repeats the name of a quest or a search result. The pointer turns to a hand over any pin or cluster. A pointer hits a pin only within 4 CSS px of the sprite it has when it is not selected (`HIT_TOLERANCE`); the selected sprite's glow is not a target (section 7.2).

## 13. Not verified, and open choices

Open choices for the owner:

| Choice | Options | Notes |
|---|---|---|
| Game artwork in a public deployment | the extractor's output of the game's symbols and bitmaps, as now | The owner's question to CD PROJEKT RED (`docs/distribution.md`) |
| Game colours that fail WCAG 2.2 | keep (fidelity) or raise (failed title, done objective, second line) | Section 5.3 |
| Font family | Sofia Sans Condensed (current) or Barlow Condensed | One token and one import either way |
| A one-type cluster's count box | at the symbol's top right (current) or at inline-end | It sits at inline-end only once a right-to-left locale ships; today it is always on the right |
| The world view's tooltip | the atlas's region card with counts (current), or also the area's description and suggested level as the game shows them | The game's tooltip reads the quest system's state; the description strings are in the build (section 6.16) |

Not verified, and what would settle it:

- The running 5.0 game. Every run-time rule here is read from the decompiled ActionScript, not executed. A capture of the current game at 1920 × 1080 would settle positions, sizes and the colours that the 2019 screenshots show 8–11 levels brighter (quest row gradient, second line).
- The legend band's start: the build 5.0 code keeps the band at the movie's x 0.25; a reading of the 2019 screenshot put it at x 28.91. With the code's value, the legend rows' comparison against that screenshot improved from a median share of 10.73 % to 4.63 %, so the reading is doubtful. A capture of the current game would settle it.
- The localized case of strings the code does not upper-case (the "tracked" tag: the model's design text says TRACKED, the 2019 capture says Tracked). A capture of the current game.
- The quest row's level field: the code writes `data.area`, which the game script fills; the capture shows it empty. The game's journal script would settle it.
- Which crest the game shows for a quest of the Velen and Novigrad world (`no_mans_land` or `velen`; the atlas takes `no_mans_land`), and whether the group header's label is upper-cased by the code. The game's journal script would settle both.
- QuestReturn's drop shadow (section 7.5). Its glyph matches JPEXS's render of the frame, but the shadow differs from it by 10–31 % of pixels (section 11.2). The app's check (section 11.6), share / SSIM at ratios 1, 2 and 3: map 48.68 % / 0.7814, 30.58 % / 0.9404, 21.04 % / 0.9575; legend 45.45 % / 0.7722, 26.77 % / 0.9299, 25.23 % / 0.9560; selected 4.01 % / 0.9384, 2.57 % / 0.9897, 1.86 % / 0.9929. The entry stays open. JPEXS draws the same filter differently under a text field than under the same glyph as a shape (it differs from itself by the same amount; without the filter, by 3 %), and its blur reaches further right and down than left and up (measured on a test square). Neither JPEXS's blur nor the SVG filter's is known to be Scaleform's. A capture of the running game would settle it.
- The pin glow's scale (drawn at the pin's map scale 1.984; `UNSELECTED_PIN_SCALE` 1.5 alone, without the sprite's 1.3227 placement, is the other reading) and the BaW glow's scale against the game.
- Scaleform's filters (blur passes, quality) are approximated: in the DOM with CSS shadows; in the extractor's pictures, every `Filter` layer of the model, QuestReturn's drop shadow and QuestAvailableBaW's glow alike, as an SVG `feGaussianBlur` of the box blurs' σ (Plan 04 Task SVG; the canvas's own box blur before). A one-pass filter over bitmaps alone, the world view's hub shadows, is instead baked as Flash draws one pass: one box blur (section 4.5); the bake does not rasterise vector content, so QuestReturn's one-pass shadow stays a Gaussian. Scaleform's text anti-aliasing is not reproduced.
- Bitmap and gradient fills under nine-slice stretch are scaled uniformly instead of per slice.
- The easing curves of code tweens; the atlas has none of those transitions.
- Fractional device pixel ratios (1.25, 1.5). Elements were compared at 1, 2 and 3 only.
- `font-size-adjust: cap-height` in Firefox and WebKit; forced colours outside Chromium's emulation.
- Browsers without `text-box-trim`. The 21 px key glyph and 22 px hint label have measured cap heights of 14.85 and 15.55 px with Sofia Sans Condensed. In Chromium with trim disabled their cap tops were 1.84 and 1.55 px above their line tops. The atlas uses 15 and 16 px lines and a 10 px fallback top margin instead of 8 px, keeping the cap at 32 px tall (`tests/shortcuts/shortcuts.browser.test.tsx`). The dialog's title and message keep their trim without a fallback: untrimmed, their first line starts lower by the line's half-leading and the ascent above the cap. Firefox remains unverified.
- The map viewport's focus ring on the real map.
- Not prototyped: the search result list, the level picker, objective markers on the map, the region switch, the pending and not-found states.
- shadcn components beyond Dialog are not used for the game's elements.
