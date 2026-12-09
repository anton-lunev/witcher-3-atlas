# UI specification

Revised 2026-12-08 (fidelity phase 3: the six pin symbols that are not vector shapes). This document replaces the provisional specification of Plan 04 Task 1 and the first version of this file. It keeps that task's component inventory, key bindings and plan decisions, and replaces the look: every element is now the game's own shape or bitmap, or is built from values measured in the game's interface movies. Every CSS block below is copied from a scratch prototype that ran with this repository's versions (Vite 8.4.1, React 19.3.1, Tailwind CSS 4.3.5, shadcn CLI 4.24.1 with the UI SDK base and the `nova` preset, OpenLayers 10.11.0). In that prototype, 30 Vitest Browser Mode tests and the type check passed, and an image-difference harness compared every element and state with the game's originals (section 11). Re-measure before relying on a number.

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
| `--w3-screen` | `#040404` | game files (frame.background fill; the game adds a fog bitmap over it) | Page background, top bar, hint bar |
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
| `--w3-text-tab` | `#9a8a72` | game files (top tab label `txtLabel`) | Tab labels, fan-work notice |
| `--w3-text-dialog-title` | `#888478` | game files (dialog title) | Dialog title |
| `--w3-text-dialog` | `#eddec1` | game files (dialog message) | Dialog message |
| `--w3-text-check` | `#d9c3c3` | game files (check box row label) | Check box rows |
| `--w3-text-filter-off` | `#bf1f1f` | ActionScript (`setColoredText` when a category is filtered out) | Legend label of a hidden category |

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

Accents and states:

| Token | Value | Source | Used for |
|---|---|---|---|
| `--w3-accent` | `#ff9900` | game files (track indicator, quest pin ring, pin glow) | Focus outline; shadcn `primary`, `ring` |
| `--w3-quest` | `#ffcc00` | game files (quest available, pin radius) | Quest areas |
| `--w3-done` | `#209226` | ActionScript (succeeded title) | Done state |
| `--w3-check` | `#b0aaa4` | game files (check mark, overlay 403) | Check mark |
| `--w3-hos` | `#55aae3` | game files (Hearts of Stone pin colour) | Expansion sample |
| `--w3-baw` | `#fb712f` | game files (Blood and Wine pin colour) | Expansion sample |

The map's own marks (read by the canvas, section 7): `--w3-pin-outline` #373535, `--w3-pin-label` #ffffff, `--w3-pin-shadow` #000000, all game files; `--w3-pin-label-size` 23 px and `--w3-pin-label-shadow` (section 4.5) give the `/design` label sample the canvas's size and shadow (section 11.4). The pins themselves are the extractor's files in the game's colours (section 7.3).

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

This is `src/index.css`. It replaces the file `shadcn init` writes. Sections 4, 5 and 8 explain the parts. The prototype's stand-in map background utility (`proto-mapbg`) is left out; the app draws tiles.

```css
@layer ui-sdk;

@import "tailwindcss";
@import "tw-animate-css";
@import "shadcn/tailwind.css";
/* Sofia Sans Condensed: one variable face per subset; unicode-range means a page downloads only the
   subsets its text uses (Latin for English, Cyrillic for Russian and Ukrainian). */
@import "@fontsource-variable/sofia-sans-condensed";
/* Barlow Condensed: imported only for the font comparison; the app imports the one chosen family. */
@import "@fontsource/barlow-condensed/latin-400.css";
@import "@fontsource/barlow-condensed/latin-ext-400.css";

/* Dark only: the generated components' dark: classes always apply, with no class on <html>. */
@custom-variant dark (&);

/* shadcn's contract, as `shadcn init` wrote it, with the fonts pointed at the atlas family. */
@theme inline {
  --font-heading: var(--font-w3);
  --font-sans: var(--font-w3);
  --color-sidebar-ring: var(--sidebar-ring);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar: var(--sidebar);
  --color-chart-5: var(--chart-5);
  --color-chart-4: var(--chart-4);
  --color-chart-3: var(--chart-3);
  --color-chart-2: var(--chart-2);
  --color-chart-1: var(--chart-1);
  --color-ring: var(--ring);
  --color-input: var(--input);
  --color-border: var(--border);
  --color-destructive: var(--destructive);
  --color-accent-foreground: var(--accent-foreground);
  --color-accent: var(--accent);
  --color-muted-foreground: var(--muted-foreground);
  --color-muted: var(--muted);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-secondary: var(--secondary);
  --color-primary-foreground: var(--primary-foreground);
  --color-primary: var(--primary);
  --color-popover-foreground: var(--popover-foreground);
  --color-popover: var(--popover);
  --color-card-foreground: var(--card-foreground);
  --color-card: var(--card);
  --color-foreground: var(--foreground);
  --color-background: var(--background);
  --radius-sm: calc(var(--radius) * 0.6);
  --radius-md: calc(var(--radius) * 0.8);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) * 1.4);
  --radius-2xl: calc(var(--radius) * 1.8);
  --radius-3xl: calc(var(--radius) * 2.2);
  --radius-4xl: calc(var(--radius) * 2.6);

  /* Atlas colours as utilities: bg-w3-panel, text-w3-muted, border-w3-frame, ... */
  --color-w3-screen: var(--w3-screen);
  --color-w3-panel: var(--w3-panel);
  --color-w3-panel-solid: var(--w3-panel-solid);
  --color-w3-row: var(--w3-row);
  --color-w3-row-hover: var(--w3-row-hover);
  --color-w3-row-pressed: var(--w3-row-pressed);
  --color-w3-tooltip: var(--w3-tooltip);
  --color-w3-tooltip-title: var(--w3-tooltip-title);
  --color-w3-keycap: var(--w3-keycap);
  --color-w3-tracker-band: var(--w3-tracker-band);
  --color-w3-arrow: var(--w3-arrow);
  --color-w3-arrow-tab: var(--w3-arrow-tab);
  --color-w3-frame: var(--w3-frame);
  --color-w3-edge: var(--w3-edge);
  --color-w3-selection: var(--w3-selection);
  --color-w3-title: var(--w3-text-title);
  --color-w3-text: var(--w3-text);
  --color-w3-bright: var(--w3-text-bright);
  --color-w3-label: var(--w3-text-label);
  --color-w3-muted: var(--w3-text-muted);
  --color-w3-body: var(--w3-text-body);
  --color-w3-quiet: var(--w3-text-quiet);
  --color-w3-sub: var(--w3-text-sub);
  --color-w3-disabled: var(--w3-text-disabled);
  --color-w3-tracked: var(--w3-text-tracked);
  --color-w3-hint: var(--w3-text-hint);
  --color-w3-key: var(--w3-text-key);
  --color-w3-key-letter: var(--w3-text-key-letter);
  --color-w3-active: var(--w3-text-active);
  --color-w3-location: var(--w3-text-location);
  --color-w3-accent: var(--w3-accent);
  --color-w3-quest: var(--w3-quest);
  --color-w3-done: var(--w3-done);
  --color-w3-check: var(--w3-check);
  --color-w3-icon-bg: var(--w3-icon-bg);
  --color-w3-tab: var(--w3-text-tab);
  --color-w3-header-open: var(--w3-text-header-open);
  --color-w3-second-line: var(--w3-text-second-line);
  --color-w3-dialog-title: var(--w3-text-dialog-title);
  --color-w3-dialog-text: var(--w3-text-dialog);
  --color-w3-check-text: var(--w3-text-check);
  --color-w3-filter-off: var(--w3-text-filter-off);
  --color-w3-title-tracked: var(--w3-title-tracked);
  --color-w3-title-main: var(--w3-title-main);
  --color-w3-title-hos: var(--w3-title-hos);
  --color-w3-title-baw: var(--w3-title-baw);
  --color-w3-title-done: var(--w3-title-done);
  --color-w3-title-failed: var(--w3-title-failed);
  --color-w3-title-up: var(--w3-title-up);
  --color-w3-scroll-track: var(--w3-scroll-track);
  --color-w3-scroll-thumb: var(--w3-scroll-thumb);
  --color-w3-scroll-thumb-inner: var(--w3-scroll-thumb-inner);
  --color-w3-hos: var(--w3-hos);
  --color-w3-baw: var(--w3-baw);

  /* The bare `border` class, in generated components too, draws one hairline. */
  --default-border-width: var(--w3-line);
}

/* Type tokens. Not inline, so the variables exist on :root for script (the map reads --font-w3).
   To try Barlow Condensed, change --font-w3 to "Barlow Condensed", "Arial Narrow", sans-serif. */
@theme {
  --font-w3: "Sofia Sans Condensed Variable", "Arial Narrow", sans-serif;
}

/* Animated by w3-pulse; registered so that the browser can interpolate it. */
@property --w3-pulse {
  syntax: "<number>";
  inherits: false;
  initial-value: 1;
}
/* The frame's per-element switches do not inherit, so a framed child of a selected or tracked row
   draws its own frame, not the row's selection or glow. */
@property --w3-frame-color {
  syntax: "*";
  inherits: false;
}
@property --w3-frame-gap {
  syntax: "*";
  inherits: false;
}
@property --w3-under {
  syntax: "*";
  inherits: false;
}

:root {
  color-scheme: dark;

  /* Surfaces */
  /* Surfaces (game values: worldmap 616 fill #0e0d0ce5, row bands #000000bf, journal header bands) */
  --w3-screen: #040404;
  --w3-panel: rgb(14 13 12 / 0.898);
  --w3-panel-solid: #0e0d0c;
  --w3-row: rgb(0 0 0 / 0.749);
  --w3-row-hover: #211f1d;
  --w3-row-pressed: #000000;
  --w3-tooltip: rgb(14 13 12 / 0.898);
  --w3-tooltip-title: rgb(69 54 45 / 0.659);
  /* The key cap's ring and face (worldmap 68, mcKeyboardIcon/mcBackground). The #292623 box of the same button
     is mcClickRect, which InputFeedbackButton shows only when it writes the key as a bracketed label instead. */
  --w3-keycap: #191919;
  --w3-tracker-band: rgb(0 0 0 / 0.749);
  --w3-icon-bg: rgb(102 51 0 / 0.2);

  /* Lines */
  --w3-frame: #45362d;
  --w3-edge: #5a483b;
  --w3-selection: #ffffff;
  --w3-arrow: #929292;
  --w3-arrow-tab: #9a8a72;
  --w3-dialog-line: #423831;
  --w3-scroll-track: rgb(56 75 94 / 0.122);
  --w3-scroll-thumb: #392f28;
  --w3-scroll-thumb-inner: #4c3e35;
  --w3-scroll-thumb-map: #5e4f32;
  --w3-scroll-thumb-map-over: #927a4e;
  --w3-scroll-arrow: #bfbfbf;

  /* Text */
  --w3-text-title: #ffffff;
  --w3-text: #dfdede;
  --w3-text-bright: #ede0ce;
  --w3-text-label: #f3e7d6;
  --w3-text-muted: #a08968;
  --w3-text-body: #b8aa98;
  --w3-text-quiet: #a9a598;
  --w3-text-sub: #9d9b99;
  --w3-text-disabled: #635f5e;
  --w3-text-tracked: #b0834e;
  --w3-text-hint: #c68e5b;
  --w3-text-key: #cabb9f;
  --w3-text-key-letter: #c0ae8c;
  --w3-text-active: #f0be38;
  --w3-text-location: #cccccc;
  --w3-text-tab: #9a8a72;
  --w3-text-header-open: #ede0ce;
  --w3-text-second-line: #7f7f7f;
  --w3-text-dialog-title: #888478;
  --w3-text-dialog: #eddec1;
  --w3-text-check: #d9c3c3;
  --w3-text-filter-off: #bf1f1f;

  /* Quest titles, coloured by code (journal quest list) */
  --w3-title-tracked: #ffffff;
  --w3-title-main: #b0a99f;
  --w3-title-hos: #3e9ddf;
  --w3-title-baw: #e18168;
  --w3-title-done: #209226;
  --w3-title-failed: #9c1509;
  --w3-title-up: #a09d9a;

  /* Accents and states */
  --w3-accent: #ff9900;
  --w3-quest: #ffcc00;
  --w3-done: #209226;
  --w3-check: #b0aaa4;
  /* The expansions' pin colours (worldmap pin sprite: Hearts of Stone and Blood and Wine quest pins). Their
     quest titles are --w3-title-hos and -baw. */
  --w3-hos: #55aae3;
  --w3-baw: #fb712f;

  /* The map's own marks (badges, labels, footprints): read by src/map/tokens.ts through a probe element. */
  --w3-pin-outline: #373535;
  --w3-pin-label: #ffffff;
  --w3-pin-shadow: #000000;

  /* Geometry, in CSS pixels at the game's 1080p stage. */
  --w3-line: 1px;
  --w3-focus-width: 2px;
  --w3-focus-offset: 2px;

  /* Type: sizes are the game's at 1920 x 1080; --w3-type-scale shrinks them on phones. --w3-cap is
     the cap height of the game's face as a fraction of its size, measured on the 4K screenshots. */
  --w3-cap: 0.707;
  --w3-type-scale: 1;
  --w3-tracking: 0em;

  /* Motion: the selection pulse periods (frames / fps) */
  --w3-pulse-map: 1.25s;
  --w3-pulse-journal: 1.16667s;
  --w3-pulse-check: 1.45833s;

  /* shadcn tokens, mapped onto the palette. */
  --background: var(--w3-screen);
  --foreground: var(--w3-text);
  --card: var(--w3-panel);
  --card-foreground: var(--w3-text);
  --popover: var(--w3-panel-solid);
  --popover-foreground: var(--w3-text);
  --primary: var(--w3-accent);
  --primary-foreground: var(--w3-panel-solid);
  --secondary: var(--w3-row-hover);
  --secondary-foreground: var(--w3-text-bright);
  --muted: var(--w3-row-hover);
  --muted-foreground: var(--w3-text-muted);
  --accent: var(--w3-row-hover);
  --accent-foreground: var(--w3-text-bright);
  --destructive: #cc0000;
  --border: var(--w3-frame);
  --input: var(--w3-edge);
  --ring: var(--w3-accent);
  --radius: 0rem;
  --chart-1: var(--w3-accent);
  --chart-2: var(--w3-quest);
  --chart-3: var(--w3-hos);
  --chart-4: var(--w3-baw);
  --chart-5: var(--w3-done);
  --sidebar: var(--w3-panel-solid);
  --sidebar-foreground: var(--w3-text);
  --sidebar-primary: var(--w3-accent);
  --sidebar-primary-foreground: var(--w3-panel-solid);
  --sidebar-accent: var(--w3-row-hover);
  --sidebar-accent-foreground: var(--w3-text-bright);
  --sidebar-border: var(--w3-frame);
  --sidebar-ring: var(--w3-accent);
}

@media (width < 48rem) {
  :root {
    --w3-type-scale: 0.8;
  }
}

@layer base {
  * {
    @apply border-border outline-ring;
  }
  html {
    @apply font-sans;
    font-size-adjust: cap-height var(--w3-cap);
    letter-spacing: var(--w3-tracking);
  }
  /* Scripts the condensed family lacks: the game's own choice of face per locale, as an open
     substitute (fonts.xml of the game). Their CSS is loaded by src/fonts.ts for that locale only. */
  :lang(ar) {
    --font-w3: "Noto Sans Arabic Variable", Arial, sans-serif;
  }
  :lang(ja) {
    --font-w3: "Noto Serif JP Variable", serif;
  }
  :lang(ko) {
    --font-w3: "Nanum Myeongjo", serif;
  }
  :lang(zh-Hans),
  :lang(zh-CN) {
    --font-w3: "Noto Sans SC Variable", sans-serif;
  }
  :lang(zh-Hant),
  :lang(zh-TW) {
    --font-w3: "Noto Sans TC Variable", sans-serif;
  }
  :lang(ar),
  :lang(ja),
  :lang(ko),
  :lang(zh) {
    font-size-adjust: none;
  }
  body {
    @apply bg-background text-foreground;
    font-variant-numeric: lining-nums;
  }
  button:not(:disabled),
  [role="button"]:not(:disabled) {
    cursor: pointer;
  }
}

/* ---- Type roles. Size, case and line height; colour is a separate text-w3-* class. ---------- */
@utility w3-type-screen {
  font-size: calc(40px * var(--w3-type-scale));
  line-height: 1;
  text-transform: uppercase;
}
@utility w3-type-title {
  font-size: calc(25px * var(--w3-type-scale));
  line-height: 1.1;
  text-transform: uppercase;
}
@utility w3-type-heading {
  font-size: calc(25px * var(--w3-type-scale));
  line-height: 1.1;
}
@utility w3-type-select {
  font-size: calc(21px * var(--w3-type-scale));
  line-height: 1.1;
  text-transform: uppercase;
}
@utility w3-type-header {
  font-size: calc(24px * var(--w3-type-scale));
  line-height: 1.1;
  text-transform: uppercase;
}
@utility w3-type-item {
  font-size: calc(24px * var(--w3-type-scale));
  line-height: 1.15;
}
@utility w3-type-body {
  font-size: calc(23px * var(--w3-type-scale));
  line-height: 1.15;
}
@utility w3-type-row {
  font-size: calc(22px * var(--w3-type-scale));
  line-height: 1.15;
}
@utility w3-type-sub {
  font-size: calc(22px * var(--w3-type-scale));
  line-height: 1.15;
}
@utility w3-type-counter {
  font-size: calc(20px * var(--w3-type-scale));
  line-height: 1.15;
}
@utility w3-type-tab {
  font-size: calc(16.01px * var(--w3-type-scale));
  line-height: 1.15;
  letter-spacing: 0.552px;
  text-transform: uppercase;
}

/* ---- Frames: the game's own nine-slice shapes as border images. ----------------------------
   Each frame is an SVG drawn from the game's model at run time (src/ui/gameUi.tsx puts it on :root
   as --w3-frame-*). It is painted by a pseudo-element over the host's box, so layout, focus and
   children are untouched. The corners are drawn at their own size and the edges stretch, which is
   the game's nine-slice behaviour. Two types:
   - map panels (worldmap 616, 595, 790, 650): #45362d lines 0.9 px wide, an inner line 2 px in and a
     corner notch; the panel fill is the host's background (--w3-panel).
   - selection and journal frames (worldmap 611 and 638, journal 112, group header 136): two rings
     1.15 px wide; the selection is white and pulses with the game's alpha per frame. */
@layer components {
  .w3-frame,
  .w3-frame-header,
  .w3-frame-header-down,
  .w3-frame-dialog,
  .w3-frame-input,
  .w3-frame-input-area,
  .w3-sel-map,
  .w3-sel-journal,
  .w3-sel-objective,
  .w3-sel-tracker,
  .w3-sel-header,
  .w3-sel-check {
    position: relative;
  }
  .w3-frame::before,
  .w3-frame-header::before,
  .w3-frame-header-down::before,
  .w3-frame-dialog::before,
  .w3-frame-input::before,
  .w3-frame-input-area::before {
    content: "";
    position: absolute;
    inset: var(--w3-frame-inset, 0);
    pointer-events: none;
    border: 1px solid transparent;
    border-image-source: var(--_src);
    border-image-slice: var(--_slice);
    border-image-width: calc(var(--_slice) * 1px);
    border-image-repeat: stretch;
  }
  .w3-frame::before {
    --_src: var(--w3-frame-map);
    --_slice: var(--w3-frame-map-slice);
  }
  .w3-frame-header::before {
    --_src: var(--w3-frame-header);
    --_slice: var(--w3-frame-header-slice);
  }
  .w3-frame-header-down::before {
    --_src: var(--w3-frame-header-down);
    --_slice: var(--w3-frame-header-down-slice);
  }
  .w3-frame-dialog::before {
    --_src: var(--w3-frame-dialog);
    --_slice: var(--w3-frame-dialog-slice);
  }
  .w3-frame-input::before {
    --_src: var(--w3-frame-input);
    --_slice: var(--w3-frame-input-slice);
  }
  .w3-frame-input-area::before {
    --_src: var(--w3-frame-input-area);
    --_slice: var(--w3-frame-input-area-slice);
  }

  /* The keyboard key (worldmap 68): ring and face, the face is the stretched centre slice. */
  .w3-key::before {
    content: "";
    position: absolute;
    inset: 0;
    pointer-events: none;
    border: 1px solid transparent;
    border-image-source: var(--w3-frame-key);
    border-image-slice: var(--w3-frame-key-slice) fill;
    border-image-width: calc(var(--w3-frame-key-slice) * 1px);
    border-image-repeat: stretch;
  }
  /* Hint labels: the game's glow (#00000099, blur 3, strength 1.6, 3 passes; sigma 1.41 px) as two
     stacked text shadows of radius 2 sigma, which reach the strength's alpha within 4 % at the edge. */
  .w3-glow {
    text-shadow:
      0 0 2.83px rgb(0 0 0 / 0.6),
      0 0 2.83px rgb(0 0 0 / 0.6);
  }

  /* The selection: a white frame on ::after, shown on the selected, current or keyboard-focused row and
     pulsing while shown. --w3-sel-inset moves it where the game puts it relative to the row. */
  .w3-sel-map::after,
  .w3-sel-journal::after,
  .w3-sel-objective::after,
  .w3-sel-tracker::after,
  .w3-sel-header::after,
  .w3-sel-check::after {
    content: "";
    position: absolute;
    inset: var(--w3-sel-inset, 0);
    width: var(--w3-sel-w, auto);
    height: var(--w3-sel-h, auto);
    pointer-events: none;
    border: 1px solid transparent;
    border-image-source: var(--_src);
    border-image-slice: var(--_slice);
    border-image-width: calc(var(--_slice) * 1px);
    border-image-repeat: stretch;
    visibility: hidden;
    animation: var(--_pulse) var(--_period) infinite step-end;
  }
  .w3-sel-map::after {
    --_src: var(--w3-frame-select-map);
    --_slice: var(--w3-frame-select-map-slice);
    --_pulse: w3-pulse-map;
    --_period: var(--w3-pulse-map);
  }
  .w3-sel-tracker::after {
    --_src: var(--w3-frame-select-tracker);
    --_slice: var(--w3-frame-select-tracker-slice);
    --_pulse: w3-pulse-map;
    --_period: var(--w3-pulse-map);
  }
  .w3-sel-journal::after {
    --_src: var(--w3-frame-select-journal);
    --_slice: var(--w3-frame-select-journal-slice);
    --_pulse: w3-pulse-journal;
    --_period: var(--w3-pulse-journal);
  }
  .w3-sel-objective::after {
    --_src: var(--w3-frame-select-objective);
    --_slice: var(--w3-frame-select-objective-slice);
    --_pulse: w3-pulse-journal;
    --_period: var(--w3-pulse-journal);
  }
  .w3-sel-header::after {
    --_src: var(--w3-frame-header-focus);
    --_slice: var(--w3-frame-header-focus-slice);
    --_pulse: none;
    --_period: 0s;
  }
  .w3-sel-check::after {
    --_src: var(--w3-frame-check-row);
    --_slice: var(--w3-frame-check-row-slice);
    --_pulse: w3-pulse-check;
    --_period: var(--w3-pulse-check);
  }
  :is(.w3-sel-map, .w3-sel-journal, .w3-sel-objective, .w3-sel-tracker, .w3-sel-header, .w3-sel-check):is(
      [aria-selected="true"],
      [aria-current="true"],
      [data-selected],
      :focus-visible,
      :has(> input:checked),
      :has(> input:focus-visible)
    )::after {
    visibility: visible;
  }
  /* The selections drawn as inline SVG (src/ui/game.tsx, Selection) pulse the same way. */
  .w3-pulse-map {
    animation: w3-pulse-map var(--w3-pulse-map) infinite step-end;
  }
  .w3-pulse-journal {
    animation: w3-pulse-journal var(--w3-pulse-journal) infinite step-end;
  }
  .w3-pulse-check {
    animation: w3-pulse-check var(--w3-pulse-check) infinite step-end;
  }
  /* The harness pins the pulse to one of its frames: data-pulse-frame="first" or "lowest", on the
     selection's host or on an element around it. */
  :is([data-pulse-frame="first"], [data-pulse-frame="first"] *)::after,
  [data-pulse-frame="first"] :is(.w3-pulse-map, .w3-pulse-journal, .w3-pulse-check) {
    animation: none;
    opacity: 1;
  }
  :is([data-pulse-frame="lowest"], [data-pulse-frame="lowest"] *)::after,
  [data-pulse-frame="lowest"] :is(.w3-pulse-map, .w3-pulse-journal) {
    animation: none;
    opacity: 0.398;
  }
  [data-pulse-frame="lowest"] .w3-pulse-check {
    animation: none;
    opacity: 0.41;
  }
}

/* A single hairline divider in the frame colour. */
@utility w3-rule {
  border: 0;
  height: var(--w3-line);
  background-color: var(--w3-frame);
}

/* Rows that change colour under the pointer: the journal's group header (band #0e0d0c, #211f1d under
   the pointer, #000000 pressed or open). Map rows have no pointer state in the game. */
@utility w3-row {
  &:hover {
    background-color: var(--w3-row-hover);
  }
  &:active {
    background-color: var(--w3-row-pressed);
  }
  &:has(> input:disabled) {
    color: var(--w3-text-disabled);
    background-color: transparent;
    cursor: not-allowed;
  }
}

/* The map's edge: the game's vignette bitmap (worldmap 786) in a box that is the game's mask, 1920 × 880
   at (−2.25, 95.75) on the 1080p stage. The game places the picture, 2930.5 × 1053.5, at (−524, 1),
   which is (−521.75, −94.75) from the box's corner; each length is a fraction of the box's width
   (1920) or height (880), so at 1920 × 1080 the picture lies where the game puts it and on any other
   size it stretches with the map area. Only its top and bottom bands fall inside the box. */
@utility w3-vignette {
  overflow: hidden;
  &::before {
    content: "";
    position: absolute;
    left: calc(-521.75 / 1920 * 100%);
    top: calc(-94.75 / 880 * 100%);
    width: calc(2930.5 / 1920 * 100%);
    height: calc(1053.5 / 880 * 100%);
    background-image: var(--w3-bitmap-vignette);
    background-size: 100% 100%;
    background-repeat: no-repeat;
  }
}

/* The selection pulse: the game's alpha per frame, held for one frame each (worldmap 611: 30 frames
   at 24 fps; journal 112: 35 frames at 30 fps; overlay 406: 35 frames at 24 fps). */
@keyframes w3-pulse-map {
  0% { opacity: 1; }
  3.3333% { opacity: 0.949; }
  6.6667% { opacity: 0.91; }
  10% { opacity: 0.871; }
  13.3333% { opacity: 0.82; }
  16.6667% { opacity: 0.781; }
  20% { opacity: 0.738; }
  23.3333% { opacity: 0.699; }
  26.6667% { opacity: 0.648; }
  30% { opacity: 0.609; }
  33.3333% { opacity: 0.57; }
  36.6667% { opacity: 0.52; }
  40% { opacity: 0.48; }
  43.3333% { opacity: 0.441; }
  46.6667% { opacity: 0.398; }
  50% { opacity: 0.441; }
  53.3333% { opacity: 0.48; }
  56.6667% { opacity: 0.52; }
  60% { opacity: 0.559; }
  63.3333% { opacity: 0.602; }
  66.6667% { opacity: 0.641; }
  70% { opacity: 0.68; }
  73.3333% { opacity: 0.719; }
  76.6667% { opacity: 0.762; }
  80% { opacity: 0.801; }
  83.3333% { opacity: 0.84; }
  86.6667% { opacity: 0.879; }
  90% { opacity: 0.922; }
  93.3333% { opacity: 0.961; }
  96.6667% { opacity: 1; }
}
@keyframes w3-pulse-journal {
  0% { opacity: 1; }
  2.8571% { opacity: 0.961; }
  5.7143% { opacity: 0.922; }
  8.5714% { opacity: 0.879; }
  11.4286% { opacity: 0.852; }
  14.2857% { opacity: 0.809; }
  17.1429% { opacity: 0.77; }
  20% { opacity: 0.73; }
  22.8571% { opacity: 0.699; }
  25.7143% { opacity: 0.66; }
  28.5714% { opacity: 0.621; }
  31.4286% { opacity: 0.578; }
  34.2857% { opacity: 0.551; }
  37.1429% { opacity: 0.512; }
  40% { opacity: 0.469; }
  42.8571% { opacity: 0.43; }
  45.7143% { opacity: 0.398; }
  48.5714% { opacity: 0.43; }
  51.4286% { opacity: 0.461; }
  54.2857% { opacity: 0.5; }
  57.1429% { opacity: 0.531; }
  60% { opacity: 0.559; }
  62.8571% { opacity: 0.602; }
  65.7143% { opacity: 0.629; }
  68.5714% { opacity: 0.66; }
  71.4286% { opacity: 0.699; }
  74.2857% { opacity: 0.73; }
  77.1429% { opacity: 0.762; }
  80% { opacity: 0.801; }
  82.8571% { opacity: 0.828; }
  85.7143% { opacity: 0.859; }
  88.5714% { opacity: 0.898; }
  91.4286% { opacity: 0.93; }
  94.2857% { opacity: 0.961; }
  97.1429% { opacity: 1; }
}
@keyframes w3-pulse-check {
  0% { opacity: 1; }
  2.8571% { opacity: 0.961; }
  5.7143% { opacity: 0.922; }
  8.5714% { opacity: 0.879; }
  11.4286% { opacity: 0.852; }
  14.2857% { opacity: 0.809; }
  17.1429% { opacity: 0.77; }
  20% { opacity: 0.738; }
  22.8571% { opacity: 0.699; }
  25.7143% { opacity: 0.66; }
  28.5714% { opacity: 0.629; }
  31.4286% { opacity: 0.59; }
  34.2857% { opacity: 0.551; }
  37.1429% { opacity: 0.52; }
  40% { opacity: 0.48; }
  42.8571% { opacity: 0.441; }
  45.7143% { opacity: 0.41; }
  48.5714% { opacity: 0.441; }
  51.4286% { opacity: 0.469; }
  54.2857% { opacity: 0.5; }
  57.1429% { opacity: 0.539; }
  60% { opacity: 0.57; }
  62.8571% { opacity: 0.602; }
  65.7143% { opacity: 0.629; }
  68.5714% { opacity: 0.672; }
  71.4286% { opacity: 0.699; }
  74.2857% { opacity: 0.73; }
  77.1429% { opacity: 0.77; }
  80% { opacity: 0.801; }
  82.8571% { opacity: 0.828; }
  85.7143% { opacity: 0.859; }
  88.5714% { opacity: 0.898; }
  91.4286% { opacity: 0.93; }
  94.2857% { opacity: 0.961; }
  97.1429% { opacity: 1; }
}

/* Forced colours remove gradient images (Chromium computes background-image: none), so the frame
   becomes one system-coloured hairline inside the box and the selection a 2 px Highlight line.
   Unlayered, to win over the generated outline-none; :where keeps it below the focus rule. */
@media (forced-colors: active) {
  .w3-frame {
    outline: var(--w3-line) solid CanvasText;
    outline-offset: calc(-1 * var(--w3-line));
  }
  .w3-row:where([aria-selected="true"], [aria-current="true"], [aria-pressed="true"], [data-selected], :has(> input:checked)) {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
}

/* Keyboard focus. Unlayered, so it wins over the generated components' `outline-none` and their
   3 px ring at 50 % opacity. An outline survives forced-colours mode, where box-shadow is removed. */
:focus-visible {
  outline: var(--w3-focus-width) solid var(--ring);
  outline-offset: var(--w3-focus-offset);
  --tw-ring-shadow: 0 0 #0000;
}

/* The generated DialogContent renders its own backdrop with no className hook; UI SDK marks it
   data-slot="dialog-backdrop". Unlayered, so it wins over the generated bg-black/10 and blur. The value is
   the game's popup backdrop: overlay movie OverlayPanel.background, #000000 at 0xe5 (0.898). */
[data-slot="dialog-backdrop"] {
  background-color: rgb(0 0 0 / 0.898);
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}

/* Reduced motion: nothing moves, and the selection frame stays at full strength. */
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after,
  ::backdrop {
    animation-duration: 0s !important;
    animation-delay: 0s !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0s !important;
    transition-delay: 0s !important;
    scroll-behavior: auto !important;
  }
}

/* Keyboard focus held still, for a picture of the focused state: the outline of the focus rule. */
@utility w3-focus-held {
  outline: var(--w3-focus-width) solid var(--ring);
  outline-offset: var(--w3-focus-offset);
}
```

Packages this needs beyond Plan 04 Task 1's list: `@fontsource-variable/sofia-sans-condensed` 5.3.1 in place of `@fontsource-variable/geist`, and the five locale packages of section 3.2. All are SIL Open Font License 1.1 (each package's `license` field). Install them with `pnpm add --save-exact`.

### 2.4 CSS conventions

Styling uses Tailwind's scale and the `@theme` / `:root` tokens in `src/index.css` first. When a design value repeats, give it a named token in `src/index.css` instead of repeating literals. Arbitrary `px` values and `calc(…px)` expressions are reserved for rare corner cases; each one must appear in `ALLOWLIST` in `tests/style/simple-values.test.ts` with a short reason, and CSS rules outside `@theme` and `:root` token definitions follow the same check. Do not write fractional `px` values anywhere, and keep opacity to one or two decimals (the two `0.898` surfaces remain for the exact `0xe5` assertions in `tests/ui/design-system.browser.test.tsx`). Animations use a few keyframes with `ease-in-out` rather than per-frame tables, and honour `prefers-reduced-motion`.

When parallel lanes add tokens to `src/index.css`, check for an existing token first, then place new tokens only at the end of `@theme inline` (and of `:root` for custom properties) wrapped in `/* lane <X> */ … /* end lane <X> */`; the coordinator merges the lane blocks. Foundation tokens added in `src/index.css`: `--w3-dialog-fill` (`--color-w3-dialog-fill`), `--w3-text-select` (`--color-w3-select`), `--w3-backdrop`, `--w3-glow-blur`, and `--w3-size-screen`, `--w3-size-title`, `--w3-size-header`, `--w3-size-body`, `--w3-size-row`, `--w3-size-select`, `--w3-size-counter`, `--w3-size-tab`.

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
- Upper case is CSS `text-transform: uppercase` on sentence-case catalogue text, applied exactly where the game's ActionScript upper-cases at run time: the tab labels (`MenuHubTabListItem`), the group header (`W3DropdownMenuListItem`), the region name (`MapMenu.setMapName`), the tooltip title (`TooltipMap`), the dialog title (`ConfirmationPopup`), the legend's category value (`HubMapPinPanel`, used by the layer switch). Nowhere else; in particular the tooltip's "tracked" tag is not upper-cased by code.
- Sizes computed from text, as the game's code computes them: a field's height is its textHeight + 7 (`CommonConstants.SAFE_TEXT_PADDING`); the tooltip is (title textHeight + 7) + (description textHeight + 7) + 35 tall; the region box is textWidth + 20 wide; the tracker's quest band is 70 + textWidth + 5 and an objective band 70 + textWidth (+ 45 for the highlighted one); a quest row's title sits at y 14 over a second line at y 45, at y 6 and 55 when the title takes two lines, and at y 18 alone (`IconItemRenderer`).

Sizes at 1920×1080 (game files; "upper" marks run-time upper case):

| Text | Size | Colour | Align | Notes |
|---|---|---|---|---|
| Tab label | 16.01 px (29 at scale 0.552) | `#9a8a72`; `#000000` on the selected tab and on a disabled tab | centre | upper; letter spacing 0.552 px; leading −2.76 |
| Region name | 24 px | `#a08968` | centre | upper |
| Legend label | 22 px | `#dfdede`; `#bf1f1f` when the category is hidden | left | |
| Legend counter | 20 px | `#dfdede` at run time (the movie stores #ffffff) | centre | |
| Selector value (layer switch) | 21 px | `#ebe3d9` | centre | upper |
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

- The game's elements keep their 1080p sizes in CSS pixels on every screen: a phone shows them at the same CSS size and lays them out in one column (section 9.4). Below 48 rem the atlas's own text that uses the `w3-type-*` roles shrinks by `--w3-type-scale` 0.8.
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

Bitmaps are drawn at the game's size from the texture atlases the extractor reads (`panel-worldmap`, `panel-journal-quests`, `panel-common`, `panel-overlay`). Each symbol of the interface (`GameSymbol`) is an `<img>` of the extractor's file for the device pixel ratio (floor of `devicePixelRatio`, 1 to 3), at the file's own size: the whole CSS pixels round its view box. The file is an SVG, or a lossless WebP where the symbol is one bitmap clipped to its own quad, sampled on the ratio's device pixels whether the bitmap is drawn smaller or larger than its pixels (docs/data-sources.md, Art files; Plan 04 Task SVG fix round 1 moved the enlarged ones, such as the crests and the dialog header at ratios 2 and 3, out of SVG). A bitmap the SVG draws smaller than its pixels is sampled by the extractor on the ratio's device pixels, bilinearly without mipmaps, as Scaleform samples it, because Chromium draws an SVG `<image>` inside an `<img>` mipmapped (Plan 04 Task 16; QuestObjective's legend picture differed in 48.58 % of pixels before). Its edge and its clip are each covered by area, the two multiplied, as the canvas that drew these symbols until Plan 04 Task SVG did. An SVG symbol also gets `will-change: transform`: Chromium rasterizes an SVG image in tiles, and at a tile seam it moved pixels of mapLegendArrowDown at ratio 1 (2.63 % of pixels differing, 0 % with it; measured on the build). Names only:

- Quest crests, nine areas plus "any" (journal `mc_crests_8`, ten frame labels), 58–61 × 60–63 px by area (any, Kaer Morhen, White Orchard, Isle of Mists, Spiral 61 × 63; No Man's Land, Skellige 59 × 62; Vizima 58 × 61; Velen, Toussaint 58 × 60).
- Group header accent bar, per quest type (main, secondary, contract, treasure hunt): 8 × 77, drawn 8 × 57.67 in the group header (height 0.749) and 8 × 77 in the quest row. Its columns: a 1 px highlight at 58 % alpha (main `#ff9200`), a 1 px almost transparent column, then 6 px of colour (main `#de7900` then `#ad5d00` / `#a55900`; secondary `#524d00` / `#423d00`; contract `#007c00` / `#006500`; treasure `#602900` / `#4a2000`).
- Quest row gradient (187 × 80 at the row's left, not the row's width) and tracked background (335 × 80); objective row hover background (187 × 80 drawn 187 × 36.05); the quest row's status markers (succeeded, failed 18 × 22; the "new" frame holds another character); the objective check frame (29 × 29).
- Detail header band per quest type (559 × 109), inside a double frame of 1.15 / 1.4 / 1.15 px in main `#ff9f30`, secondary `#a68206`, contract `#069702`, treasure `#823700`; 563.05 × 109.96 as placed, drawn at alpha 0.59 (the placement's colour transform).
- Journal panel edges (8 × 310, the right one mirrored) and the top line (8 × 3 stretched to 568 px from x 88.9); with the screen's background picture they are one shape of the movie's root, so the extractor cannot take them apart; the journal's root background.
- Tab icons (46.92 px), the selected tab's bands, the change-menu arrows; the group header's open and closed arrows.
- The legend's disabled-category overlay.
- Mouse icons (40 × 40) for hints with a mouse button.
- The pin glow (map.pinGlow) and the map vignette (worldmap 786, 2930.5 × 1053.5 from x −524).

### 4.4 Key cap

worldmap 68 at scale 0.75: a rounded rectangle 37.58 × 31.52 px, ring and face `#191919`, the face the stretched centre slice; the key letter 21 px `#c0ae8c`. Longer key names widen the cap. The letter's baseline is 22.88 px below the cap's top (the field at y 6.26 against the cap's 3.44, then the 2 px gutter and 18100 / 20480 × 28, × 0.75). In the game's key hint (InputFeedbackButton, worldmap 214) the label's field starts 5 px after the cap's width (`TEXT_PADDING_KEYBOARD`), so its text starts 6.82 px right of the cap, and its baseline is 23.8 px below the cap's top. The atlas's `KeyHint` has that layout (Plan 04 Task 16; the first version put the label 15 px away), but only `/design` shows it: the hint bar of section 6.3 is not built, and the shortcut list (section 6.11) sets its labels and caps in a grid of its own. The `#292623` box of the same button (`mcClickRect`, character 63) is shown by `InputFeedbackButton` only when it writes the key as a bracketed text label; the game's hint bar does not use it.

### 4.5 Glow and shadow

- Hint labels and hold prefixes: the game's glow `#000000` at 0x99, blur 3 × 3, strength 1.6, 3 passes. A quality-n box blur of width b has a variance of n(b² − 1)/12, so σ = 1.41 px; drawn as two stacked text shadows of radius 2σ = 2.83 px at 0.6 alpha (`w3-glow`).
- Pin labels: drop shadow `#000000`, blur 2 × 2 in 3 passes, distance 1 at 45°, strength 2.0078 (`tfLabel` of worldmap 567). Three passes of a box blur 2 px wide have σ = √(3 × (2² − 1) / 12) = 0.866 px, a canvas shadow blur of 1.73 px; the canvas draws the text twice for the strength (section 7). A CSS `text-shadow` takes the same blur (both define σ as half of it), so `--w3-pin-label-shadow` is √0.5 px each way and 2 × √0.75 px of blur, used twice.
- QuestAvailableBaW: glow `#fe864b`, blur 7 × 7, strength 2.48 (634/256 = 2.4765625 exactly, the movie's 8.8 fixed point), quality 2 → σ = 2.83 stage px, in stage pixels. The extractor writes it into the pin's SVG as `feGaussianBlur` with that σ in the file's units, then `feComponentTransfer` with an alpha slope of strength × alpha, and the colour under the source (Plan 04 Task SVG; the canvas drew two full passes and one at 0.48 before).
- QuestReturn: drop shadow `#333333`, blur 2 × 2, strength 20, distance 0, angle 45°, 1 pass, on the group that holds the "?" (section 7.5). In stage pixels like every filter: at the map scale the shadow still reaches 1 stage pixel, not 1.98. Its σ = √((2² − 1)/12) = 0.5 stage px. The extractor writes it as an SVG drop shadow of that σ (Plan 04 Task SVG). The canvas drew it with a box blur of its own on the alpha channel, because Chromium's canvas `filter: blur()` leaves an image unchanged for σ up to 0.6 (measured); `feGaussianBlur` has no such floor, and the pin stays open in section 11.6 as before.

### 4.6 Selection

- A selected row shows the game's white double frame, pulsing with the game's alpha per frame, held one frame each (`step-end`):

| Pulse | Frames at fps | Period | Alpha |
|---|---|---|---|
| Map (611): legend row, tracker, the atlas's search field and layer switch | 30 at 24 | 1.25 s | 1 → 0.398 (frame 15) → 1, linear |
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
| Legend row | band, icon, counter, label | as rest (the game has no pointer state) | as rest | white frame, map pulse | — | hidden category: the disabled overlay on the icon, label `#bf1f1f` (run time) |
| Legend arrows | shown while rows lie above or below the six shown (run time) | no look of their own (one frame) | — | — | — | — |
| Group header | band `#0e0d0c`, frame `#1f1916`, label `#a08968` | band `#211f1d` | band `#000000`, frame `#352a23`, label `#a08968` | band `#000000`, frame `#352a23`, label `#ede0ce`, arrow up | — | focused: the focus frame |
| Quest row | gradient, crest, title by colour rule | gradient drawn twice | selection frame | journal pulse | — | tracked: tracked background and the track indicator; succeeded, failed markers; new marker never shown on a quest row (run time: `QuestItemRenderer.UpdateIcons` does not call the base method) |
| Objective row | check frame, text `#a9a598` | hover background | — | white frame, journal pulse, text `#ffffff` | — | tracked ring, done and failed markers |
| Tracker objective | band, `#dfdede`, whole row at alpha 0.5 | — | — | highlighted: track indicator, `#f0be38`, alpha 1 | — | — |
| Check box | ring `#5a483b` | — | — | check `#b0aaa4` | — | row selection: check box pulse |
| Key cap | ring and face `#191919` | — | — | — | the game's DISABLED_ALPHA 0.4 | — |
| Dialog | frame, header bitmap, title, message, input area | — | — | — | — | backdrop 0.898 |

### 5.2 Contrast

WCAG 2.2 ratios, computed for this revision. Translucent surfaces are composited over the darkest background they sit on (`--w3-screen` #040404) and over the lightest large area of the painted map, parchment #c9b48a. Text needs 4.5:1, or 3:1 at 24 px and above; control edges, focus indicators and meaningful symbols need 3:1.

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
| `#c68e5b` hint label | over `#040404` (the hint bar) | 7.25 |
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
| `#bf1f1f` hidden category label | row band over light map | 2.23 (fails) |
| `#635f5e` disabled | solid panel | 3.08 (exempt) |
| `#ff9900` focus outline | panel over light map | 7.75 |
| `#45362d` frame line | panel over screen | 1.69 (decorative) |

### 5.3 Where the game's colours fail

The atlas draws the game's colours. These fail WCAG 2.2 where they appear:

| Game value | Where | Ratio | What the atlas does today |
|---|---|---|---|
| Failed quest title `#9c1509` | Journal list | 2.33 | Drawn as the game; the failed state is also the failed marker and hidden text for screen readers |
| Hidden category label `#bf1f1f` | Legend over the map | 2.23–3.41 (measured) | Drawn as the game; the state is also `aria-pressed="false"` and the disabled overlay on the icon |
| Done objective `#6b6a69` | Journal objectives | 3.60 | Drawn as the game; the done marker and hidden text carry the state |
| Second line `#7f7f7f` | Quest rows | 4.15 over the light map, 4.85 on the solid panel | Drawn as the game; the journal's rows sit on dark panels, not over the map |
| Selection pulse low point 0.398 | Every selection | decorative | The focus indicator is the accent outline, not the pulse |

Five more pairs fail when measured in the browser. `tests/contrast/contrast.browser.test.tsx` reads the colours that `getComputedStyle` reports, composites the background colour and opacity of each element the text sits inside, and a dialog's backdrop, onto the two bases of section 5.2 (`#040404` and parchment `#c9b48a`), and keeps the lower ratio. It cannot see bitmaps. The vignette over the map's edges is black, so for the pairs over the map the light-map figure is a worst case. The test holds each ratio below to within 0.05.

| Pair | The game's colour | Measured, dark / light map | Needs | Smallest change that passes |
|---|---|---|---|---|
| Search placeholder | `#cba084` at alpha 0.4 (the game's text input) | 2.25 / 1.10 | 3:1 (28 px) | No alpha of `#cba084` passes while the field lies on the bare map. With the panel fill `#0e0d0ce5` (section 4.2) under the field: `#cba084a0`, 3.47 / 3.02 |
| Tracker objectives that are not highlighted | `#dfdede`, the whole row at alpha 0.5 | 4.24 / 2.94 | 4.5:1 (23 px) | No text colour passes at alpha 0.5. The whole row at alpha 0.68 (`ad`) instead of 0.5: 7.20 / 4.55 |
| Check box ring, not checked | `#5a483b` on the dialog fill | 2.25 / 2.24 | 3:1 (control edge) | `#6c5c50`: 3.05 / 3.03. The generated box shows only while the game's check art loads; the art covers it afterwards |
| Search text | `#cba084` (the game's text input) | 7.18 / 1.26 | 3:1 (28 px) | `#7c6251`: 3.00 / 3.01. Or the panel fill `#0e0d0ce5` under the field, which keeps `#cba084`: 6.58 / 5.25 |
| Focus outline of the Shortcuts opener | `#ff9900` (the game's track indicator and pin glow, the atlas's focus colour), 2 px outside the button, on the bare map | 9.58 / 1.06 | 3:1 (focus indicator) | `#8e5500`: 3.37 / 3.01. Or a dark ring next to the outline, which keeps `#ff9900`: 9.81 against `#000000`. The card's buttons pass (7.75), since their outline lies on the card's panel |

The review that listed the first three computed the search field over a panel; the field has none and lies on the map, which is why the search text appears here too.

Not measurable from CSS: the dialog title `#888478` is painted over the game's header bitmap (section 6.10), not over the dialog fill. Against the fill alone it reads 5.22 / 5.19, but what lies under the glyphs is the bitmap, which computed styles cannot see and the test fixture does not have. It needs a measurement against the extracted header art before it can count as a pass.

Raising these colours would break the match with the game. Whether to keep the game's values or raise them for WCAG is the owner's decision (section 13).

## 6. Components

### 6.1 Inventory

Plan 04 Task 1's inventory stands, with the rows later plans add. The look of each part is the game element named:

| Part | Built from | Game element (or "atlas", section 12) | File |
|---|---|---|---|
| Top bar | `nav` with the tab as a UI SDK `Button` rendering the router's link | the tab row (common 554, tabs 90, change-menu arrows 397) | `src/ui/TopBar.tsx` |
| Region name | `h2` | the region box (worldmap 792, frame 790) | new component |
| Search field with result list | UI SDK `Autocomplete` fed MiniSearch's results | atlas, derived from the text input (overlay 34) | `src/ui/SearchBox.tsx` |
| Filter panel | buttons with `aria-pressed` | the legend (worldmap 623 with rows 612, arrows) | `src/ui/MapFilters.tsx` |
| Layer switch (Plan 03) | `fieldset` with two arrow buttons and an `output` | atlas, derived from the pin category button (worldmap 620) | `src/map/LayerSwitch.tsx` |
| Feature card | `section` | the map tooltip (worldmap 656 with frame 650, tracked tag 595 and track indicator 637), plus the atlas's buttons | `src/ui/FeatureCard.tsx` |
| Key hints | `kbd` and label | the button hint (InputFeedbackButton 214 with key 68) | new component |
| Tracker (Plan 05) | `section` | the quest tracker (worldmap 648: quest box 647, objective rows 644, pin icon 635) | new component |
| Quest panel and journal (Plan 05) | `section`, list boxes | the journal: group header 136, quest row 119, objective row 185, detail header 215, scroll bar 173; the map panel frame round it | `src/quests/QuestPanel.tsx` |
| Interior dialog, shortcut list | shadcn `Dialog` | the message dialog (overlay 400) with check box rows (406) and key hints | `src/interiors/InteriorDialog.tsx`, `src/shortcuts/ShortcutHelp.tsx` |
| Pins, clusters, footprints | OpenLayers canvas styles | pin sprite; clusters are atlas (section 12) | `src/map/features.ts` |

### 6.2 Skinning the generated components

`src/components/ui/` is never edited. What tokens cannot reach is overridden by class lists passed as `className` or by the unlayered rules of the stylesheet:

| Generated class (component) | Why it must be overridden | Override |
|---|---|---|
| `bg-black/10 supports-backdrop-filter:backdrop-blur-xs` (dialog backdrop) | The game's backdrop is `#000000` at 0.898 with no blur | The unlayered `[data-slot="dialog-backdrop"]` rule: 0.898 black, no blur |
| `rounded-xl bg-popover p-4 gap-4 ring-1 ring-foreground/10 sm:max-w-sm` (DialogContent) | The dialog is the game's message dialog | `w-auto max-w-none gap-0 rounded-none bg-transparent p-0 ring-0 sm:max-w-none`, the game dialog inside |
| The zoom and fade of DialogContent (`data-open:animate-in`, `zoom-in-95`) | The game shows popups at once | Removed |
| `outline-none focus-visible:ring-3 focus-visible:ring-ring/50` (all) | About 2.7:1, and box-shadow disappears in forced colours | The unlayered `:focus-visible` rule |
| `text-sm`, `font-medium`, `rounded-*` | One size per game field, one weight, square panels | Text is placed by the game's fields (section 3.3); `--radius: 0rem` |
| The built-in close button (DialogContent) | Its label is the literal word `Close` | `showCloseButton={false}` always (Plan 04) |

### 6.3 Top bar

- The game's build 5.0 has no screen title. The top bar is the tab row: one tab per page (Map, Quests), centred, 110.42 px apart, between the two change-menu arrows. Each tab is the game's tab icon (46.92 px) over its 16.01 px upper-case label in `#9a8a72`; the current page's tab shows the selected bands, the selected icon (`mcTestElem` at `selected_up`: another bitmap, 46.93 px, drawn black by colour multiply 0, centred on the same point) and a `#000000` label and has `aria-current="page"`.
- Bar origin y 16 (TopNavigationBar at 960, 16); tab icon top y 6.75 (`mcTestElem`'s centre at y 30.25, less half the icon); the change-menu arrows' top y 34.
- The change-menu arrows (`btnChangeMenu`, 29 × 26 at scale 1) sit 27.25 px below the tab icon's top, the right one from 143.75 px right of the bar's centre, the left one turned by 180° and ending 152.75 px left of it. They are decorative: there is no other tab to change to. The selected bands (121.03 × 76.19) start 4.2 px left of the tab and 4.95 px above its icon. The atlas rounds these places to whole px (arrows at 144 and −182 from the centre, the bands at −4 and −5, the tab 110 wide, its icon box 47).
- Each tab is a UI SDK `Button` that renders the router's link, so it stays a link and an agent can press it.
- The large "WORLD MAP" heading with neighbouring titles of the first version is removed: that was the 2019 build's look.
- Hint bar: key hints right-aligned at the game's position (ending at x 1788.25, y 1006), 15 px from one label's end to the next key (`ModuleInputFeedback` BUTTONS_PADDING 15). Only shortcuts that exist (section 6.12). Hidden below 64 rem.
- The fan-work notice sits at the bottom left (x 59.2, y 1011.75), section 12.

### 6.4 Search field and results

Atlas element, section 12. The field is the game's text input: `frameInput` at the field's width and 50 px high, `#ffffff` at 0.098 inside, 28 px text in `#cba084` (the `--text-w3-field` token, the same on every screen), the placeholder at 0.4. The text is set where overlay 34 sets the input's field (`textField` at (7, 7), 286 × 37.3, no margins): the pen 9 px from each side (the field's 7 plus the 2 px gutter) and the baseline at 9 + 18100 / 20480 × 28 = 33.75 px. Chromium centres an input's line in its content box; without padding below it lays the baseline out at 34, 0.25 px under the game's, as whole px allow. The atlas's first choice, a `10px` inset inside the input's 1 px border, set the pen 2 px further in and the baseline 0.25 px lower (Plan 04 Task 16). Keyboard focus shows the map's white selection frame, pulsing, and the accent outline. The result list is not prototyped; it uses the legend row's look (row band, 22 px `#dfdede`, the selection frame on the highlighted option, from `data-highlighted`).

The field is a UI SDK `Autocomplete`: MiniSearch ranks the results (`filter={false}`), the first is highlighted (`autoHighlight`), and the arrow keys stop at either end (`loop={false}`). A person's choice arrives with its item; an agent's `setValue` with a result's name or id arrives as the entry's id, which the box looks up only for an agent, so typed text never chooses. Once typing pauses, the result count is announced through `search.resultCount`. The list is the component's popup in the top layer, right under the field and as wide as it, at every width: below 64 rem it lies over the column instead of pushing it down, on the page's fill (`--w3-screen`), so the buttons under it do not show through the translucent rows. It scrolls inside the room below the field, and from 64 rem inside `--search-results-max-height` when the page sets it. "No places found" is the component's empty status. It sits outside the popup, so it is in the page before its message, and while nothing matches the list stays closed and Escape reaches the page. Escape clears the field, except while an input method composes; while results show it stops there, otherwise it goes on to the page.

### 6.5 Filter rows

- The legend: rows 349 × 35, 35 px apart, the list's first row at the bottom (row 1 at x 60.05, y 856.6). Six rows show at a time (`HubMapPinPanel.SHORT_LIST_COUNT`); 18 in the long list.
- A row: the category's map symbol at ×1.8 with its origin at (19.85, 18.35) px, where worldmap 612 places `mcIconContainer` (397, 367 twips) and the symbol sits on the container's origin; the canvas covers the whole CSS px round the symbol's view box, so the origin keeps its fraction. The prototype centred the view box in a 29.75 px box at x 5, which put 92 of the 136 symbols more than 0.5 px and up to 4 px off the game's place (Plan 04 Task 16); the counter between the left and right arrows (`#929292`, 20 px counter in a 65.35 px field at x 48.3); the label 22 px from x 126.6. The row band keeps the movie's x 0.25 and is 126.6 − 0.25 + textWidth + 10 px wide, and the selection frame takes the same width (run time, `HubMapPinCategoryItemRenderer.setData`; the movie stores 348.5 px). The 2019 screenshot shows the band from x 28.91 to about 12 px past the label's ink; the game files win (section 1).
- Arrows: the up arrow shows while rows lie above the six (its y is item 6's, 64.75 px below its design place); the down arrow while the list is scrolled. They have no hover look.
- The atlas's arrow targets are 40 × 24 px, 4 px left of the rows, with the upper target starting 22 px above the viewport and the lower one immediately after it. Four pixels of inline padding preserve the row focus outlines without exposing the next rows.
- A hidden category: the label turns `#bf1f1f` and the icon shows the game's disabled overlay. Each row is a `button` with `aria-pressed`.
- Plan 04 Task 11's two `fieldset` groups (categories, then expansions) and Plan 05's quest type group are listed in this one legend, in that order; their names are rows of the list.

### 6.6 Layer switch

Atlas element, section 12: the pin category button (worldmap 620) as a switch. Frame 616 at 348.42 × 47.15, the arrows 35.35 × 33.25 (each holds its symbol's image, rounded up to whole px, 36 × 34, at its top left, so the drawing keeps its place), the value 21 px `#ebe3d9` centred and upper case. The arrows step to the previous or next layer; an unavailable layer is skipped and its option is announced as `map.layer.unavailable`. Keyboard focus shows the button's selection frame (map pulse) and the outline.

### 6.7 Region name

The region box (worldmap 792): frame 790, 48.14 px tall, the name 24 px `#a08968` upper case, centred, its baseline 31.51 px below the box's top (the field at y 895.25 in a box from 886.95, then the 2 px gutter and 18100 / 20480 × 24; the first version had it 0.65 px higher). The atlas draws the box 48 px tall. Its width is textWidth + 20 (`MapMenu.MAPNAME_SAFE_PADDING` 10 each side), growing to the right from x 59.2 (the background's registration point is its centre and the clip moves by half the change). Desktop: at (59.2, 116.7), an atlas placement (section 9.2). Plan 04 Task 11's heading keeps its role.

### 6.8 Feature card

- The game's tooltip (worldmap 656). Panel 618.28 px wide, `frameMap` with the panel fill; the title band's outline `#45362d` at 0.659, 615.25 × 42.9 at y 4.45; the title 24.96 px `#ffffff` centred, upper case, wrapping in a 593 px field; the description 23 px `#b8aa98` centred, wrapping, leading 1.
- Height as `TooltipMap` computes it: (title textHeight + 7) + (description textHeight + 7) + 35; the delimiter 4 px under the title's text and the description 4 px under the delimiter.
- The atlas currently shows the title by itself. The game title's line is 29.23 px (24.96 px with the face metrics and field leading), and the original atlas card with actions allowed 111 px beyond the title's lines. The band follows the final line when it wraps and stretches across the card with a 2 px inset.
- The tracked tag above the top left: frame 595 154.55 × 29.58 at y −29.65, the track indicator at x 5.25, the label 24 px `#b0834e` at x 30, in the catalogue's case.
- Actions (atlas): `feature.open` and `feature.close` as the atlas's buttons under the description, centred; the card is 64 px taller than the game's tooltip.
- Desktop: anchor the 620 px card 106 px above the stage bottom and 318 px left of the centre line. The action row leaves 16 px of space at the bottom of that anchor box. Phone: full width less 10 px each side, under the map.
- When that anchor falls inside the left column's clearance, the card starts at x 424. The legend starts at x 60, runs 349 px wide, and needs 4 px for its focus outline plus 10 px beside it. The card narrows as needed to leave 10 px at the window's right edge. The journal shares the left clearance and the card's bottom inset and leaves another 10 px above the measured card on narrower desktop screens.

### 6.9 Floor preview

Built from the panel frame and fill, the picture inside at its own aspect ratio, the caption 20 px `#cccccc`. The panel shifts inward at the viewport edges so its action remains reachable.

### 6.10 Interior dialog

The game's message dialog (overlay 400): body `#0e0d0c` at 0.949 in `frameDialog`, the header bitmap (512 × 64), the title 24 px `#888478` centred and upper case (`ConfirmationPopup`), the message 24 px `#eddec1` centred; the input area (`frameInputArea`) holds the buttons. The height is the message's y + textHeight + 10 (`HEIGHT_PADDING`). At most 720 px wide (Plan 04). Measured from the top of the frame (`mcBackground`, y −1.35 in the movie): the header bitmap 512 × 64 at y −2.1, 2.1 px of it above the frame and drawn over it, centred (the game's x 1.1 in a 513.55 px frame); the title's baseline at 40.76 px and the message's first baseline at 100.06 px (the fields at y 17.55 and 76.85, then the 2 px gutter and 18100 / 20480 × 24), lines 28.18 px apart (leading 2). The text keeps the game's 24 px on every screen (section 3.4), and each block starts at its first line's cap top (`text-box: trim-start cap alphabetic`), so its baseline does not depend on the face's ascent. The first version put the header 2.1 px low, the title 1.9 px high and the message 14.5 px high (Plan 04 Task 16). Floor buttons are the atlas's buttons with `aria-pressed`, the label's baseline the region box's (section 12). Backdrop `#000000` at 0.898, no blur, no animation. Escape closes it and returns focus to the opener (tested).

### 6.11 Shortcut list

The same dialog. Each shortcut is a row of its label (the key hint's label type) and its key cap (section 4.4), in a two-column grid (`dt` and `dd`), not the key hint's layout; the single-key switch is a check box row (overlay 406) with the check box pulse, its label's text 24.9 px right of the check's centre (the row's field at x 22.9, then the 2 px gutter; the first version had 22 px).

The atlas uses 32 px key caps and a 25 px offset from the check's centre to the label. The checkbox remains usable while its artwork loads. The guide's trigger and keyboard shortcut each restore focus to their opener when the dialog closes.

### 6.12 Key bindings

Plan 04 Task 1's table, with Task 15's changes and Plan 05's `Q` row:

| Key | Where | Effect |
|---|---|---|
| Tab | Anywhere | Reaches the search field, the quest panel's toggle and the panel, the Filters button, every legend row, the map, the shortcut list opener, the layer switch arrows and the card's buttons. Inside the floor dialog it reaches the floor buttons and Close. Inside the shortcut list it reaches the single-key switch and Close. |
| Arrow keys | Map focused | Pan |
| `+`, `-` | Map focused | Zoom in, zoom out |
| `/`, Ctrl+K (⌘ K on macOS) | Anywhere but a text field; Ctrl+K in a text field too | Focus the search field |
| Up, Down | Search field | Move through the results |
| Enter | Search field | Choose the active result |
| Escape | Search field | Close the list when it is open; otherwise empty the field, and Escape also acts as in the row below |
| Escape | No dialog open and no result list open | Close the preview, else the feature card, else the filter panel, else clear the selection |
| Enter | Map focused, a feature with an interior selected | Open its floor plan |
| Escape | Dialog open | Close it and return focus to where it was |
| `L` | Anywhere but a text field | Switch to the next map layer |
| `F` | Anywhere but a text field | Open or close the filter panel (on phones; wider, the legend is always shown) |
| `[`, `]` | A floor plan open | The floor below, the floor above |
| `?` | Anywhere but a text field | Show the list of shortcuts |
| `Q` | Anywhere but a text field | Open or close the quest panel |

The list of shortcuts has a switch for the single-key shortcuts (`/`, `L`, `F`, `[`, `]`, `?`, `Q`), on by default. Turned off, Ctrl+K and Escape still work (WCAG 2.1.4). The game has no zoom indicator and the atlas adds none; the map zooms with the wheel, a pinch, and `+` and `-`.

### 6.13 Quest panel and journal

Plan 05's quest panel takes the journal's elements and the tracker's, read from the game (`gameplay/gui_new/swf/journal/panel_journal_quests.redswf`, the world map movie for the tracker; Plan 05 Task 5 lists every element with its source and size). The atlas has one screen, so the panel is one journal column over the map at the top right, from 64 rem: the toggle is the tracker's title box, the panel opens under it, and with the panel closed the chosen quest is shown in the tracker's rows. Positions inside a part are from that part's top left.

- Group headers (journal 136): a box 564.65 × 65.45. The band 564.65 × 57 at (0, 4.65); the frame 565.75 × 57.9 at (0, 4.25); the accent bar 8 × 57.67 at (0, 4.3); the label 24 px `#a08968` at (26.15, 21.35); the closed arrow (18 × 14) at (527.75, 25.2), the open one at (527.75, 23.55); states of section 5.1; focus shows sprite 112 (573 × 65.5 at (−5.1, 0.5)). The atlas uses one Accordion with all groups initially open, and each header sits 12 px right of its rows.
- Quest rows (journal 119): a box 573.75 × 91.2, 88.2 px apart, the first directly under its header. The row gradient (187 × 80) at (17.2, 6.3), drawn twice on hover; the type bar 8 × 77 at (15.85, 8); the area crest at (28.2, 17.05); the title 24 px at (124.65, 13.65) in a 447.55 px field, coloured by the rule of section 2.2; the second line 22 px `#7f7f7f` at (124.65, 57.4); the level field (the game shows `data.area`, empty in the game's capture). Focus and selection show the journal pulse, sprite 112 as the row places it (565.19 × 88.82 at (12.6, 1.4)). The status markers and the tracked background show progress, which the atlas does not have.
- Objectives (journal 185): a box 549.8 × 31.4, 38 px apart. The check frame (29 × 29) at (7.1, 0.45); the text 24 px `#a9a598` at (52.6, 1.4) in a 470.1 px field (height from textHeight as the game's code sets it); the hover background (187 × 36.05) at (−3.8, −3.4); the selection, a white double frame 525.57 × 42.71 at (0.95, −6.75), pulsing, the text `#ffffff`. The done and failed markers show progress and are not drawn.
- Detail header (journal 215, as `MC_MODULE_TextAreaLegend` places it): 563.05 × 109.96 at alpha 0.59; the crest at (13.2, 27.15); the title 25 px `#ffffff` at (87.95, 9.7) in a 471.05 px field; the location and difficulty fields stay empty.
- Description: 24 px `#a9a598`, leading 0. Scroll bar (journal 173): track `#384b5e`, 1.9 px, at 12 % (0.4 in the shape, 0.301 in the placement), thumb 24.1 × 50.35, ring `#392f28`, body `#4c3e35`. The panel uses the browser's thin scroll bar in those two colours.
- The panel itself: the map panel frame and fill (`frameMap`), 594 px wide, its rows 10 px inside. The frame sits above the scrollable rows. See section 9.2 for its stage placement. The journal's own columns (edge bitmaps at x 84.4, 656.85, 690.5, 1252.45, 1265.5 and 1827.45, the top line 568 px from x 88.9 at y 160.25) belong to the game's full-screen journal.
- Tracker over the map (worldmap 648), relative to the quest box's anchor (1874.1, 175.9): the title box is the map panel frame (616) 46.01 px tall, its top right corner at (+0.2, −0.6), as wide as the text plus 75; the title 24 px `#ffffff` right-aligned, ending 51.2 px left of the box's right edge, 10.55 px below its top; the quest pin icon (28 × 34.6, `#ffa900`) 38.2 px left of the right edge, 5.75 px down. The objective rows (644) 36 px apart, the first band's top right corner at (+0.15, +55.15): the band `#000000` at 0.749, 665.85 × 34; the text 23 px right-aligned, ending 50.9 px left of the band's right edge, 5.25 px down; the others at alpha 0.5 with `#dfdede` text and the objective pin (30 × 30) 33.65 px left of the right edge; the highlighted row with `#f0be38` text, the generic pin (27.4 × 27.4) 32.45 px left of the right edge and the track indicator (23.45 at 1.169, 27.41 × 27.41) 6.45 px right of the band's left edge. The track indicator is four `#ff9900` arcs, the same drawing as the journal's "tracked" marker. No track indicator on the quest box. The selected row shows the tracker's white selection (638), the band's size, with the map pulse.
- `quests.hidden` and `quests.reveal` use the atlas's text and buttons.

From 64 rem, the journal uses the full 594 px wherever it fits. At narrower panel widths, the journal caps the rows to the available space so objective text can wrap. The group header's arrow and label use right-side insets, the objective selection frame grows with the text, and below 64 rem the tracker body takes the column's width. The desktop tracker is 666 px wide with a 46 px title box. Its highlighted pin sits in a 28 px image, with the 27.4 px drawing at the left edge. The image's 4 px right inset leaves about 5 px after the drawing.

### 6.14 Quest type filter

Rows of the legend (section 6.5), one per quest type, with the type's accent bar (8 × 77) scaled to about 30 px tall and centred in the legend's icon box. Main quests, Secondary quests, Contracts and Treasure hunts are the visible captions in both the legend and journal. The legend toggles have their own accessible names, such as “Contract filter”, so an agent can choose the intended control.

### 6.15 Pending, not-found and failure states

| State | Plan | Look |
|---|---|---|
| Region loading (`region.loading`) | Plan 03 | A paragraph 23 px `#b8aa98`, centred in the map area on `--w3-screen`. No spinner |
| Region not found (`region.notFound`) | Plan 03 | The message dialog's body without backdrop, title and message; the home link (`nav.home`) as the atlas's button |
| Region failed to load (`region.loadFailed`) | Plan 03 | The same without the link |
| No route (`notFound.message`) | Plan 01 | The same, with the home link |
| No map data (`home.noData`) | Plan 03 | The same |
| An unavailable layer | Plan 03 | Section 6.6 |

Not prototyped; composed from prototyped elements.

## 7. Map symbols

### 7.1 Sprites and scale

- Each symbol is the game's pin sprite frame, a list of fills, strokes, clips, bitmaps and filtered groups in the game's stage units, read by the extractor, which writes each as picture files, one per device pixel ratio 1 to 3 and per scale (map and legend): an SVG, or a lossless WebP where the frame is one bitmap drawn no larger than its pixels (docs/data-sources.md, Art files). Every stroke is at least one device pixel wide, as Flash draws it. OpenLayers shows the map's picture for the map's pixel ratio as an `Icon` of the image's natural size with `scale` = CSS width ÷ natural width and the anchor in the image's pixels: an `Icon` sized in CSS pixels crops a raster at ratio 2 or 3 to its top-left quarter or ninth (QuestObjective at ratio 2: 15.40 % of pixels differing; 0.00 % at ratios 1 to 3 for Alchemic, MonsterNest, QuestObjective, RoadSign and QuestReturn drawn by OpenLayers against the same file in an `img`, Plan 04 Task SVG). The legend shows its picture as an `<img>`.
- Scale on the map: 1.5 × 1.3227 = 1.984. The pin sprite's placement inside MapPinIco is 86,686 / 65,536 = 1.3227 (game files, a 16.16 fixed-point matrix value), and `StaticMapPinDescribed.configUI` sets the icon to `UNSELECTED_PIN_SCALE` 1.5 (ActionScript). A road sign (stage bounds 13.1 × 16.3) is therefore 26 × 32.3 px; the 2019 screenshots measure road signs 28–31 px tall.
- Scale in the legend: 117,964 / 65,536 = 1.8 (game files: the filter list renderer's placement of the pin sprite).
- Each picture puts the symbol's origin where JPEXS 26.6.0, the reference renderer, puts it in its export of the frame (381 and 401 twips into a canvas of 791 × 878 twips, with 2 stage px more on each side), between pixels, in a picture of whole CSS px: 83 × 92 with the anchor at (39.797, 41.781) on the map, 76 × 84 with the anchor at (36.29, 38.09) in the legend. So the check compares JPEXS's render unresampled (section 11.6). The map draws the picture on a whole device pixel; the legend row places its `<img>` at whole CSS px, the anchor rounded: 0.44 px right of and 0.26 px above the exact place, where the canvas drew it between pixels before.
- 8 px of room round each sprite for the selection glow. A selected sprite grows on each side until the whole glow fits: the glow is centred on the anchor at the pin's scale, 33.85 stage px × 1.984 = 67 px across, wider than most view boxes plus 8 px. A symbol's own filters need none: their reach is inside the symbol's view box.

### 7.2 Look

| Element | Look | Source |
|---|---|---|
| Symbol | The game's shape and colours, in the extractor's picture files (section 7.3) | game files |
| Selected | The game's pin glow (worldmap class `PinGlow`, frame 0, extracted as the symbol `pinGlow`, 33.85 × 33.85, written as picture files like a pin): the glow bitmap, 31 × 30 placed at 0.8516 inside the symbol, and four `#ff9900` arcs; centred on the pin under the symbol, at the pin's scale and no other factor; drawn above other pins | game files; the glow's scale against the game is not verified |
| Dimmed | Every colour × 0.6, so white becomes `#999999` | game files (disabled pins `#999999`) |
| QuestAvailableBaW | The symbol's glow of section 4.5, an SVG filter in its picture | game files |
| Label | `tfLabel` of StaticMapPinBase (worldmap 567): 23 px, `#ffffff`, centred on x −2 from the pin's point (the field from −241, 478 wide), its baseline 34.68 px below it (the field at y 12.35, then the 2 px gutter and 18100 / 20480 × 23), whatever the symbol; the field is not scaled with the icon. The canvas sets it at 23 × `fontScale` (section 7.3), so its capitals are as tall as the DOM's | game files |
| Label shadow | Section 4.5: `#000000`, σ 0.866 px, offset 1 px at 45°, drawn twice (strength 2) | game files |
| Clusters | Atlas, section 12 | atlas |

- Footprints (Plan 04) are a 1 px `--w3-pin-outline` line, 2 px `--w3-accent` while hovered. Not prototyped.
- Objective markers (Plan 05) use the game's QuestObjective pin frames where the extractor can draw them (section 13) and the pin radius circle `#ffcc00` at 0.298 with a 0.3 px line. Not prototyped on the map.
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

## 8. Motion

| What | Duration | Source | Reduced motion |
|---|---|---|---|
| Selection pulse, map | 1.25 s, 30 steps, 1 → 0.398 → 1, endless | game files (611) | Off; the frame stays at full strength |
| Selection pulse, journal | 1.16667 s, 35 steps, 1 → 0.398 → 1 | game files (112) | Off |
| Selection pulse, check box row | 1.45833 s, 35 steps, 1 → 0.41 → 1 | game files (406) | Off |
| Pan or zoom the atlas starts | 250 ms (`MOVE_DURATION_MS`) | Plan 04 | Instant |
| Hover before the floor preview | 350 ms (`HOVER_DELAY_MS`) | Plan 04 | Unchanged; a delay, not motion |
| Dialog open and close | Instant | game files (the overlay shows at once) | Instant |

- The reduced-motion block in the stylesheet sets every animation and transition to 0 s and one iteration. A test confirms the pulse stops under it.
- The game's other timings (MapMenu ANIM_TIME 0.22 s, the tab highlight 47 frames at 30 fps) belong to transitions the atlas does not have.

## 9. Layout

### 9.1 Breakpoints

| Width | Layout | Source |
|---|---|---|
| From 64 rem (1024 px) | The game's screen: parts at their 1080p positions, each anchored to the screen edge or corner the game anchors it to | atlas, from the game's stage |
| Below 64 rem | One column: tab row, search and Filters button, map, Shortcuts, layer switch, card, notice | Plan 04 |
| Below 48 rem | The atlas's own text at type scale 0.8 | atlas |

Plan 04's 48 rem aside breakpoint moves to 64 rem: the game's legend and tooltip need 1024 px.

From 64 rem the map area stretches between the bars, and the vignette stretches with it. The feature card follows the desktop placement in section 6.8, and Shortcuts sits above the layer switch (section 9.2).

### 9.2 Map screen at 1920×1080

Positions are the game's stage coordinates (x, y), at their run-time places where code moves them:

| Part | Position | Anchored to | Source |
|---|---|---|---|
| Tab row | centred; bar origin y 16; tab icon top y 6.75; arrows' top y 34 | top centre | game files (TopNavigationBar at 960, 16; `mcTestElem` centre at y 30.25) |
| Map area | 0, 110 to 1920, 970 | — | game files (`mcVisibleArea`) |
| Vignette | in the game's mask, 95.75 px from the top, 104.25 px from the bottom, −2.25 px from the left and 2.25 px from the right edge; fitted to the map area, stretches with it; the picture (2930.5 × 1053.5 at −524, 1 at 1080p, alpha 0.5 in the PNG's pixels) in fractions of that box | all four edges | game files (786; the mask at root depth 2, `clipDepth` 184) |
| Region box | 60, 117 | top left | atlas: the model's timeline keeps the box off screen (y −770.25) and no code read sets its y; the 2019 build showed it under the legend |
| Search field | 60, 178, 330 × 50 | top left | atlas |
| Legend | bottom at y 844, x 60; rows 35 px apart upwards | bottom left | game files (623), raised 48 px by the atlas to clear the shortcut opener and the down-arrow target |
| Shortcut list opener | 48, 874, 136 × 34 | bottom left | atlas, 5 px above the layer switch |
| Layer switch | 48, 913 | bottom left | the game's pin category button |
| Fan-work notice | 59.2, 1011.75 | bottom left | atlas |
| Tracker | quest box at 1874, 175 | top right | game files (648) |
| Quest panel (Plan 05) | top y 231, right edge x 1874, 594 px wide, under the tracker's title box | top right | atlas (section 6.13) |
| Feature card | anchor bottom at y 974, left edge x 642 | bottom centre | game files (656) |
| Hint bar | right end at 1788.25, y 1006 | bottom right | game files (hint bar 137.65 to 1788.25) |

The desktop search list keeps at least three 35 px rows. At full stage height it stops before the legend's up arrow. Below roughly 803 px tall the list can overlap the legend and stacks above it.

### 9.3 Journal at 1920×1080

| Column | Edge bitmaps at x | Source |
|---|---|---|
| Quest list | 84.4 and 656.85 | game files (panel edges); the screenshot agrees to 0.5 px |
| Objectives | 690.5 and 1252.45 | same |
| Description | 1265.5 and 1827.45 | same |

The group header at (91.2, 164.7), the first quest row's box at (79.85, 230.21), rows 88.2 px apart; the detail header at (690.45, 165.05).

### 9.4 Phone at 390×844

| Part | Size | Notes |
|---|---|---|
| Tab row | 110 px | The same tabs, centred |
| Bar | search field and Filters button, 10 px padding and gap | The Filters button is the atlas's button with `aria-expanded` |
| Map | 62 dvh | Plan 04 |
| Filter panel | over the map's top, the panel fill with the legend | Closed at first (Plan 04); before the map in the Tab order |
| Shortcut list opener | under the map, 136 px wide, 10 px from the left | Sits 10 px above the layer switch. |
| Layer switch | below Shortcuts, 10 px from the left | Keeps its width up to the available space. |
| Feature card | below the layer switch, full width less 10 px each side | The page scrolls |
| Notice | under the card | |

## 10. Accessibility

- Contrast: section 5.2. Where the game's colours fail, section 5.3.
- Focus: a 2 px solid `--w3-accent` outline at 2 px offset on every focusable element, unlayered so that the generated `outline-none` cannot remove it: 9.12:1 on a panel over the screen, 7.75:1 over the light map. Rows add their pulsing selection frame. In forced colours the outline stays.
- Forced colours: the game's frames are images and disappear; the frame becomes one `CanvasText` hairline and selected rows a 2 px `Highlight` line. Checked in Chromium's emulation only.
- Upper case: always CSS `text-transform` on sentence-case text, only where the game's code upper-cases (section 3.3). `lang` on `html` must be the active locale.
- Screen readers: decorative symbols and bitmaps are `aria-hidden`. Done, failed and hidden states have text, not only a colour. Not tested with a screen reader.
- Target sizes (WCAG 2.5.8, 24 × 24 px minimum): legend rows 349 × 35, the legend's scroll arrows 38.95 × 24 (their symbols' boxes, larger than the arrows drawn in them), layer-switch arrows 35.35 × 33.25, quest rows 91 px, buttons and the search field 47–50 px.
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
- `exemptions`: boxes that are not compared, each named with the section that says why. The coverage rule counts them as covered. `results.md` lists each with its reason under its own heading, the console counts them, and an exemption for a box that is not on `/design` fails the run. They are the cluster badge (`pins/badge/rest`) and the single-category cluster's count box (`pins/cluster-one-type/rest`), which have no original (section 12), and the pin label (`pins/label/rest`), which is text (sections 7.2 and 11.4).

An entry judged against a screenshot (fixed thresholds) is compared as opaque; every other entry is judged against its calibration.

Scope: fidelity is per element. Every game element on `/design` is compared on its own: the pins (map, legend and selected), the frames, the interface symbols, and the interface parts JPEXS exported. The composite boxes and the screens are the atlas's own layout, built from game elements; they are not fidelity targets, because the atlas adds features the game does not have. The composites left out are `legend/row/*`, `legend/arrows/rest`, `keys/hint/rest`, `dialog/checkRow/*`, `dialog/shortcuts/rest`, `dialog/interior/*`, `shell/tab/selected`, `shell/region-name/rest`, `card/feature/rest`, and the other composite boxes of `/design` (buttons, layer switch, search, floor preview, quest panel). Their geometry is tested against the game's fields instead (the drawing fixes below). The groups `app screens` and `app screenshot map pins` are not built for the same reason; the pins are compared per element against JPEXS renders.

The check ran on 2026-12-09 against this branch's build with the real game's extraction, with 476 entries built from `reference/ui-reference/`, at ratios 1, 2 and 3, last after Plan 04 Task SVG moved every game element from the app's canvas to the extractor's SVG and WebP files (sections 4.3 and 7.1, docs/data-sources.md Art files). Within of compared, and open:

| Group | @1 | @2 | @3 |
|---|---|---|---|
| app pins map | 130/130 | 130/130 | 130/130 |
| app bitmap and text pins map | 5/6, open 1 | 5/6, open 1 | 5/6, open 1 |
| app pins legend | 130/130 | 130/130 | 130/130 |
| app bitmap and text pins legend | 5/6, open 1 | 5/6, open 1 | 5/6, open 1 |
| app composites vs model render | 185/186, open 1 | 185/186, open 1 | 185/186, open 1 |
| app ui parts vs JPEXS | 18/18 | 18/18 | 18/18 |

1,419 of 1,428 comparisons are within; none is outside; 9 are open, all QuestReturn's: the same counts as the canvas's run before Task SVG. Its entries carry the open cause: "QuestReturn's drop shadow: JPEXS draws this filter differently under a text field than under a shape, and neither JPEXS's blur nor the canvas's is known to be Scaleform's; a capture of the running game would settle it." (The cause is the manifest's, written while the canvas drew the pins; the blur is now the SVG filter's.) Share / SSIM, and the thresholds an entry passes beyond when it does:

| Entry | @1 | @2 | @3 |
|---|---|---|---|
| pins/QuestReturn/map | 48.68 % / 0.7814 (share above 30.19 %, SSIM below 0.8088) | 30.58 % / 0.9402 (share above 29.13 %) | 21.04 % / 0.9575 (within) |
| pins/QuestReturn/legend | 45.45 % / 0.7722 (SSIM below 0.8144) | 26.77 % / 0.9299 (within) | 25.23 % / 0.9560 (share above 20.90 %) |
| pins/QuestReturn/selected | 4.01 % / 0.9384 (within) | 2.47 % / 0.9898 (within) | 1.64 % / 0.9931 (within) |

Exempt and not compared: `pins/badge/rest` and `pins/cluster-one-type/rest` (section 12) and `pins/label/rest` (section 11.4, whose table holds the label's measured properties). Not compared yet: Plan 05 Task 5B's quest frames `frames/frameHeader/rest`, `frames/frameHeaderDown/rest`, `frames/frameHeaderFocus/rest`, `frames/frameSelectJournal/rest`, `frames/frameSelectObjective/rest` and `frames/frameSelectTracker/rest`, which Plan 05 Task 5 Step 9 measures and adds; the run lists them as not compared and fails on them until then.

"app composites vs model render" compares the frames (`frames/*`, 7), the interface symbols (`symbols/*`, 43) and the selected pins (`pins/*/selected`, 136) with the model renders. "app ui parts vs JPEXS" compares the same `/design` boxes with JPEXS's render of the game's sprite wherever JPEXS exported it (`game-ui/jpexs-index.json`) and the box puts the sprite's origin on a whole device pixel of the render at every ratio, so the render is copied, never resampled; each is judged against that sprite's `calibration ui parts`. It also checks the model renders the first group uses. Share / SSIM at ratios 1, 2 and 3:

| Box | @1 | @2 | @3 |
|---|---|---|---|
| `symbols/pinGlow/rest` | 9.90 % / 0.9845 | 2.81 % / 0.9901 | 3.32 % / 0.9936 |
| `symbols/groupArrowOpen/rest` | 0.00 % / 0.9999 | 0.00 % / 0.9990 | 0.00 % / 0.9990 |
| `symbols/questBar*/rest` (4) | 0.00 % / 0.9996 or more | 0.00 % / 0.9987 or more | 0.00 % / 0.9988 or more |
| `symbols/checkOff/rest` | 14.13 % / 0.9982 | 12.96 % / 0.9984 | 8.70 % / 0.9986 |
| `symbols/checkOn/rest` | 9.91 % / 0.9980 | 6.73 % / 0.9977 | 4.55 % / 0.9979 |
| `symbols/changeArrow/rest` | 0.00 % / 0.9994 | 0.00 % / 0.9989 | 0.00 % / 0.9989 |
| `symbols/crest*/rest` (7) | 0.00 % / 1.0000 | 0.00 % / 0.9998 or more | 0.00 % / 0.9998 or more |
| `frames/frameMap/rest`, top left corner (616) | 0.00 % / 0.9993 | 0.00 % / 0.9999 | 0.00 % / 0.9998 |
| `frames/frameSelectMap/rest`, top left corner (611, frame 1) | 20.31 % / 0.9943 | 7.53 % / 0.9983 | 5.29 % / 0.9981 |

A frame is compared by its top left corner, which Flash never scales, because the app's frame box has its own size. Not compared with JPEXS, and compared with the model render only: `groupArrowClosed` and `crestToussaint` (the sprite's origin 1.65 px, and 1.70 × 1.75 px, from the view box's: a fraction of a device pixel at every ratio), `trackIndicator` and the four `questDetail*` (drawn at their placement's scale, larger than the sprite's bounds), and the symbols and frames JPEXS was not run on (the legend's and the layer switch's arrows, `legendDisabled`, `tooltipDelimiter`, `dialogHeader`, the tab's icon and band, `questRowGradient`, `objectiveCheck`, `objectiveOver`, the tracker's pins, and the frames other than 616 and 611).

How the check measures, where it differs from the prototype's harness:

- A box is cut out of its element screenshot at its position rounded to whole CSS px (`boxInCapture`), because Chromium paints an image there while Playwright clips to the whole CSS px round the box's rectangle.
- The references draw a line thinner than one device pixel one device pixel wide, as Flash and the app do; they are rendered by an exact copy of the model library (no rounding to 0.01 px), and the specs of the tab icon, the tracker's pins and the map selection are resolved from their game placements. A selected pin's calibration is the looser of its two parts' (the pin's map calibration and the glow's composite calibration): the larger share and the lower SSIM, which loosens its limit against either part's alone.
- The model is fitted to the extractor's element where the two differ: `build/ui.ts` `placed()` scales the model by the view boxes when they differ by more than 1 %, and positions it by the two bounds when neither the element's own coordinates nor its placement fits. In this run only the tab's icon took a scale, 0.5530 (`tabIconMap`, `tabIconMapSelected`: the model's 85 px icon against the 47 px placed one), and no element took a position from the bounds. The frame references are nine-sliced to the app's whole-px box with the app's slice (`css9`), so the frame comparison is close to self-consistent (under 1 px of stretch); their corners are checked against JPEXS above.

Drawing fixes this check made (each with tests): the pin boxes at JPEXS's placement in whole-px pictures (section 7.1); the extractor's nine-slice by the scaling grid (section 4.1); the interface symbols as images of whole px, their bitmaps sampled bilinearly without mipmaps, and the feature card's band box at its image's size (section 4.3); the frames nine-sliced to whole px, and `/design`'s frame boxes at whole px (section 4.1); the tracked objective's pin and the layer switch's arrows keeping their drawing's place in the whole-px images (sections 6.6 and 6.13); the legend icon's origin (section 6.5). Geometry fixed against the game's fields: the search field's text (section 6.4), the dialog's header, title and message (section 6.10), the key hint and the check box row (sections 4.4 and 6.11), the text buttons' and the region name's baseline (sections 6.7 and 12), and the pin label (sections 7.2 and 11.4).

Plan 04 Task SVG redrew every compared element from the extractor's files and ran the check before and after on the same references. Median share before → after, at ratios 1, 2 and 3: app pins map 7.77 / 4.78 / 3.63 % → 7.77 / 4.75 / 3.63 %; app pins legend 9.26 / 5.27 / 3.39 % → 9.25 / 5.25 / 3.36 %; app composites 0.82 / 0.49 / 0.33 % → 0.85 / 0.59 / 0.47 %; app ui parts 0.00 % → 0.00 %. 794 of the 1,428 comparisons have the same share. The largest increases are QuestAvailableBaW, whose glow is now an SVG filter (map @1 32.68 → 38.07 %, within), and `symbols/trackIndicator/rest` at ratio 3 (2.96 → 20.03 %, within). The least room left under a threshold: `pins/QuestObjective/legend` at ratio 2 and `symbols/tabSelectedBand/rest` at ratio 1, 0.0007 and 0.0009 above their SSIM limits (0.0051 before), and `pins/QuestObjective/map` at ratio 1, 0.88 points under its share limit (2.00 before). Drawing fixes of that task (each with tests): a bitmap drawn smaller than its pixels sampled on the device pixels by the extractor, its edge and its clip covered by area and the two multiplied (section 4.3; the clip alone took QuestObjective's map picture at ratio 1 to SSIM 0.9421, below its 0.9479, and the anti-aliased clip of an `OffscreenCanvas` put `symbols/trackerPinObjective/rest` outside, where the area model gives 0.00 % at every ratio); a stroke of at least one device pixel written into each ratio's file (section 4.1); `will-change: transform` on an SVG symbol (section 4.3); the map's `Icon` at the image's natural size (section 7.1). Both SSIM entries with under 0.001 of room are fragile: a Chromium update that takes either outside is that room running out, not a drawing regression, and their limits stay as they are.

Its fix round 1 wrote every element that is one bitmap as a lossless WebP at every ratio, where the enlarged ones had been SVGs embedding the bitmap (section 4.3). The counts stayed the same; 83 comparisons moved, all within, all at ratios 2 and 3: the crests, quest bars, change arrow and group arrows against JPEXS rose to SSIM 0.9987 or more, the bitmap pins Enemy and HorseRacingNPC from 0.9865–0.9910 to 0.9951–0.9971, and against the model renders the lowest is now `symbols/changeArrow/rest` at ratio 3, 0.9968 (0.9983 before). QuestReturn's ratio 2 and 3 numbers above moved with the merge of the atlas branch before that round, not with its drawing. The same round gave the `/design` label sample the map label's size and shadow (section 11.4); `pins/label/rest` stays exempt, and every comparison kept its numbers.

## 12. The atlas's own elements

These have no original in the game. Each is built from the game's tokens and the nearest original element, and none is counted as a match.

| Element | Derived from | What is taken |
|---|---|---|
| Search field | the text input (overlay 34, `shared.textInput`) | `frameInput`, the white fill at 0.098, 28 px `#cba084`, the placeholder at 0.4; the map selection frame on focus |
| Filter list on phones | the legend (worldmap 623) | the same rows in the panel fill, over the map's top; the layer switch stays under the map (section 9.4) |
| Layer switch | the pin category button (worldmap 620) | frame 616, the two arrows, 21 px `#ebe3d9` upper case, the map selection frame on focus |
| Region switch | the region box (worldmap 792) | the box as a button when the atlas offers another region; not prototyped |
| Shortcut dialog | the message dialog (overlay 400) | the dialog with key hints (214) and a check box row (406) |
| Fan-work notice | the tab label (common 90 `txtLabel`) | 16 px `#9a8a72` |
| Text buttons | the region box (worldmap 792) | frame 616 with the panel fill, 24 px `#a08968` upper case centred, the baseline 31.51 px below the top as in the region box (section 6.7); hover label `#ede0ce` (the open group header's colour); pressed: the map's white selection frame; disabled `#635f5e` |
| Cluster badge | the legend counter (worldmap 612) and the panel frame | a disc 30 px across of `#000000` at 0.749 with a 0.9 px `#45362d` ring, the count 20 px `#ffffff`; a single-category cluster shows its symbol with the count in a box of the same look |
| Focus outline | the accent (`#ff9900`, the track indicator) | 2 px solid outline, 2 px out (WCAG 2.2) |
| Card buttons | as text buttons | under the tooltip's description |
| Floor plan entrance mark | atlas, no game original | A 10 px accent disc with a 1 px pin-outline ring, centred on the entrance's position in the picture |

Clustering and hits are the atlas's, not the game's. Pins within 40 CSS px (`CLUSTER_DISTANCE`) form one cluster. A click on a cluster whose pins are not on one point fits their extent with 80 CSS px of padding on each side (`CLUSTER_FIT_PADDING`). A pointer hits a pin only within 4 CSS px of the sprite it has when it is not selected (`HIT_TOLERANCE`); the selected sprite's glow is not a target (section 7.2).

## 13. Not verified, and open choices

Open choices for the owner:

| Choice | Options | Notes |
|---|---|---|
| Game artwork in a public deployment | the extractor's output of the game's symbols and bitmaps, as now | The owner's question to CD PROJEKT RED (`docs/distribution.md`) |
| Game colours that fail WCAG 2.2 | keep (fidelity) or raise (failed title, hidden category, done objective, second line) | Section 5.3 |
| Font family | Sofia Sans Condensed (current) or Barlow Condensed | One token and one import either way |
| A one-type cluster's count box | at the symbol's top right (current) or at inline-end | It sits at inline-end only once a right-to-left locale ships; today it is always on the right |

Not verified, and what would settle it:

- The running 5.0 game. Every run-time rule here is read from the decompiled ActionScript, not executed. A capture of the current game at 1920 × 1080 would settle positions, sizes and the colours that the 2019 screenshots show 8–11 levels brighter (quest row gradient, second line).
- The legend band's start: the build 5.0 code keeps the band at the movie's x 0.25; a reading of the 2019 screenshot put it at x 28.91. With the code's value, the legend rows' comparison against that screenshot improved from a median share of 10.73 % to 4.63 %, so the reading is doubtful. A capture of the current game would settle it.
- The localized case of strings the code does not upper-case (the "tracked" tag: the model's design text says TRACKED, the 2019 capture says Tracked). A capture of the current game.
- The quest row's level field: the code writes `data.area`, which the game script fills; the capture shows it empty. The game's journal script would settle it.
- Which crest the game shows for a quest of the Velen and Novigrad world (`no_mans_land` or `velen`; the atlas takes `no_mans_land`), and whether the group header's label is upper-cased by the code. The game's journal script would settle both.
- QuestReturn's drop shadow (section 7.5). Its glyph matches JPEXS's render of the frame, but the shadow differs from it by 10–31 % of pixels (section 11.2). The app's check (section 11.6), share / SSIM at ratios 1, 2 and 3: map 48.68 % / 0.7814, 30.58 % / 0.9404, 21.04 % / 0.9575; legend 45.45 % / 0.7722, 26.77 % / 0.9299, 25.23 % / 0.9560; selected 4.01 % / 0.9384, 2.57 % / 0.9897, 1.86 % / 0.9929. The entry stays open. JPEXS draws the same filter differently under a text field than under the same glyph as a shape (it differs from itself by the same amount; without the filter, by 3 %), and its blur reaches further right and down than left and up (measured on a test square). Neither JPEXS's blur nor the SVG filter's is known to be Scaleform's. A capture of the running game would settle it.
- The pin glow's scale (drawn at the pin's map scale 1.984; `UNSELECTED_PIN_SCALE` 1.5 alone, without the sprite's 1.3227 placement, is the other reading) and the BaW glow's scale against the game.
- Scaleform's filters (blur passes, quality) are approximated: in the DOM with CSS shadows; in the extractor's pictures, every `Filter` layer of the model, QuestReturn's drop shadow and QuestAvailableBaW's glow alike, as an SVG `feGaussianBlur` of the box blurs' σ (Plan 04 Task SVG; the canvas's own box blur before). Scaleform's text anti-aliasing is not reproduced.
- Bitmap and gradient fills under nine-slice stretch are scaled uniformly instead of per slice.
- The easing curves of code tweens; the atlas has none of those transitions.
- Fractional device pixel ratios (1.25, 1.5). Elements were compared at 1, 2 and 3 only.
- `font-size-adjust: cap-height` in Firefox and WebKit; forced colours outside Chromium's emulation.
- Browsers without `text-box-trim`. The 21 px key glyph and 22 px hint label have measured cap heights of 14.85 and 15.55 px with Sofia Sans Condensed. In Chromium with trim disabled their cap tops were 1.84 and 1.55 px above their line tops. The atlas uses 15 and 16 px lines and a 10 px fallback top margin instead of 8 px, keeping the cap at 32 px tall (`tests/shortcuts/shortcuts.browser.test.tsx`). The dialog's title and message keep their trim without a fallback: untrimmed, their first line starts lower by the line's half-leading and the ascent above the cap. Firefox remains unverified.
- The map viewport's focus ring on the real map.
- Not prototyped: the search result list, the floor preview, objective markers and footprints on the map, the region switch, the pending and not-found states.
- shadcn components beyond Dialog are not used for the game's elements.
