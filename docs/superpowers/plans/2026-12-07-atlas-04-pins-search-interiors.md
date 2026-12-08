# Atlas Pins, Search and Interiors Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On `/$region` the pins are drawn filtered and clustered, a place is found by name, and a cave or building shows its floor plan in a hover preview and a dialog, from an interior index the extractor writes.

**Architecture:** The extractor gains a layer scan (`tools/extract/layers.ts`) that hands every placed entity of a region to visitors, an interior stage that turns interior trigger areas into an `InteriorIndex` with lossless WebP floor pictures, and a legend stage for pin type and category names. In the app, filtering, clustering, hit testing and hover timing live in plain OpenLayers functions (`src/map/features.ts`, `src/map/selection.ts`, `src/interiors/footprints.ts`); thin React components add them to the map. The URL owns the selection (`sel`) and the open floor (`floor`); `localStorage` owns the filters through schema-checked atoms. Panels are shadcn components on Tailwind CSS.

**Tech Stack:** As Plans 01 to 03, plus Tailwind CSS 4.3.5 with `@tailwindcss/vite` 4.3.5, the shadcn CLI 4.24.1 with the UI SDK base (`@ui-sdk/react` 0.1.0-beta.24), MiniSearch 7.2.0, `sharp` 0.35.6 for floor pictures, and `@tanstack/react-hotkeys` 0.35.0 (a beta that pins `@tanstack/hotkeys` 0.47.0) for keyboard shortcuts.

**Spec:** [Atlas roadmap](2026-12-07-atlas.md), Task 3, with its Data contract and Interfaces sections. The interior format and its measured counts are in [data sources](../../data-sources.md), section Interiors; pin types, filter groups and display names are in its section Pin resources. Versions and evidence are in [stack decisions](../../stack.md). The player-facing behaviour is in the [product specification](../../product.md), section Maps and places. This plan starts after Plan 03 is merged.

## Global Constraints

- Everything in the Global Constraints of Plans 01 and 02 still holds: Node 26, exact versions, `.ts` and `.tsx` extensions on relative imports, oxlint and oxfmt only, no jsdom, no screenshot assertions, the game root read-only, no byte of a game file in the repository, deterministic output.
- Exception to Plan 02's "only asynchronous function" rule, as in Plan 03: `buildInteriors` returns a promise, because sharp encodes asynchronously. Readers, the collector and `buildInteriorIndex` stay synchronous.
- `pnpm check` (type check, lint, format check, i18n check, tests) must exit 0 before every commit, whatever subset of commands a step lists. Lint warnings and Effect diagnostics fail it.
- The project's agent skills are in `.claude/skills/`; `AGENTS.md` says which apply and which of their rules this project overrides.
- Every visible string and accessible name in `src/` comes from the i18next catalog. `react/jsx-no-literals` rejects a literal text child; the local rule `atlas/no-literal-user-text` rejects literal text in `aria-label`, `aria-description`, `aria-placeholder`, `aria-roledescription`, `aria-valuetext`, `alt`, `title`, `placeholder` and `label`. Literals in `className`, `role`, `type`, `name`, `to` and `key` are allowed. The rules are off for `tests/` and `e2e/`. A test that looks for a catalog text takes it from `src/i18n/locales/en/ui.json`, so a reworded text does not break it; a test's own harness may use literals.
- An interpolation value is never called `count`: i18next takes that name as a request for a plural form. The catalog uses `number` and `total`.
- Every catalog key is used as a literal: `t("filters.category.general")`, never a key built from a variable. `i18n:check` reports a key it cannot find in a literal call as unused.
- No `useMemo`, `useCallback` or `React.memo`. A value derived during render is written as a plain expression; React Compiler caches it.
- Filtering, clustering, hit testing and hover timing are done by the OpenLayers functions, not in React. A component only creates the layer or attaches the handlers, and forwards prop changes.
- The URL is the only owner of `sel` and `floor`. A component reads them with `useRegionSearch()` and changes them with `setSearch`. No component imports `regionRoute`; the region comes from `useRegionParam()`.
- History: in this plan's components, opening a floor adds a history entry, so Back closes the dialog. Every other change of `sel` or `floor` replaces the current entry: selecting, clearing the selection, choosing another floor, closing the dialog. Plan 05 adds navigation steps (choosing a quest or an objective) that push.
- A click that selects a feature and opens its floor is one `setSearch` call. Two calls in one event both start from the old URL, and the second undoes the first.
- Map clicks are handled on OpenLayers' `singleclick`, never `click`. OpenLayers treats two clicks within 250 ms as a double click and zooms, wherever they land. A test waits 300 ms between two clicks on a map.
- In Browser Mode a text matcher takes the element's whole text. A locator by role does not match an element that is not displayed; assert its absence with `not.toBeInTheDocument()`.
- Browser tests build their manifests inline and stub `fetch`. Unit tests that need extractor output build the fixture game with `fixtureGame()` and call `runExtract` into `emptyDir()`; every temporary folder is made with `tempDir`, `emptyDir` or `fixtureGame`, never with `mkdtempSync`. No unit or browser test reads `public/`.
- A browser test that opens the region page clears `localStorage` first, and no test asserts that a storage key is absent: an atom made with `Atom.kvs` writes its default the first time it is read.
- Decode a statically typed value with `Schema.decodeSync` and an `unknown` or deliberately invalid one with `Schema.decodeUnknownSync`, whatever a code block here shows (ledger ruling; effect-tsgo exits 1 otherwise). A branded value is produced by decoding, never by a cast.
- Plan 02's `tests/extraction/helpers.ts` holds `readJson`, `fixtureGame`, `emptyDir`, `tempDir`, `filesOf`, `contentsOf`, `loadAtlas`, `caught`, `corruptInput`, `save`, `text`, `hex` and `toHex`; a test file imports them and never defines its own copy, whatever a code block here shows. `gameWith` of `tests/extraction/layers.ts` moves there as well if a second file needs it.
- The files under `src/components/ui/` are written by the shadcn CLI. They are formatted with oxfmt and otherwise not edited. The atlas's own components live in `src/ui/`, `src/map/`, `src/interiors/` and `src/shortcuts/` and import them with a relative path.
- A module in `src/` that a file in `tools/` imports (`src/map/categories.ts`, `src/interiors/model.ts`) imports nothing from the browser, React or OpenLayers.
- The entrance thresholds, the floor chosen where volumes overlap and the pin symbols are the atlas's own choices, not game data. Each is a named constant, and the interior index says in `evidence` how a relation was resolved.
- Keyboard shortcuts (Task 13) are entries of `src/shortcuts/registry.ts`, registered once by the region page's one `<MapShortcuts>`. No other component registers a hotkey or listens for `keydown` on the document or the window for a page command; Task 8's Escape for the preview is the one document listener, and Task 13 removes Task 10's `/` listener. A focused element keeps its own keys: the search field its arrows, Enter and Escape, a dialog its Escape, the map its Enter, arrows, `+` and `-`. None of those map keys is registered.
- Test files: `tests/extraction/*.test.ts`, `tests/map/*.test.ts`, `tests/interiors/*.test.ts`, `tests/search/*.test.ts` in the `unit` project; `*.browser.test.{ts,tsx}` in the `browser` project.

## Review Focus

1. One building template placed twice, and the trigger component whose GUID 260 Velen caves share, must give separate interiors with distinct floor IDs and one shared picture file. Pinned by the index tests in Task 3 and the fixture run in Task 4.
2. Stacked floors overlap in plan and are told apart by height alone. A position must resolve to the right floor, and the dialog must open the floor named in the URL, not the first one. Pinned by `locateFloor` in Task 3 and the dialog tests in Task 11.
3. Nothing in the game links an entrance pin to an interior. The link is by position: inside the volume, or else the nearest volume within 15 m, and a pin farther away gets no link. Pinned by the entrance test in Task 3; the real counts are checked in Task 4, Step 7.
4. Filters are applied before clustering: a cluster's number is the count of visible members, a hidden category never appears inside a cluster, and a stored filter value that fails its schema falls back to the default. Pinned in Tasks 6 and 7.
5. The floor preview must not open after the pointer has left or the map has moved within the hover delay; Escape must close the dialog, return focus and leave the view where it was; with reduced motion nothing is animated, and a selection must not pull the map back to the view in the URL. Pinned in Tasks 8, 10 and 11.
6. A shortcut must never fire while the player types: in the search field a single key is text, and only `Mod+K` and `Escape` act there. Escape closes one thing at a time (an open dialog or result list first, then the preview, the card, the filter panel, the selection). Turning single-key shortcuts off stops `/`, `L`, `F`, `[`, `]` and `?`, keeps `Mod+K` and `Escape`, and survives a reload; each shortcut is registered once. Pinned in Task 13.

## Departures from the roadmap

| Roadmap, Task 3 | This plan | Why |
|---|---|---|
| The owner captures the game's menus and approves `docs/ui.md` before any component is built | The implementing agent writes a provisional `docs/ui.md` with the default shadcn tokens and the atlas's own simple pin symbols. The captures and the approval are Owner steps that nothing waits for | The owner asked for implementation to follow the plans directly |
| Run `shadcn init` in a terminal and answer its prompts | One command with every answer given as a flag | The prompt that stopped the earlier attempt was the preset question. `-p nova` answers it; the command below ran to the end without input in a scratch project |
| `src/ui/theme.css` holds the tokens | Not created. The shadcn tokens stay in `src/index.css` as generated; the pin colours are in `src/map/symbols.ts`, because a canvas cannot read a CSS variable | There are no game-derived tokens until the owner's captures exist |
| `InteriorIndex` has one record per placed instance with `sourceTag`, `template`, `position`, `yaw`, `scale`, one `footprint`, and floors with `originX`, `originY` | One record per placed entity. Each floor is one trigger area with its own `footprint`, Z range, picture, `centre` and `yaw` | In the game a floor is a trigger area with its own outline; an entity with several floors has several outlines. The picture is centred on a point and turned by a yaw, which is what the game's own code passes around. An interior has no tag |
| "The instance with a missing texture has no floors and is counted as unmapped" | It keeps its floor, with footprint and Z range, without an `image`; the floor is counted as unmapped | The footprint is still true and useful as a hover target; the dialog shows the missing-floor state |
| `floor` is ignored without `sel` | `floor` opens the dialog on its own | Only 28 of the 1,036 Velen and Novigrad floors have an entrance pin. A footprint has no feature to select |
| `tools/extract/interiors.ts` exports `readInteriors(region, sources)`; the stage is wired in `cli.ts` | It exports `createInteriorCollector`, `buildInteriorIndex` and `buildInteriors`; the stage is wired in `tools/extract/run.ts` | The layer scan is shared with Plan 05 through visitors, and `run.ts` is the pipeline since Plan 02 |
| `src/map/selection.ts` holds `select(id)` and `selectedAtom` | It holds `attachMapInteractions`. There is no selection atom | The URL owns the selection |
| A click on a cluster | A `singleclick`, which OpenLayers delivers 250 ms after the click | The double-click rule above |
| Categories are the game's groups and `other` | A fifth category, `hidden`, holds `Rift` and `Teleport` and is off by default | The game never sends those two types to its map |
| Locale: first value from `navigator.languages` | `localeAtom` defaults to `en` | Only English strings are shipped until roadmap Task 6, which adds the negotiation |
| Search test: seven query kinds | Eight, and 13 tests in the file | An apostrophe left out is the commonest real typo for these names |
| Search over feature names | Over the pins that have a name of their own, which in the game are the signposts and harbours. A pin that shows only the name of its type is not an entry | Hundreds of pins would otherwise be the same result, "Entrance" |
| A cluster of one category shows that category's icon | It has that category's colour | The provisional `docs/ui.md` has no icons |
| A tap selects the feature and shows a card with an Open button | The same, and a tap on a footprint that has no pin shows the preview pinned, with an Open button | Most floors have no entrance pin, so there is no feature to select |
| Fixture: "one building template placed twice, one interior with two overlapping floors, one cave with two entrances and one instance whose floor texture is missing" | The same four, plus four `Entrance` pins added to Plan 02's pin fixture | The entrances are pins, and pins come from the pin file |
| The slice run passes on the owner's sign-off | The agent captures twelve images with a script and checks them against a list in Task 12. The sign-off is an Owner step that nothing waits for | As the first row |
| `/` focuses the search field | Task 13: eight shortcuts from one registry through TanStack Hotkeys (`/`, `Mod+K`, `Escape`, `L`, `F`, `[`, `]`, `?`), a list of them, and a switch for the single-key ones | The owner chose TanStack Hotkeys on 2026-12-08; the cross-plan ledger puts the task at the end of this plan |
| Ledger: `SearchBox({ entries, onChoose })` | `SearchBox({ entries, onChoose, ref, keyShortcuts })`, the two new props optional (Task 13) | The `/` and `Mod+K` shortcuts focus the field through the ref, and the field names its keys in `aria-keyshortcuts` |
| Plan 03: `LayerSwitch({ manifest, value, onChange })` | Gains the optional `keyShortcuts` (Task 13) | The layer switch names its key `L` in `aria-keyshortcuts` |
| Ledger: `MapFilters({ legend, counts })` | `MapFilters({ legend, strings, counts })`, `legend` and `strings` possibly `undefined` | A category's game name needs the strings file; the panel works while either file loads |

Files this plan adds beyond the roadmap's table: `tools/extract/transform.ts`, `tools/extract/layers.ts`, `tools/extract/legend.ts`, `tools/fixtures/write-layer.ts`, `tools/fixtures/interiors.ts`, `tools/review/capture-pins-interiors.ts`, `src/interiors/model.ts`, `src/interiors/footprints.ts`, `src/interiors/FootprintLayer.tsx`, `src/map/symbols.ts`, `src/map/filters.ts`, `src/map/motion.ts`, `src/map/FeatureLayer.tsx`, `src/map/MapInteractions.tsx`, `src/ui/FeatureCard.tsx`, `src/shortcuts/registry.ts`, `src/shortcuts/MapShortcuts.tsx`, `src/shortcuts/useShortcutAria.ts`, `src/shortcuts/ShortcutHelp.tsx`, `src/shortcuts/ShortcutsProvider.tsx`, `e2e/catalog.ts`, `e2e/interiors.spec.ts`.

Test files beyond the roadmap's list: `tests/ui/shadcn.browser.test.tsx`, `tests/extraction/transform.test.ts`, `tests/extraction/layers.test.ts`, `tests/extraction/interior-index.test.ts`, `tests/extraction/legend.test.ts`, `tests/interiors/model.test.ts`, `tests/interiors/footprints.browser.test.ts`, `tests/map/filters.test.ts`, `tests/map/features.browser.test.ts`, `tests/map/selection.browser.test.ts`, `tests/routes/region-pins.browser.test.tsx`, `tests/routes/region-interiors.browser.test.tsx`, `tests/shortcuts/shortcuts.browser.test.tsx`.

Changes to earlier plans' code that their tests pin: `SEARCH_FIELDS` in `src/state/url.ts` gains `sel` and `floor` (Task 9); the camera effect of `src/map/AtlasMap.tsx` depends on the camera's three numbers instead of the object (Task 10); `atlas.json` gains `legend` (Task 5); the extractor's output gains the interior stage's files and coverage rows and four fixture pins (Task 4); Plan 03's `LayerSwitch` gains an optional `keyShortcuts` prop and `src/App.tsx` wraps the router in `ShortcutsProvider` (Task 13). Each task that changes one lists the earlier tests to edit in a table, test by test.

Known limits, stated so nobody takes them for bugs:

- A building whose floors are separate entity-kind entities (`orianas_house_01`, `_02`) is one interior per floor. Nothing in the data groups them.
- Every picture is placed at its world's one scale, as the game does. 389 component-kind pictures in the game were drawn for another world's scale and do not fit their footprint. The atlas records this in the coverage report and does not correct it.
- Where two volumes overlap in plan and in height, which one the game picks is not known. The atlas picks the one with the smaller height range.

---

### Task 1: The provisional UI specification, Tailwind CSS and shadcn

Prototype: the commands and the test below ran in a scratch project on 2026-12-08 with the versions of this repository (Vite 8.4.1, React 19.3.1, TypeScript 7.0.2, React Compiler on). The generated components type-checked under the project's strict options.

**Files:**
- Create: `docs/ui.md`
- Create, by the shadcn CLI: `components.json`, `src/lib/utils.ts`, `src/components/ui/button.tsx`, `src/components/ui/dialog.tsx`, `src/components/ui/input.tsx`, `src/components/ui/checkbox.tsx`
- Create: `src/index.css` (the CLI rewrites it)
- Modify: `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `i18next.config.ts`, `src/main.tsx`, `docs/stack.md`
- Test: `tests/ui/shadcn.browser.test.tsx`

**Interfaces:**
- Produces: `Button`, `Dialog`, `DialogContent`, `DialogTitle`, `DialogDescription`, `Input`, `Checkbox` from `src/components/ui/`. `DialogContent` takes `showCloseButton`; the atlas always passes `false`, because the built-in close button's label is the literal word `Close`.
- Produces: the `@/*` alias for `src/*` in TypeScript, Vite and the Vitest `browser` project. Only the generated components use it.
- Produces: `docs/ui.md`, which the later tasks build from.

- [ ] **Step 1: Write the provisional `docs/ui.md`**

Start the file with this paragraph: "Provisional. Written without the owner's captures from the game. The layout, key bindings and component inventory are settled; the colours, the font and the pin symbols are the shadcn defaults and plain coloured circles, to be replaced when the captures under `reference/` exist and the owner has approved this document." Then these sections, with this content.

Component inventory:

| Part | Built from | File |
|---|---|---|
| Search field with result list | shadcn `Input` as a combobox, a plain `ul` list box | `src/ui/SearchBox.tsx` |
| Filter panel | shadcn `Checkbox` in two `fieldset` groups | `src/ui/MapFilters.tsx` |
| Feature card | shadcn `Button` | `src/ui/FeatureCard.tsx` |
| Floor preview | a `figure`, shadcn `Button` when pinned by a tap | `src/interiors/FloorPreview.tsx` |
| Interior dialog | shadcn `Dialog`, `Button` | `src/interiors/InteriorDialog.tsx` |
| Pins, clusters, footprints | OpenLayers canvas styles | `src/map/features.ts`, `src/interiors/footprints.ts` |

Layout:

- From 768 px wide: a side panel 320 px wide on the inline-start side holds the search field and, under it, the filter panel. The map fills the rest. The feature card sits over the map's lower inline-start corner.
- Below 768 px: the search field and a Filters button form a bar above the map. The filter panel opens under the bar when the button is pressed and is closed at first, so the map stays visible. The feature card spans the bottom of the map.
- The floor preview is drawn over the map next to the pointer. The interior dialog is centred and at most 720 px wide.
- No zoom buttons. The map zooms with the wheel, a pinch, and `+` and `-`.

Key bindings:

| Key | Where | Effect |
|---|---|---|
| Tab | Anywhere | Reaches the search field, the Filters button, every checkbox, the map, the card's buttons, and inside the dialog its floor buttons and Close |
| Arrow keys | Map focused | Pan |
| `+`, `-` | Map focused | Zoom in, zoom out |
| `/` | Anywhere but a text field | Focus the search field |
| Up, Down | Search field | Move through the results |
| Enter | Search field | Choose the active result |
| Escape | Search field | Clear the field and close the list |
| Enter | Map focused, a feature with an interior selected | Open its floor plan |
| Escape | Preview shown | Close the preview |
| Escape | Dialog open | Close it and return focus to where it was |

Tokens: the `nova` preset's tokens as `shadcn init` writes them to `src/index.css` (neutral base colour, radius 0.625 rem). Font: Geist Variable from `@fontsource-variable/geist`, SIL Open Font License 1.1. Pointer cursors on every button.

Pin symbols, from `src/map/symbols.ts`: a filled circle of radius 7 px with a 2 px white edge, coloured by category; a cluster is a circle of radius 10 px with its member count in white, in the category's colour when all members share it and in the neutral colour otherwise; the selected pin has a 3 px yellow ring. A footprint is a 1 px outline. These are the atlas's own drawings and use no game asset.

Motion: a pan or zoom the atlas starts lasts 250 ms. With `prefers-reduced-motion: reduce` it is instant.

- [ ] **Step 2: Install Tailwind CSS and add the alias**

Run: `pnpm add -D tailwindcss@4.3.5 @tailwindcss/vite@4.3.5`
Expected: exits 0. If pnpm refuses a version as younger than a day, add exactly that `<name>@<version>` to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`, stage that file with the commit, and say so in the report. If pnpm prints `Packages awaiting approval: <package> skills`, the install has still succeeded; name the package in the report and leave the decision to the controller.

Create `src/index.css` with the single line `@import "tailwindcss";`.

In `tsconfig.json` add to `compilerOptions`: `"paths": { "@/*": ["./src/*"] }`. There is no `baseUrl`.

In `vite.config.ts` add the plugin and the alias to what Plan 03 left there:

```ts
import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [react({ compiler: true }), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
})
```

In `vitest.config.ts` give the `browser` project the same `tailwindcss()` plugin and the same `resolve.alias`; a project does not inherit the root config.

In `src/main.tsx` add `import "./index.css"` as the first import.

- [ ] **Step 3: Run `shadcn init` and add the components**

Run: `pnpm dlx shadcn@4.24.1 init -t vite -b ui-sdk -p nova --pointer --no-rtl --no-monorepo -y`
Expected: exits 0 without asking anything. It writes `components.json` with `"style": "ui-sdk-nova"`, `"rsc": false`, `"tsx": true`, `"baseColor": "neutral"`, `"cssVariables": true`, `"iconLibrary": "lucide"`, `"rtl": false` and the aliases `@/components`, `@/lib/utils`, `@/components/ui`, `@/lib`, `@/hooks`. It creates `src/components/ui/button.tsx` and `src/lib/utils.ts`, and rewrites `src/index.css` to about 135 lines that begin `@layer ui-sdk;` and import `tailwindcss`, `tw-animate-css`, `shadcn/tailwind.css` and `@fontsource-variable/geist`. If it stops at a question, the flags are wrong for the CLI version in use: check `pnpm dlx shadcn@4.24.1 init --help` and do not answer by hand.

Run: `pnpm dlx shadcn@4.24.1 add dialog input checkbox -y`
Expected: exits 0 and creates `dialog.tsx`, `input.tsx` and `checkbox.tsx` in `src/components/ui/`.

Run `pnpm run lint` and `pnpm run typecheck` right after the CLI writes its files. If `src/lib/utils.ts` is reported, fix the file by hand (it is atlas code from then on); do not add it to an ignore list.

- [ ] **Step 4: Pin what the CLI installed**

The CLI adds these to `dependencies`. `package.json` must hold exactly these versions, with no `^`:

| Package | Version | What it is |
|---|---|---|
| `@ui-sdk/core`, `@ui-sdk/react` | 0.1.0-beta.24 | The UI SDK primitives the generated components wrap. A beta, from `vercel-labs/ui`, Apache-2.0 |
| `class-variance-authority` | 0.7.1 | Variant classes in `button.tsx` |
| `cn` | 0.5.2 | Class merging; `src/lib/utils.ts` re-exports it |
| `lucide-react` | 1.89.0 | Icons |
| `shadcn` | 4.24.1 | Provides `shadcn/tailwind.css` |
| `tw-animate-css` | 1.4.0 | Open and close animations |
| `@fontsource-variable/geist` | 5.3.1 | The font |

Run: `pnpm add @ui-sdk/core@0.1.0-beta.24 @ui-sdk/react@0.1.0-beta.24 class-variance-authority@0.7.1 cn@0.5.2 lucide-react@1.89.0 shadcn@4.24.1 tw-animate-css@1.4.0 @fontsource-variable/geist@5.3.1`
Expected: exits 0; `git diff package.json` shows the eight packages without a range. If pnpm refuses a version as younger than a day, add exactly that `<name>@<version>` to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`, stage that file with the commit, and say so in the report. If pnpm prints `Packages awaiting approval: <package> skills`, the install has still succeeded; name the package in the report and leave the decision to the controller.

- [ ] **Step 5: Keep the translation lint out of the generated files**

`dialog.tsx` contains the literal word `Close`, which `i18next-cli lint` reports. In `i18next.config.ts` add to `extract`: `ignore: ["src/components/ui/**"]`. The lint step honours the extract ignore list; this was run against the generated `dialog.tsx` with `i18next-cli` 1.97.0.

Run: `pnpm run format`
Expected: the generated files are reformatted; nothing else changes.

- [ ] **Step 6: Write the test `tests/ui/shadcn.browser.test.tsx`**

This test is a check of generated code, not a driver for new code: it passes on its first run. It is the roadmap's "first shadcn component tested with a real click".

```tsx
import { useState } from "react"
import { expect, test } from "vitest"
import { page, userEvent } from "vitest/browser"
import { render } from "vitest-browser-react"
import "../../src/index.css"
import { Button } from "../../src/components/ui/button.tsx"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../src/components/ui/dialog.tsx"

const OPEN = "open"
const SHUT = "shut"
const TITLE = "Floor"
const DESCRIPTION = "A dialog under test"

function Demo() {
  const [open, setOpen] = useState(false)
  const [count, setCount] = useState(0)
  const counter = `count ${count}`
  return (
    <div>
      <Button onClick={() => setCount(count + 1)}>{counter}</Button>
      <Button onClick={() => setOpen(true)}>{OPEN}</Button>
      <Dialog open={open} onOpenChange={(next) => setOpen(next)}>
        <DialogContent showCloseButton={false}>
          <DialogTitle>{TITLE}</DialogTitle>
          <DialogDescription>{DESCRIPTION}</DialogDescription>
          <Button onClick={() => setOpen(false)}>{SHUT}</Button>
        </DialogContent>
      </Dialog>
    </div>
  )
}

test("a shadcn button reacts to a real click, compiled", async () => {
  await render(<Demo />)
  await page.getByRole("button", { name: "count 0" }).click()
  await expect.element(page.getByRole("button", { name: "count 1" })).toBeVisible()
  expect(Demo.toString()).toContain("$[")
  expect(Button.toString()).toContain("$[")
  expect(DialogContent.toString()).toContain("$[")
})

test("a shadcn dialog opens, closes on Escape and returns focus to its opener", async () => {
  await render(<Demo />)
  const opener = page.getByRole("button", { name: OPEN })
  await opener.click()
  await expect.element(page.getByRole("dialog", { name: TITLE })).toBeVisible()
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  expect(document.activeElement).toBe(opener.element())
})

test("the stylesheet is applied: buttons have the pointer cursor", async () => {
  await render(<Demo />)
  expect(getComputedStyle(page.getByRole("button", { name: OPEN }).element()).cursor).toBe("pointer")
})
```

- [ ] **Step 7: Run the checks**

Run: `pnpm test --project browser tests/ui/shadcn.browser.test.tsx`
Expected: 3 tests pass. If the first run fails with `Failed to fetch dynamically imported module` or `Cannot read properties of null (reading 'useContext')`, run it once more: Vite was optimising the newly imported packages.

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run i18n:check && pnpm run build`
Expected: all pass. The build output now contains a CSS file.

- [ ] **Step 8: Record the result in `docs/stack.md`**

In the section "Tailwind CSS and shadcn", replace the "Not verified" line with: the `init` command above and that it needs `-p <preset>` to run without prompts; the package table from Step 4; that the UI SDK base is `@ui-sdk/react`, a beta; that the generated `Button` and `Dialog` work compiled by React Compiler in Browser Mode, with a real click, Escape and focus return; and that `i18next-cli lint` needs the ignore entry. In the React Compiler section, remove "shadcn components" from its "Not verified" line.

- [ ] **Step 9: Owner step: capture the game's menus and approve `docs/ui.md`**

The owner captures the map menu, the quest journal and an interior minimap at 1920 × 1080 into `reference/`, and replaces the provisional tokens, font and pin symbols in `docs/ui.md` with ones taken from the captures. No later step depends on this.

- [ ] **Step 10: Commit**

```bash
git add docs/ui.md docs/stack.md components.json package.json pnpm-lock.yaml tsconfig.json vite.config.ts vitest.config.ts i18next.config.ts src/index.css src/main.tsx src/lib src/components tests/ui/shadcn.browser.test.tsx
git commit -m "feat: add Tailwind CSS and shadcn with a provisional UI specification"
```

---

### Task 2: Transforms and the layer scan

Layout: [data sources](../../data-sources.md), section Interiors, parts "What marks an interior" and "The join" (b) for the rotation order; section Pin resources, "Container layout", for the resource container.

**Files:**
- Create: `tools/extract/transform.ts`, `tools/extract/layers.ts`, `tools/fixtures/write-layer.ts`
- Modify: `tools/extract/stored-fields.ts` (adds `importPathOrNone`), `tests/extraction/real-game.test.ts`
- Test: `tests/extraction/transform.test.ts`, `tests/extraction/layers.test.ts`, `tests/extraction/stored-fields.test.ts`

**Interfaces:**
- Consumes: `parseResource`, `Cr2wChunk` from `tools/extract/cr2w.ts`; `vectorOf`, `chunkFields`, `StoredFields` from `tools/extract/stored-fields.ts`; `gamePaths` from `tools/extract/game.ts`; `tempDir` from `tests/extraction/helpers.ts`; `writeResource`, `prop`, `vector`, `FixtureTransform`, `FixtureProperty` from `tools/fixtures/write-resource.ts` (both Plan 02 Task 5); `Game`, `GameResource`, `openGame` from `tools/extract/game.ts`; `writeBundle` from `tools/fixtures/write-bundle.ts`; `CorruptInput` from `tools/extract/errors.ts`.
- Produces, in `StoredFields` of `tools/extract/stored-fields.ts`, one accessor:

  ```ts
  /** The depot path of a reference to an import; a reference that is null or names a chunk of the same file counts as not stored. */
  readonly importPathOrNone: (field: string) => string | undefined
  ```

  - It is `importPath` except that a handle to a chunk, `{ chunk }`, gives `undefined` instead of throwing. Any other value that is not a reference to an import still throws `CorruptInput` with the reason `<where>: <field> is not a reference to an import`.

- Produces, from `tools/extract/layers.ts`, exactly as the other plans expect it:

  ```ts
  export interface Transform {
    readonly position: { readonly x: number; readonly y: number; readonly z: number }
    readonly rotation: { readonly roll: number; readonly pitch: number; readonly yaw: number }   // degrees; 0 when not stored
    readonly scale: { readonly x: number; readonly y: number; readonly z: number }               // 1 when not stored
  }
  export interface LayerEntity {
    readonly layer: string                     // depot path of the .w2l
    readonly bundle: string
    readonly chunk: number
    readonly className: string
    readonly guid: string                      // "" when not stored
    readonly tags: ReadonlyArray<string>
    readonly transform: Transform
    readonly template: string | undefined      // depot path of the .w2ent the entity is created from
    readonly properties: Readonly<Record<string, unknown>>
    readonly components: ReadonlyArray<Cr2wChunk>   // chunks whose parent is this entity
  }
  export type LayerVisitor = (entities: ReadonlyArray<LayerEntity>, layer: GameResource) => void
  export function worldLayers(game: Game, worldDirs: ReadonlyArray<string>): ReadonlyArray<GameResource>
  export function readLayer(game: Game, layer: GameResource): ReadonlyArray<LayerEntity>
  export function scanLayers(game: Game, worldDirs: ReadonlyArray<string>, visitors: ReadonlyArray<LayerVisitor>): number
  ```

  - `worldLayers` returns the resources of `game.list(".w2l")` whose depot path, with a `/` put in front, contains `/levels/<dir>/` for one of `worldDirs`. The order is `game.list`'s, by path.
  - An entity is a chunk whose parent chunk has the class `CLayer`. `readLayer` returns them in chunk order. It reads the entity's fields through `const fields = chunkFields(resource, chunk)`: `guid` is `fields.string("guid") ?? ""`, `tags` is `fields.strings("tags") ?? []`, and `template` is `fields.importPathOrNone("template")`, the `import` path when the property is a reference to an import and `undefined` when it is not stored, null or a handle to a chunk. A field stored with another type throws `CorruptInput`, as every `StoredFields` accessor does. `properties` is the chunk's property record unchanged.
  - A layer without a `CLayer` chunk has no entities. A layer that does not parse throws what `parseResource` throws, with the depot path as `file`.
  - `scanLayers` reads every layer of `worldLayers` once, calls every visitor with its entities and the layer, in path order, and returns the number of layers read.

- Produces, from `tools/extract/transform.ts`:

  ```ts
  export interface Vec3 { readonly x: number; readonly y: number; readonly z: number }
  export type Matrix3 = readonly [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]]
  export function transformOf(value: unknown, file: string): Transform
  export function rotationMatrix(rotation: Transform["rotation"]): Matrix3
  export function multiply(a: Matrix3, b: Matrix3): Matrix3
  export function applyTransform(transform: Transform, point: Vec3): Vec3
  export function headingOf(matrix: Matrix3): number
  ```

  - `transformOf` turns a decoded `EngineTransform` (stored parts only) into a `Transform` with the defaults filled in. `undefined` gives the identity. Anything that is not an object, or a part whose components are not numbers, throws `CorruptInput` with `file`, offset 0 and the reason `not an EngineTransform`.
  - `rotationMatrix` is `Rz(yaw) · Rx(pitch) · Ry(roll)` for column vectors, angles in degrees, each a right-handed rotation about its axis.
  - `applyTransform` is `position + R · (scale × point)`, the scale applied per component.
  - `headingOf` is the direction of the rotated local +X axis seen from above: `atan2(m[1][0], m[0][0])` in degrees, from 0 up to but not including 360.

- Produces, from `tools/fixtures/write-layer.ts`:

  ```ts
  export type Triple = readonly [number, number, number]      // x, y, z
  export interface FixtureArea {
    readonly name: string
    readonly guid: string
    readonly transform?: FixtureTransform       // the type of tools/fixtures/write-resource.ts
    readonly localPoints: ReadonlyArray<Triple>
    readonly worldPoints: ReadonlyArray<Triple>
    readonly boundingBox: { readonly min: Triple; readonly max: Triple }
    readonly texture?: string
    readonly height?: number
  }
  export interface FixtureEntity {
    readonly className: string
    readonly guid?: string
    readonly tags?: ReadonlyArray<string>
    readonly transform?: FixtureTransform
    readonly template?: string      // depot path of a .w2ent
    readonly texture?: string
    readonly areas?: ReadonlyArray<FixtureArea>
  }
  export function writeLayer(entities: ReadonlyArray<FixtureEntity>): Uint8Array
  export function writeTemplate(areas: ReadonlyArray<FixtureArea>): Uint8Array
  ```

  - `writeLayer` writes chunk 0 as a `CLayer`, then each entity as a child of chunk 0, each followed at once by its areas as chunks of class `CR4InteriorAreaComponent` whose parent is the entity. Chunk numbers therefore follow from the list.
  - `writeTemplate` writes chunk 0 as a `CEntityTemplate`, chunk 1 as a `CEntity` whose parent is chunk 0, then the areas with parent 1.
  - Only what is given is stored: an entity without `guid` has no `guid` property, a transform without `scale` stores no scale.
  - Both are one call of `writeResource`. Property types, as the game stores them, with the writer's value for each: `transform` is `prop("transform", "EngineTransform", { transform })`; `guid` is `CGUID`, the printed form; `tags` is `TagList`; `template` is `prop("template", "handle:CEntityTemplate", { import: n })`, with one entry per distinct path in the resource's `imports`, in order of first use, of class `CEntityTemplate` and flags 0; `texture` and `name` are `String`; `height` is `Float`; `localPoints` and `worldPoints` are `array:2,0,Vector` of `vector(x, y, z)`; `boundingBox` is `prop("boundingBox", "Box", { struct: [prop("Min", "Vector", vector(…)), prop("Max", "Vector", vector(…))] })`.
  - Every number a fixture stores in a `Float` must be exactly representable in 32 bits (a multiple of a small power of two), because the tests compare with `toEqual`. 22.75 is; 22.9 is not.

Three facts measured on build `5.0.0.1145604` with the research reader, used by the real-game test: 15,871 layers belong to `novigrad` (13,754 in the base game, 1,946 under `dlc/ep1/`, 95 under `dlc/dlc7/`, 36 under `dlc/dlc15/`, 34 under `dlc/bob/`, 6 under `dlc/dlc10/`); they hold 126,874 entities; 44,803 of those have a template.

- [ ] **Step 1: Write the failing test `tests/extraction/transform.test.ts`**

```ts
import { expect, test } from "vitest"
import type { Transform } from "../../tools/extract/layers.ts"
import { type Vec3, applyTransform, headingOf, multiply, rotationMatrix, transformOf } from "../../tools/extract/transform.ts"
import { caught } from "./helpers.ts"

const IDENTITY: Transform = { position: { x: 0, y: 0, z: 0 }, rotation: { roll: 0, pitch: 0, yaw: 0 }, scale: { x: 1, y: 1, z: 1 } }
const rotate = (rotation: Transform["rotation"], point: Vec3): Vec3 => applyTransform({ ...IDENTITY, rotation }, point)
const close = (actual: Vec3, expected: readonly [number, number, number], digits = 6): void => {
  expect(actual.x).toBeCloseTo(expected[0], digits)
  expect(actual.y).toBeCloseTo(expected[1], digits)
  expect(actual.z).toBeCloseTo(expected[2], digits)
}

test("yaw turns +X towards +Y", () => {
  close(rotate({ roll: 0, pitch: 0, yaw: 90 }, { x: 1, y: 0, z: 0 }), [0, 1, 0])
})

test("the rotation is Rz(yaw) · Rx(pitch) · Ry(roll)", () => {
  close(rotate({ roll: 90, pitch: 0, yaw: 90 }, { x: 0, y: 0, z: 1 }), [0, 1, 0])
  close(rotate({ roll: 90, pitch: 0, yaw: 90 }, { x: 1, y: 0, z: 0 }), [0, 0, -1])
  close(rotate({ roll: 0, pitch: 90, yaw: 90 }, { x: 0, y: 1, z: 0 }), [0, 0, 1])
  close(rotate({ roll: 0, pitch: 90, yaw: 90 }, { x: 0, y: 0, z: 1 }), [1, 0, 0])
})

test("scale is applied first, then rotation, then position", () => {
  const transform: Transform = { position: { x: 10, y: 20, z: 30 }, rotation: { roll: 0, pitch: 0, yaw: 90 }, scale: { x: 2, y: 3, z: 4 } }
  close(applyTransform(transform, { x: 1, y: 1, z: 1 }), [7, 22, 34])
})

// The Crow's Perch werewolf lair, from docs/data-sources.md: a tilted entity and its trigger component reproduce the outline the layer stores.
test("an entity and a component transform compose to the stored outline of a tilted cave", () => {
  const entity: Transform = {
    position: { x: -375.8627014160156, y: 542.002197265625, z: -12.6157 },
    rotation: { roll: 0, pitch: 10.259659767150879, yaw: 327.9185485839844 },
    scale: { x: 25.492568969726562, y: 38.727046966552734, z: 7.5274152755737305 },
  }
  const component: Transform = { ...IDENTITY, scale: { x: 2, y: 2, z: 2 } }
  const world = (x: number, y: number): Vec3 => applyTransform(entity, applyTransform(component, { x, y, z: 0 }))
  close(world(-0.5, -0.5), [-417.7024, 523.2534, -19.5133], 2)
  close(world(0.5, -0.5), [-374.503, 496.174, -19.5133], 2)
  close(world(0.5, 0.5), [-334.023, 560.751, -5.718], 2)
  close(world(-0.5, 0.5), [-377.2224, 587.8304, -5.718], 2)
})

test("headingOf is the direction of local +X, from 0 up to 360", () => {
  const yaw = (degrees: number) => rotationMatrix({ roll: 0, pitch: 0, yaw: degrees })
  expect(headingOf(yaw(0))).toBe(0)
  expect(headingOf(multiply(yaw(60), yaw(30)))).toBeCloseTo(90, 9)
  expect(headingOf(multiply(yaw(300), yaw(100)))).toBeCloseTo(40, 9)
  expect(headingOf(rotationMatrix({ roll: 0, pitch: 10.259659767150879, yaw: 327.9185485839844 }))).toBeCloseTo(327.9185485839844, 9)
})

test("transformOf fills in what a file does not store", () => {
  expect(transformOf(undefined, "a.w2l")).toEqual(IDENTITY)
  expect(transformOf({}, "a.w2l")).toEqual(IDENTITY)
  expect(transformOf({ position: { x: 1, y: 2, z: 3 }, rotation: { roll: 0, pitch: 0, yaw: 45 } }, "a.w2l")).toEqual({
    position: { x: 1, y: 2, z: 3 },
    rotation: { roll: 0, pitch: 0, yaw: 45 },
    scale: { x: 1, y: 1, z: 1 },
  })
})

test("transformOf refuses a value of another shape and names the file", () => {
  for (const value of ["transform", 7, { position: { x: "1", y: 2, z: 3 } }])
    expect(caught(() => transformOf(value, "levels/fixture_land/a.w2l"))).toMatchObject({ _tag: "CorruptInput", file: "levels/fixture_land/a.w2l" })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test tests/extraction/transform.test.ts`
Expected: FAIL, cannot find `../../tools/extract/transform.ts`.

- [ ] **Step 3: Write `tools/extract/transform.ts` and the `Transform` type**

Create `tools/extract/layers.ts` with the two interfaces and the `LayerVisitor` type only; the functions come in Step 7. `transform.ts` imports `Transform` with `import type`, so the two files do not depend on each other at run time.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test tests/extraction/transform.test.ts`
Expected: 7 tests pass.

- [ ] **Step 5: Write the failing test `tests/extraction/layers.test.ts`**

```ts
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vitest"
import { type Game, gamePaths, openGame } from "../../tools/extract/game.ts"
import { type LayerEntity, readLayer, scanLayers, worldLayers } from "../../tools/extract/layers.ts"
import { vectorOf } from "../../tools/extract/stored-fields.ts"
import { writeBundle } from "../../tools/fixtures/write-bundle.ts"
import { type Triple, writeLayer } from "../../tools/fixtures/write-layer.ts"
import { caught, tempDir } from "./helpers.ts"

const CAVE = "C0000000-00000000-00000000-00000001"
const HUT = "A0000000-00000000-00000000-00000001"
const TRIGGER = "F0000000-00000000-00000000-000000FF"
const SQUARE: ReadonlyArray<Triple> = [[-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0]]
const xyz = (x: number, y: number, z: number) => ({ x, y, z })

const LAYER = writeLayer([
  { className: "CEntity" },
  {
    className: "CR4InteriorAreaEntity",
    guid: CAVE,
    tags: ["fx_cave", "Cave Entrance"],
    transform: { position: xyz(-80, -100, -5), rotation: { roll: 1, pitch: 2, yaw: 90 }, scale: xyz(20, 30, 5) },
    texture: "fixture_cave",
    areas: [
      {
        name: "InteriorTrigger",
        guid: TRIGGER,
        transform: { scale: xyz(2, 2, 2) },
        localPoints: SQUARE,
        worldPoints: [[-50, -120, -5], [-50, -80, -5], [-110, -80, -5], [-110, -120, -5]],
        boundingBox: { min: [-110, -120, -5], max: [-50, -80, 5] },
        height: 1,
      },
    ],
  },
  { className: "CEntity", guid: HUT, transform: { position: xyz(-180, -80, 10) }, template: "fixtures/buildings/hut_interior.w2ent" },
])
const EMPTY = writeLayer([])

function gameWith(files: Readonly<Record<string, Uint8Array>>): Game {
  const root = tempDir("atlas-layers-")
  const bundles = gamePaths(root).bundles
  mkdirSync(bundles, { recursive: true })
  writeFileSync(join(bundles, "world.bundle"), writeBundle(Object.entries(files).map(([path, bytes]) => ({ path, bytes, compression: 1 as const }))))
  return openGame(root)
}

test("worldLayers takes the layers under levels/<dir>/, wherever that segment is", () => {
  const game = gameWith({
    "levels/fixture_land/caves/cave.w2l": LAYER,
    "dlc/ep1/levels/fixture_land/extra.w2l": EMPTY,
    "levels/fixture_land_winter/snow.w2l": EMPTY,
    "levels/other/else.w2l": EMPTY,
    "sublevels/fixture_land/not_a_level.w2l": EMPTY,
    "levels/fixture_land/notes.txt": new Uint8Array([1]),
  })
  const paths = (dirs: ReadonlyArray<string>): ReadonlyArray<string> => worldLayers(game, dirs).map((layer) => layer.entry.path)
  expect(paths(["fixture_land"])).toEqual(["dlc/ep1/levels/fixture_land/extra.w2l", "levels/fixture_land/caves/cave.w2l"])
  expect(paths(["fixture_land", "fixture_land_winter"])).toEqual([
    "dlc/ep1/levels/fixture_land/extra.w2l",
    "levels/fixture_land/caves/cave.w2l",
    "levels/fixture_land_winter/snow.w2l",
  ])
  expect(paths(["nowhere"])).toEqual([])
  game.close()
})

test("readLayer returns the placed entities with defaults, stored values and their components", () => {
  const game = gameWith({ "levels/fixture_land/caves/cave.w2l": LAYER })
  const [layer] = worldLayers(game, ["fixture_land"])
  const [bare, cave, hut, ...rest] = readLayer(game, layer!)
  expect(rest).toEqual([])
  expect(bare).toMatchObject({
    layer: "levels/fixture_land/caves/cave.w2l",
    bundle: "world.bundle",
    chunk: 1,
    className: "CEntity",
    guid: "",
    tags: [],
    transform: { position: { x: 0, y: 0, z: 0 }, rotation: { roll: 0, pitch: 0, yaw: 0 }, scale: { x: 1, y: 1, z: 1 } },
    components: [],
  })
  expect(bare!.template).toBeUndefined()
  expect(cave).toMatchObject({
    chunk: 2,
    className: "CR4InteriorAreaEntity",
    guid: CAVE,
    tags: ["fx_cave", "Cave Entrance"],
    transform: { position: { x: -80, y: -100, z: -5 }, rotation: { roll: 1, pitch: 2, yaw: 90 }, scale: { x: 20, y: 30, z: 5 } },
  })
  expect(cave!.properties["texture"]).toBe("fixture_cave")
  expect(cave!.components.map((component) => [component.index, component.className, component.parent])).toEqual([[3, "CR4InteriorAreaComponent", 2]])
  const area = cave!.components[0]!.properties
  expect([area["name"], area["guid"], area["height"]]).toEqual(["InteriorTrigger", TRIGGER, 1])
  const points = area["worldPoints"]
  expect(Array.isArray(points) ? points.map(vectorOf) : points).toEqual([
    { x: -50, y: -120, z: -5 },
    { x: -50, y: -80, z: -5 },
    { x: -110, y: -80, z: -5 },
    { x: -110, y: -120, z: -5 },
  ])
  expect(hut).toMatchObject({ chunk: 4, guid: HUT, template: "fixtures/buildings/hut_interior.w2ent", transform: { position: { x: -180, y: -80, z: 10 }, scale: { x: 1, y: 1, z: 1 } } })
  game.close()
})

test("scanLayers reads each layer once and hands it to every visitor in path order", () => {
  const game = gameWith({ "levels/fixture_land/caves/cave.w2l": LAYER, "levels/fixture_land/a_empty.w2l": EMPTY, "levels/other/else.w2l": LAYER })
  const seen: Array<string> = []
  const counts: Array<number> = []
  const count = scanLayers(game, ["fixture_land"], [
    (entities, layer) => seen.push(`${layer.entry.path}:${entities.length}`),
    (entities: ReadonlyArray<LayerEntity>) => counts.push(entities.length),
  ])
  expect(count).toBe(2)
  expect(seen).toEqual(["levels/fixture_land/a_empty.w2l:0", "levels/fixture_land/caves/cave.w2l:3"])
  expect(counts).toEqual([0, 3])
  game.close()
})

test("a truncated layer stops the scan with the layer named", () => {
  const game = gameWith({ "levels/fixture_land/broken.w2l": LAYER.subarray(0, 40) })
  expect(caught(() => scanLayers(game, ["fixture_land"], []))).toMatchObject({ _tag: "CorruptInput", file: "levels/fixture_land/broken.w2l" })
  game.close()
})
```

Add this test to `tests/extraction/stored-fields.test.ts`:

```ts
test("importPathOrNone reads a reference to an import and passes over one to a chunk", () => {
  const fields = storedFields("levels/fixture_land/a.w2l", "chunk 2", {
    template: { import: "fixtures/buildings/hut_interior.w2ent", className: "CEntityTemplate" },
    none: null,
    local: { chunk: 3 },
    raw: new RawValue("handle:CEntityTemplate", Uint8Array.of(1), "cut short"),
  })
  expect(fields.importPathOrNone("template")).toBe("fixtures/buildings/hut_interior.w2ent")
  expect(fields.importPathOrNone("none")).toBeUndefined()
  expect(fields.importPathOrNone("local")).toBeUndefined()
  expect(fields.importPathOrNone("missing")).toBeUndefined()
  expect(caught(() => fields.importPathOrNone("raw"))).toMatchObject({
    _tag: "CorruptInput",
    file: "levels/fixture_land/a.w2l",
    reason: "chunk 2: raw is not a reference to an import",
  })
})
```

- [ ] **Step 6: Run the tests to verify they fail**

Run: `pnpm test tests/extraction/layers.test.ts tests/extraction/stored-fields.test.ts`
Expected: FAIL, cannot find `../../tools/fixtures/write-layer.ts`, and `fields.importPathOrNone` is not a function.

- [ ] **Step 7: Write `importPathOrNone`, `tools/fixtures/write-layer.ts` and the three functions in `tools/extract/layers.ts`**

`readLayer` calls `parseResource(game.read(layer.entry.path), layer.entry.path)`, `chunkFields(resource, chunk)` and `transformOf(chunk.properties["transform"], layer.entry.path)`.

- [ ] **Step 8: Run the tests to verify they pass**

Run: `pnpm test tests/extraction/layers.test.ts tests/extraction/transform.test.ts tests/extraction/stored-fields.test.ts`
Expected: 18 tests pass: 4 in `layers.test.ts`, 7 in `transform.test.ts`, and 7 in `stored-fields.test.ts`, the six of Plan 02 and the new one.

- [ ] **Step 9: Add the real layers to `tests/extraction/real-game.test.ts`**

Inside the `describe` block, with `scanLayers` imported:

```ts
test("the layers of Velen and Novigrad", { timeout: 300_000 }, () => {
  const game = openGame(root!)
  let entities = 0
  let templated = 0
  const layers = scanLayers(game, ["novigrad"], [
    (list) => {
      entities += list.length
      templated += list.filter((entity) => entity.template !== undefined).length
    },
  ])
  expect([layers, entities, templated]).toEqual([15871, 126874, 44803])
  game.close()
})
```

Run, with the game root set: `pnpm test tests/extraction/real-game.test.ts`
Expected: this test passes with the earlier ones. If the layer count is right and the entity count is not, compare the rule "parent chunk has class `CLayer`" with the "What marks an interior" part of the data sources document before changing anything.

- [ ] **Step 10: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

```bash
git add tools/extract/transform.ts tools/extract/layers.ts tools/extract/stored-fields.ts tools/fixtures/write-layer.ts tests/extraction/transform.test.ts tests/extraction/layers.test.ts tests/extraction/stored-fields.test.ts tests/extraction/real-game.test.ts
git commit -m "feat: scan world layers for placed entities"
```

---

### Task 3: The interior schema, floor geometry and the index builder

Rules: [data sources](../../data-sources.md), section Interiors, parts "The join" and "From world position to picture pixel". This task is pure: its tests build entities by hand and need no game files.

**Files:**
- Modify: `src/data/schema.ts`
- Create: `src/interiors/model.ts`, `tools/extract/interiors.ts`
- Test: `tests/interiors/model.test.ts`, `tests/extraction/interior-index.test.ts`

**Interfaces:**
- Consumes: `LayerEntity`, `Transform` from Task 2; `transformOf`, `rotationMatrix`, `multiply`, `applyTransform`, `headingOf` from Task 2; `Cr2wChunk` from `tools/extract/cr2w.ts`; `storedFields`, `StoredFields` from `tools/extract/stored-fields.ts`; `expansionOf` from `tools/extract/regions.ts`; `CorruptInput`; `Feature`, `FeatureId`, `FloorId`, `RegionId`, `SourceRef`, `Expansion`, `WorldPoint`, `WorldPosition`, `WorldMetres` from `src/data/schema.ts`.
- Produces, in `src/data/schema.ts`, each an Effect schema with a type of the same name:
  - `InteriorId`: a brand on strings.
  - `FloorImage`: `path: string` (relative to the interiors file), `width` and `height` in pixels, each a positive integer (`Schema.Int.check(Schema.isGreaterThan(0))`).
  - `InteriorFloor`: `id: FloorId`, `name: string` (the game's picture name, `""` when the area has none), optional `image: FloorImage`, `centre: WorldPoint`, `yaw: Schema.Finite` in degrees, `metresPerPixel: Schema.Finite`, `footprint: ReadonlyArray<WorldPoint>`, `minZ: WorldMetres`, `maxZ: WorldMetres`. A floor without `image` is unmapped.
  - `InteriorEntrance`: `featureId: FeatureId`, `floorId: FloorId`, `position: WorldPosition`, `link` literal `inside` or `nearest`, `distance: Schema.Finite` in metres, 0 for `inside`.
  - `Interior`: `id: InteriorId`, `kind` literal `entity` or `component`, `tags: ReadonlyArray<string>`, `position: WorldPosition`, `expansion: Expansion`, `floors: ReadonlyArray<InteriorFloor>`, `entrances: ReadonlyArray<InteriorEntrance>`, `source: SourceRef`, `evidence: { placement: "entity-position" | "component-position"; footprint: "stored" | "computed"; entrances: "position" }`.
  - `InteriorIndex`: `region: RegionId`, `interiors: ReadonlyArray<Interior>`.
- Produces, from `src/interiors/model.ts`:

  ```ts
  export type MappedFloor = InteriorFloor & { readonly image: FloorImage }
  export interface PlanePoint { readonly x: number; readonly y: number }
  export interface FloorPixel { readonly u: number; readonly v: number }   // u to the right, v down, from the picture's top-left corner
  export function isMapped(floor: InteriorFloor): floor is MappedFloor
  export function pointInPolygon(polygon: ReadonlyArray<PlanePoint>, point: PlanePoint): boolean
  export function distanceToPolygon(polygon: ReadonlyArray<PlanePoint>, point: PlanePoint): number
  export function worldToFloor(floor: MappedFloor, point: PlanePoint): FloorPixel
  export function floorToWorld(floor: MappedFloor, pixel: FloorPixel): PlanePoint
  export function locateFloor(index: InteriorIndex, position: { readonly x: number; readonly y: number; readonly z: number }): InteriorFloor | undefined
  export function findFloor(index: InteriorIndex, floor: FloorId): { readonly interior: Interior; readonly floor: InteriorFloor; readonly number: number } | undefined
  export function entranceFloors(index: InteriorIndex): ReadonlyMap<FeatureId, FloorId>
  ```

  - `pointInPolygon` is ray casting on the closed outline. `distanceToPolygon` is 0 inside and otherwise the distance to the nearest edge.
  - `worldToFloor`, with `w` and `h` the picture's size, `mpp` its metres per pixel and `yaw` in radians:

    ```
    dx = x − centre.x        dy = y − centre.y
    a  =  dx · cos(yaw) + dy · sin(yaw)
    b  = −dx · sin(yaw) + dy · cos(yaw)
    u  = w / 2 + a / mpp     v = h / 2 − b / mpp
    ```

    `floorToWorld` is its inverse: `a = (u − w / 2) · mpp`, `b = −(v − h / 2) · mpp`, `x = centre.x + a · cos(yaw) − b · sin(yaw)`, `y = centre.y + a · sin(yaw) + b · cos(yaw)`.
  - `locateFloor` returns the floor whose footprint contains the point and whose `minZ` to `maxZ` contains `z`, both ends included. Of several it returns the one with the smallest `maxZ − minZ`, then the smallest `id`.
  - `findFloor` also returns the floor's `number`: 1 for the first floor of its interior, in stored order.
  - `entranceFloors` maps each linked entrance pin to one floor: an `inside` link before a `nearest` one, then the smaller `distance`, then the smaller `floorId`.
  - This file imports only `src/data/schema.ts` types, so the extractor can use it.

- Produces, from `tools/extract/interiors.ts`:

  ```ts
  export const ENTRANCE_NEAREST_METRES = 15
  export const DEFAULT_AREA_HEIGHT = 2
  export interface InteriorSource {
    readonly entity: LayerEntity
    readonly areas: ReadonlyArray<Cr2wChunk>     // its CR4InteriorAreaComponent chunks: its own, or its template's
    readonly fromTemplate: boolean
    readonly layerHash: string                   // contentHash of the layer's bytes
  }
  export interface InteriorBuildInput {
    readonly region: RegionId
    readonly metresPerPixel: number
    readonly sources: ReadonlyArray<InteriorSource>
    readonly entrances: ReadonlyArray<Feature>   // the region's features; only pin type Entrance is used
    readonly imageOf: (textureName: string) => FloorImage | undefined
  }
  export interface InteriorBuildResult {
    readonly index: InteriorIndex
    readonly duplicates: ReadonlyArray<{ readonly guid: string; readonly ids: ReadonlyArray<InteriorId> }>
    readonly unmapped: ReadonlyArray<{ readonly floor: FloorId; readonly name: string; readonly reason: "missing-texture" | "no-texture-name" }>
    readonly unlinkedEntrances: ReadonlyArray<FeatureId>
  }
  export function textureNames(sources: ReadonlyArray<InteriorSource>): ReadonlyArray<string>
  export function buildInteriorIndex(input: InteriorBuildInput): InteriorBuildResult
  ```

The rules `buildInteriorIndex` follows. `Te`, `Re`, `Se` are the entity's transform; `Tc`, `Rc`, `Sc` the area's own `transform` property read with `transformOf`. The entity's properties are read through ``storedFields(entity.layer, `chunk ${entity.chunk}`, entity.properties)``, and an area's through ``storedFields(file, `chunk ${area.index}`, area.properties)``, where `file` is the layer, or the template for an area from a template. A missing field gives the default the table states; a field stored with another type throws `CorruptInput`, as every `StoredFields` accessor does.

| What | Rule |
|---|---|
| Kind | `entity` when the entity's class is `CR4InteriorAreaEntity`, otherwise `component` |
| Picture name | Entity kind: the entity's `string("texture") ?? ""`. Component kind: the area's `string("texture") ?? ""` |
| Centre and yaw, entity kind | The entity's position X and Y; yaw 0. The entity's own rotation is not used. Evidence `entity-position` |
| Centre and yaw, component kind | `applyTransform(entity, Tc)` X and Y; yaw `headingOf(multiply(Re, Rc))`. Evidence `component-position` |
| Footprint and height, not from a template | The area's `records("worldPoints")`, X and Y of each read with `number("X") ?? 0` and `number("Y") ?? 0`; `minZ` and `maxZ` are the Z of `struct("boundingBox")`'s `vector("Min")` and `vector("Max")`. Evidence `stored`. Fewer than three `worldPoints`, or no `boundingBox`, throws `CorruptInput` with the layer as `file`, offset 0 |
| Footprint and height, from a template | Each of the area's `records("localPoints")`, read like `worldPoints` with Z as well, through `applyTransform(entity, applyTransform(area, point))`; `minZ` is the least Z of those points, `maxZ` the greatest plus `height × Sc.z × Se.z`, with `height` the area's `number("height") ?? DEFAULT_AREA_HEIGHT`. The template's own `worldPoints` are in template space and are ignored. Evidence `computed`. Fewer than three `localPoints` throws `CorruptInput` with the template as `file` |
| Interior ID | The entity's GUID. Sources are sorted by layer path, then entity chunk. When several share a GUID, every one of them gets `~1`, `~2` and so on in that order, and the group is listed in `duplicates` |
| Floor order and ID | Floors are sorted by `minZ`, then `maxZ`, then the area's chunk number. The ID is `<interior ID>.<area GUID>`. When two floors of one interior share the area GUID they get `~1`, `~2` in that order |
| Picture | `imageOf(name)` for a non-empty name. Without a name the floor is unmapped with reason `no-texture-name`; with a name `imageOf` does not know, `missing-texture` |
| Entrances | For each feature of pin type `Entrance`, against every floor: `inside` is `pointInPolygon` on the footprint; `dz` is how far the pin's Z lies outside `minZ` to `maxZ`, 0 inside it; `d = hypot(inside ? 0 : distanceToPolygon, dz)`. The pin gets an `inside` link to every floor with `inside` and `dz = 0`. With no such floor it gets one `nearest` link to the floor with the smallest `d`, ties to the smaller floor ID, if that `d` is at most `ENTRANCE_NEAREST_METRES`. Otherwise it is listed in `unlinkedEntrances`. `distance` is `d` rounded to the millimetre |
| Other fields | `position` is the entity's; `tags` the entity's; `expansion` is `expansionOf(layer)`; `source` is the bundle, the layer path, the entity chunk as `recordIndex`, and `layerHash` |
| Order of the output | Interiors by ID, an interior's entrances by `featureId` then `floorId`, `unmapped` by floor, `unlinkedEntrances` and `duplicates` ascending. Strings compare by code unit |

`textureNames` returns the distinct non-empty picture names of all areas, sorted.

A GUID is a hex string with hyphens, so `.` and `~` cannot occur in one and an ID can be split again. Area GUIDs alone are not IDs: in Velen and Novigrad 260 `InteriorTrigger` components share one.

- [ ] **Step 1: Add the six schemas to `src/data/schema.ts`**

Write them from the Interfaces block, in the style of the file. `image` uses `Schema.optionalKey`.

- [ ] **Step 2: Write the failing test `tests/interiors/model.test.ts`**

```ts
import { Schema } from "effect"
import { expect, test } from "vitest"
import { FloorId, Interior, InteriorEntrance, InteriorFloor, InteriorIndex } from "../../src/data/schema.ts"
import { distanceToPolygon, entranceFloors, findFloor, floorToWorld, isMapped, locateFloor, pointInPolygon, worldToFloor } from "../../src/interiors/model.ts"

const rect = (minX: number, minY: number, maxX: number, maxY: number) => [
  { x: minX, y: minY },
  { x: maxX, y: minY },
  { x: maxX, y: maxY },
  { x: minX, y: maxY },
]
const CAVE = { id: "cave.t", name: "fixture_cave", centre: { x: -80, y: -100 }, yaw: 0, metresPerPixel: 0.125, footprint: rect(-110, -120, -50, -80), minZ: -5, maxZ: 5, image: { path: "floors-0/fixture_cave.webp", width: 480, height: 320 } }
const HUT_B = { id: "hutb.f", name: "fixture_hut", centre: { x: -140, y: -79 }, yaw: 90, metresPerPixel: 0.125, footprint: [{ x: -137, y: -83 }, { x: -137, y: -75 }, { x: -143, y: -75 }, { x: -143, y: -83 }], minZ: 12, maxZ: 15, image: { path: "floors-0/fixture_hut.webp", width: 64, height: 48 } }
const HOUSE_1 = { id: "house.1", name: "fixture_house_1", centre: { x: -100, y: -150 }, yaw: 90, metresPerPixel: 0.125, footprint: rect(-103, -153, -97, -147), minZ: 20, maxZ: 22.75, image: { path: "floors-0/fixture_house_1.webp", width: 48, height: 48 } }
const HOUSE_2 = { id: "house.2", name: "fixture_house_2", centre: { x: -100, y: -150 }, yaw: 90, metresPerPixel: 0.125, footprint: rect(-104, -154, -96, -146), minZ: 23, maxZ: 26, image: { path: "floors-0/fixture_house_2.webp", width: 64, height: 64 } }
const LOST = { id: "lost.t", name: "fixture_missing", centre: { x: -180, y: -180 }, yaw: 0, metresPerPixel: 0.125, footprint: rect(-190, -190, -170, -170), minZ: 0, maxZ: 4 }

const entrance = (tag: string, floorId: string, link: "inside" | "nearest", distance: number): typeof InteriorEntrance.Encoded => ({ featureId: `fixture-land/Entrance/${tag}`, floorId, position: { x: 0, y: 0, z: 0 }, link, distance })
const interior = (id: string, floors: ReadonlyArray<typeof InteriorFloor.Encoded>, entrances: ReadonlyArray<typeof InteriorEntrance.Encoded> = []): typeof Interior.Encoded => ({
  id,
  kind: "component",
  tags: [],
  position: { x: 0, y: 0, z: 0 },
  expansion: "base",
  floors,
  entrances,
  source: { bundle: "startup.bundle", depotPath: "levels/fixture_land/a.w2l", recordIndex: 1, contentHash: "0123456789abcdef" },
  evidence: { placement: "component-position", footprint: "stored", entrances: "position" },
})
const index = (interiors: ReadonlyArray<typeof Interior.Encoded>): InteriorIndex => Schema.decodeSync(InteriorIndex)({ region: "fixture-land", interiors })
const INDEX = index([
  interior("cave", [CAVE], [entrance("both", "cave.t", "nearest", 4), entrance("far", "cave.t", "nearest", 10)]),
  interior("house", [HOUSE_1, HOUSE_2], [entrance("both", "house.1", "inside", 0), entrance("twice", "house.2", "inside", 0), entrance("twice", "house.1", "inside", 0)]),
  interior("hutb", [HUT_B]),
  interior("lost", [LOST]),
])
const mapped = (value: typeof InteriorFloor.Encoded) => {
  const floor = Schema.decodeSync(InteriorFloor)(value)
  if (!isMapped(floor)) throw new Error("the test floor has no image")
  return floor
}

test("pointInPolygon handles a rectangle and a concave outline", () => {
  const cave = rect(-110, -120, -50, -80)
  expect(pointInPolygon(cave, { x: -108, y: -100 })).toBe(true)
  expect(pointInPolygon(cave, { x: -80, y: -74 })).toBe(false)
  const ell = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 4 }, { x: 0, y: 4 }]
  expect(pointInPolygon(ell, { x: 1, y: 3 })).toBe(true)
  expect(pointInPolygon(ell, { x: 3, y: 1 })).toBe(true)
  expect(pointInPolygon(ell, { x: 3, y: 3 })).toBe(false)
})

test("distanceToPolygon is 0 inside and the distance to the nearest edge outside", () => {
  const cave = rect(-110, -120, -50, -80)
  expect(distanceToPolygon(cave, { x: -108, y: -100 })).toBe(0)
  expect(distanceToPolygon(cave, { x: -80, y: -74 })).toBeCloseTo(6, 9)
  expect(distanceToPolygon(cave, { x: -47, y: -76 })).toBeCloseTo(5, 9)
})

test("worldToFloor puts a world point on the picture, with u right and v down", () => {
  const at = (floor: typeof InteriorFloor.Encoded, x: number, y: number) => {
    const pixel = worldToFloor(mapped(floor), { x, y })
    return [Math.round(pixel.u * 1e6) / 1e6 + 0, Math.round(pixel.v * 1e6) / 1e6 + 0]
  }
  expect(at(CAVE, -108, -100)).toEqual([16, 160])
  expect(at(CAVE, -80, -74)).toEqual([240, -48])
  expect(at(HUT_B, -140, -79)).toEqual([32, 24])
  expect(at(HUT_B, -137, -83)).toEqual([0, 48])
  expect(at(HUT_B, -143, -75)).toEqual([64, 0])
  expect(at(HOUSE_1, -100, -152)).toEqual([8, 24])
})

test("floorToWorld is the inverse", () => {
  const corner = floorToWorld(mapped(HUT_B), { u: 0, v: 48 })
  expect(corner.x).toBeCloseTo(-137, 9)
  expect(corner.y).toBeCloseTo(-83, 9)
  const opposite = floorToWorld(mapped(HUT_B), { u: 64, v: 0 })
  expect(opposite.x).toBeCloseTo(-143, 9)
  expect(opposite.y).toBeCloseTo(-75, 9)
})

// From docs/data-sources.md: the entrance pin of the Crow's Perch werewolf lair lands on the north-west tip of the drawn cave.
test("the werewolf lair's entrance pin maps to pixel (397.9, 171.2) of its picture", () => {
  const lair = mapped({ id: "lair", name: "novigrad_cp10_werewolf_lair", centre: { x: -375.8627014160156, y: 542.002197265625 }, yaw: 0, metresPerPixel: 0.091552734375, footprint: rect(-420, 495, -330, 590), minZ: -19.5133, maxZ: 9.3368, image: { path: "floors-0/novigrad_cp10_werewolf_lair.webp", width: 992, height: 992 } })
  const pixel = worldToFloor(lair, { x: -384.84429931640625, y: 571.7430419921875 })
  expect(pixel.u).toBeCloseTo(397.897, 2)
  expect(pixel.v).toBeCloseTo(171.151, 2)
})

test("locateFloor tells stacked floors apart by height", () => {
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 21 })?.id).toBe("house.1")
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 24 })?.id).toBe("house.2")
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 22.9 })).toBeUndefined()
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 23 })?.id).toBe("house.2")
  expect(locateFloor(INDEX, { x: -103.5, y: -150, z: 24 })?.id).toBe("house.2")
  expect(locateFloor(INDEX, { x: -103.5, y: -150, z: 21 })).toBeUndefined()
  expect(locateFloor(INDEX, { x: 0, y: 0, z: 0 })).toBeUndefined()
  expect(isMapped(locateFloor(INDEX, { x: -180, y: -180, z: 1 })!)).toBe(false)
})

test("where volumes overlap, locateFloor takes the one with the smaller height range", () => {
  const tall = { ...CAVE, id: "tall", minZ: 0, maxZ: 10 }
  const low = { ...CAVE, id: "low", minZ: 2, maxZ: 5 }
  const overlapping = index([interior("a", [tall]), interior("b", [low])])
  expect(locateFloor(overlapping, { x: -80, y: -100, z: 3 })?.id).toBe("low")
  expect(locateFloor(overlapping, { x: -80, y: -100, z: 8 })?.id).toBe("tall")
})

test("findFloor returns the interior and the floor's number; entranceFloors picks one floor per pin", () => {
  const found = findFloor(INDEX, Schema.decodeSync(FloorId)("house.2"))
  expect([found?.interior.id, found?.floor.id, found?.number]).toEqual(["house", "house.2", 2])
  expect(findFloor(INDEX, Schema.decodeSync(FloorId)("nowhere"))).toBeUndefined()
  expect([...entranceFloors(INDEX)]).toEqual([
    ["fixture-land/Entrance/both", "house.1"],
    ["fixture-land/Entrance/far", "cave.t"],
    ["fixture-land/Entrance/twice", "house.1"],
  ])
})
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm test tests/interiors/model.test.ts`
Expected: FAIL, cannot find `../../src/interiors/model.ts`.

- [ ] **Step 4: Write `src/interiors/model.ts`**

`entranceFloors` returns its entries sorted by feature ID.

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test tests/interiors/model.test.ts`
Expected: 8 tests pass.

- [ ] **Step 6: Write the failing test `tests/extraction/interior-index.test.ts`**

```ts
import { Schema } from "effect"
import { expect, test } from "vitest"
import { Feature, InteriorIndex, RegionId } from "../../src/data/schema.ts"
import type { Cr2wChunk } from "../../tools/extract/cr2w.ts"
import { type InteriorSource, buildInteriorIndex, textureNames } from "../../tools/extract/interiors.ts"
import type { LayerEntity, Transform } from "../../tools/extract/layers.ts"
import { caught } from "./helpers.ts"

const REGION = Schema.decodeSync(RegionId)("fixture-land")
const HUT_A = "A0000000-00000000-00000000-00000001"
const HUT_B = "A0000000-00000000-00000000-00000002"
const HOUSE = "B0000000-00000000-00000000-00000001"
const CAVE = "C0000000-00000000-00000000-00000001"
const LOST = "D0000000-00000000-00000000-00000001"
const HUT_FLOOR = "E0000000-00000000-00000000-00000001"
const HOUSE_FLOOR_1 = "E0000000-00000000-00000000-00000002"
const HOUSE_FLOOR_2 = "E0000000-00000000-00000000-00000003"
const TRIGGER = "F0000000-00000000-00000000-000000FF"
const TEMPLATE = "fixtures/buildings/hut_interior.w2ent"
const HUTS = "levels/fixture_land/town/huts.w2l"
const HOUSES = "levels/fixture_land/town/house.w2l"
const CAVES = "levels/fixture_land/caves/cave.w2l"

type Triple = readonly [number, number, number]
const xyz = ([x, y, z]: Triple) => ({ x, y, z })
const vector = ([x, y, z]: Triple) => ({ X: x, Y: y, Z: z, W: 1 })
const transform = (position: Triple, yaw = 0, scale: Triple = [1, 1, 1]): Transform => ({ position: xyz(position), rotation: { roll: 0, pitch: 0, yaw }, scale: xyz(scale) })
const UNIT_SQUARE = ([[-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0]] as const).map(vector)
const rect = (minX: number, minY: number, maxX: number, maxY: number, z: number): ReadonlyArray<Triple> => [[minX, minY, z], [maxX, minY, z], [maxX, maxY, z], [minX, maxY, z]]
const stored = (points: ReadonlyArray<Triple>, minZ: number, maxZ: number) => ({
  worldPoints: points.map(vector),
  boundingBox: { Min: vector([0, 0, minZ]), Max: vector([0, 0, maxZ]) },
})
const area = (index: number, guid: string, properties: Readonly<Record<string, unknown>>): Cr2wChunk => ({
  index,
  className: "CR4InteriorAreaComponent",
  parent: 1,
  properties: { guid, localPoints: UNIT_SQUARE, ...properties },
  tail: new Uint8Array(0),
})
const entity = (fields: Partial<LayerEntity> & Pick<LayerEntity, "guid" | "layer">): LayerEntity => ({
  bundle: "startup.bundle",
  chunk: 1,
  className: "CEntity",
  tags: [],
  transform: transform([0, 0, 0]),
  template: undefined,
  properties: {},
  components: [],
  ...fields,
})
const source = (placed: LayerEntity, areas: ReadonlyArray<Cr2wChunk>, fromTemplate = false): InteriorSource => ({ entity: placed, areas, fromTemplate, layerHash: "0123456789abcdef" })

// One template with one floor: a box 8 m by 6 m, 3 m high, whose centre is 1 m along the entity's +X.
const HUT_AREA = area(2, HUT_FLOOR, {
  transform: { position: xyz([1, 0, 0]), scale: xyz([8, 6, 1]) },
  ...stored(rect(-3, -3, 5, 3, 0), 0, 3), // template space: must not be used
  height: 3,
  texture: "fixture_hut",
})
const hutA = source(entity({ guid: HUT_A, layer: HUTS, chunk: 1, transform: transform([-180, -80, 10]), template: TEMPLATE }), [HUT_AREA], true)
const hutB = source(entity({ guid: HUT_B, layer: HUTS, chunk: 2, transform: transform([-140, -80, 12], 90), template: TEMPLATE }), [HUT_AREA], true)
// Two floors, given upper floor first. The entity is turned 60 degrees and each area 30 more.
const house = source(entity({ guid: HOUSE, layer: HOUSES, transform: transform([-100, -150, 20], 60), tags: ["fx_house"] }), [
  area(3, HOUSE_FLOOR_2, { transform: { position: xyz([0, 0, 3]), rotation: { roll: 0, pitch: 0, yaw: 30 } }, ...stored(rect(-104, -154, -96, -146, 23), 23, 26), texture: "fixture_house_2" }),
  area(2, HOUSE_FLOOR_1, { transform: { rotation: { roll: 0, pitch: 0, yaw: 30 } }, ...stored(rect(-103, -153, -97, -147, 20), 20, 22.75), texture: "fixture_house_1" }),
])
// An entity-kind cave: the entity is turned 90 degrees, and the picture must not be.
const cave = source(
  entity({ guid: CAVE, layer: CAVES, chunk: 1, className: "CR4InteriorAreaEntity", transform: transform([-80, -100, -5], 90, [20, 30, 5]), properties: { texture: "fixture_cave" } }),
  [area(2, TRIGGER, { transform: { scale: xyz([2, 2, 2]) }, ...stored([[-50, -120, -5], [-50, -80, -5], [-110, -80, -5], [-110, -120, -5]], -5, 5), height: 1 })],
)
const lost = source(
  entity({ guid: LOST, layer: CAVES, chunk: 3, className: "CR4InteriorAreaEntity", transform: transform([-180, -180, 0]), properties: { texture: "fixture_missing" } }),
  [area(4, TRIGGER, { ...stored(rect(-190, -190, -170, -170, 0), 0, 4) })],
)

const SIZES: Readonly<Record<string, readonly [number, number]>> = { fixture_hut: [64, 48], fixture_house_1: [48, 48], fixture_house_2: [64, 64], fixture_cave: [480, 320] }
const imageOf = (name: string) => {
  const size = SIZES[name]
  return size === undefined ? undefined : { path: `floors-0000000000000000/${name}.webp`, width: size[0], height: size[1] }
}
const pin = (pinType: string, tag: string, position: Triple): Feature =>
  Schema.decodeSync(Feature)({
    id: `fixture-land/${pinType}/${tag}`,
    sourceTag: tag,
    kind: "pin",
    pinType,
    position: xyz(position),
    expansion: "base",
    source: { bundle: "startup.bundle", depotPath: "game/hub_pins/fixture_land.w2em", recordIndex: 0, contentHash: "0123456789abcdef" },
  })
const PINS = [
  pin("Entrance", "fixture_cave_mouth", [-108, -100, 0]), // inside the cave
  pin("Entrance", "fixture_cave_back", [-80, -74, 13]), // 6 m north of it and 8 m above: 10 m away
  pin("Entrance", "fixture_house_door", [-100, -152, 21]), // inside both house outlines, in the lower floor's height range
  pin("Entrance", "fixture_far_door", [-60, -190, 0]), // more than 15 m from everything
  pin("RoadSign", "fixture_sign_in_cave", [-80, -100, 0]), // not an entrance
]

const build = (sources: ReadonlyArray<InteriorSource>, entrances: ReadonlyArray<Feature> = PINS) => buildInteriorIndex({ region: REGION, metresPerPixel: 0.125, sources, entrances, imageOf })
const result = build([lost, cave, house, hutB, hutA])
const byId = (id: string) => {
  const found = result.index.interiors.find((interior) => interior.id === id)
  if (found === undefined) throw new Error(`no interior ${id}`)
  return found
}
const round = (value: number): number => Math.round(value * 1e6) / 1e6 + 0
const points = (list: ReadonlyArray<{ readonly x: number; readonly y: number }>) => list.map((point) => [round(point.x), round(point.y)])

test("one template placed twice gives two interiors with their own places and one picture", () => {
  const a = byId(HUT_A)
  const b = byId(HUT_B)
  expect([a.kind, b.kind]).toEqual(["component", "component"])
  expect(a.floors.map((floor) => floor.id)).toEqual([`${HUT_A}.${HUT_FLOOR}`])
  expect(b.floors.map((floor) => floor.id)).toEqual([`${HUT_B}.${HUT_FLOOR}`])
  const [fa, fb] = [a.floors[0]!, b.floors[0]!]
  expect([round(fa.centre.x), round(fa.centre.y), round(fa.yaw)]).toEqual([-179, -80, 0])
  expect([round(fb.centre.x), round(fb.centre.y), round(fb.yaw)]).toEqual([-140, -79, 90])
  expect(points(fa.footprint)).toEqual([[-183, -83], [-175, -83], [-175, -77], [-183, -77]])
  expect(points(fb.footprint)).toEqual([[-137, -83], [-137, -75], [-143, -75], [-143, -83]])
  expect([fa.minZ, fa.maxZ, fb.minZ, fb.maxZ]).toEqual([10, 13, 12, 15])
  expect(fa.image).toEqual({ path: "floors-0000000000000000/fixture_hut.webp", width: 64, height: 48 })
  expect(fb.image).toEqual(fa.image)
  expect(a.evidence).toEqual({ placement: "component-position", footprint: "computed", entrances: "position" })
  expect(a.source).toEqual({ bundle: "startup.bundle", depotPath: HUTS, recordIndex: 1, contentHash: "0123456789abcdef" })
  expect(b.source.recordIndex).toBe(2)
})

test("stacked floors keep their stored outlines and are ordered by height", () => {
  const placed = byId(HOUSE)
  expect(placed.floors.map((floor) => floor.id)).toEqual([`${HOUSE}.${HOUSE_FLOOR_1}`, `${HOUSE}.${HOUSE_FLOOR_2}`])
  expect(placed.floors.map((floor) => [floor.minZ, floor.maxZ])).toEqual([[20, 22.75], [23, 26]])
  expect(placed.floors.map((floor) => [round(floor.centre.x), round(floor.centre.y), round(floor.yaw)])).toEqual([[-100, -150, 90], [-100, -150, 90]])
  expect(points(placed.floors[0]!.footprint)).toEqual([[-103, -153], [-97, -153], [-97, -147], [-103, -147]])
  expect(placed.floors.map((floor) => floor.image?.width)).toEqual([48, 64])
  expect(placed.evidence).toEqual({ placement: "component-position", footprint: "stored", entrances: "position" })
  expect([placed.tags, placed.position, placed.expansion]).toEqual([["fx_house"], { x: -100, y: -150, z: 20 }, "base"])
})

test("an entity-kind cave is centred on its entity and drawn along the world axes", () => {
  const placed = byId(CAVE)
  expect(placed.kind).toBe("entity")
  expect(placed.floors).toHaveLength(1)
  const floor = placed.floors[0]!
  expect([floor.id, floor.name]).toEqual([`${CAVE}.${TRIGGER}`, "fixture_cave"])
  expect([floor.centre.x, floor.centre.y, floor.yaw, floor.minZ, floor.maxZ, floor.metresPerPixel]).toEqual([-80, -100, 0, -5, 5, 0.125])
  expect(points(floor.footprint)).toEqual([[-50, -120], [-50, -80], [-110, -80], [-110, -120]])
  expect(placed.evidence).toEqual({ placement: "entity-position", footprint: "stored", entrances: "position" })
})

test("entrance pins are linked by position: inside, else the nearest within 15 m, else not at all", () => {
  expect(byId(CAVE).entrances).toEqual([
    { featureId: "fixture-land/Entrance/fixture_cave_back", floorId: `${CAVE}.${TRIGGER}`, position: { x: -80, y: -74, z: 13 }, link: "nearest", distance: 10 },
    { featureId: "fixture-land/Entrance/fixture_cave_mouth", floorId: `${CAVE}.${TRIGGER}`, position: { x: -108, y: -100, z: 0 }, link: "inside", distance: 0 },
  ])
  expect(byId(HOUSE).entrances).toEqual([
    { featureId: "fixture-land/Entrance/fixture_house_door", floorId: `${HOUSE}.${HOUSE_FLOOR_1}`, position: { x: -100, y: -152, z: 21 }, link: "inside", distance: 0 },
  ])
  expect([byId(HUT_A).entrances, byId(HUT_B).entrances, byId(LOST).entrances]).toEqual([[], [], []])
  expect(result.unlinkedEntrances).toEqual(["fixture-land/Entrance/fixture_far_door"])
})

test("a pin inside two volumes is linked to both", () => {
  const upper = source(
    entity({ guid: "C0000000-00000000-00000000-00000009", layer: CAVES, chunk: 5, className: "CR4InteriorAreaEntity", transform: transform([-80, -100, 0]), properties: { texture: "fixture_cave" } }),
    [area(6, TRIGGER, { ...stored(rect(-110, -120, -100, -80, -1), -1, 1) })],
  )
  const both = build([cave, upper], [PINS[0]!])
  expect(both.index.interiors.flatMap((interior) => interior.entrances.map((entry) => [entry.floorId, entry.link]))).toEqual([
    [`${CAVE}.${TRIGGER}`, "inside"],
    [`C0000000-00000000-00000000-00000009.${TRIGGER}`, "inside"],
  ])
})

test("a floor without a picture stays in the index and is reported", () => {
  const floor = byId(LOST).floors[0]!
  expect("image" in floor).toBe(false)
  expect([floor.id, floor.name]).toEqual([`${LOST}.${TRIGGER}`, "fixture_missing"])
  expect(result.unmapped).toEqual([{ floor: `${LOST}.${TRIGGER}`, name: "fixture_missing", reason: "missing-texture" }])
  const nameless = source(entity({ guid: "D0000000-00000000-00000000-00000002", layer: CAVES, chunk: 7 }), [area(8, HUT_FLOOR, { ...stored(rect(-70, -70, -60, -60, 0), 0, 4) })])
  expect(build([nameless], []).unmapped).toEqual([{ floor: `D0000000-00000000-00000000-00000002.${HUT_FLOOR}`, name: "", reason: "no-texture-name" }])
  expect(textureNames([lost, cave, house, hutB, hutA, nameless])).toEqual(["fixture_cave", "fixture_house_1", "fixture_house_2", "fixture_hut", "fixture_missing"])
})

test("entities that share a GUID, and areas that share one inside an entity, get numbered IDs", () => {
  const twin = (layer: string, chunk: number): InteriorSource =>
    source(entity({ guid: HOUSE, layer, chunk }), [
      area(chunk + 2, HUT_FLOOR, { ...stored(rect(-70, -70, -60, -60, 4), 4, 8), texture: "fixture_hut" }),
      area(chunk + 1, HUT_FLOOR, { ...stored(rect(-70, -70, -60, -60, 0), 0, 4), texture: "fixture_hut" }),
    ])
  const twins = build([twin("levels/fixture_land/b.w2l", 1), twin("levels/fixture_land/a.w2l", 9), twin("levels/fixture_land/a.w2l", 4)], [])
  expect(twins.index.interiors.map((interior) => [interior.id, interior.source.depotPath, interior.source.recordIndex])).toEqual([
    [`${HOUSE}~1`, "levels/fixture_land/a.w2l", 4],
    [`${HOUSE}~2`, "levels/fixture_land/a.w2l", 9],
    [`${HOUSE}~3`, "levels/fixture_land/b.w2l", 1],
  ])
  expect(twins.duplicates).toEqual([{ guid: HOUSE, ids: [`${HOUSE}~1`, `${HOUSE}~2`, `${HOUSE}~3`] }])
  expect(twins.index.interiors[0]!.floors.map((floor) => [floor.id, floor.minZ])).toEqual([
    [`${HOUSE}~1.${HUT_FLOOR}~1`, 0],
    [`${HOUSE}~1.${HUT_FLOOR}~2`, 4],
  ])
})

test("an inline area without a stored outline is refused, with the layer named", () => {
  const broken = source(entity({ guid: LOST, layer: CAVES, chunk: 3 }), [area(4, TRIGGER, { texture: "fixture_cave" })])
  expect(caught(() => build([broken], []))).toMatchObject({ _tag: "CorruptInput", file: CAVES })
})

test("the index is sorted by ID and survives its own schema", () => {
  expect(result.index.interiors.map((interior) => interior.id)).toEqual([HUT_A, HUT_B, HOUSE, CAVE, LOST])
  expect(result.duplicates).toEqual([])
  expect(Schema.decodeSync(InteriorIndex)(Schema.encodeSync(InteriorIndex)(result.index))).toEqual(result.index)
})
```

- [ ] **Step 7: Run the test to verify it fails**

Run: `pnpm test tests/extraction/interior-index.test.ts`
Expected: FAIL, cannot find `../../tools/extract/interiors.ts`.

- [ ] **Step 8: Write `textureNames` and `buildInteriorIndex` in `tools/extract/interiors.ts`**

Follow the rule table. Build the result as plain values and pass the index through `Schema.decodeSync(InteriorIndex)` once at the end, so the brands come from the schema and a wrong shape fails here.

- [ ] **Step 9: Run the tests to verify they pass**

Run: `pnpm test tests/extraction/interior-index.test.ts tests/interiors/model.test.ts`
Expected: 17 tests pass.

- [ ] **Step 10: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

```bash
git add src/data/schema.ts src/interiors/model.ts tools/extract/interiors.ts tests/interiors/model.test.ts tests/extraction/interior-index.test.ts
git commit -m "feat: define the interior index and build it from placed entities"
```

---

### Task 4: The interior stage, its fixture and the real game

Layout and counts: [data sources](../../data-sources.md), section Interiors. The picture encoding ran in a prototype on 2026-12-08 with sharp 0.35.6: a 64 × 48 picture with a transparent corner block encoded twice to identical bytes and decoded back to the same pixels.

**Files:**
- Create: `tools/fixtures/interiors.ts`
- Modify: `tools/extract/interiors.ts`, `tools/extract/run.ts`, `tools/fixtures/build.ts`, `tools/fixtures/pins.ts`
- Modify, tests of earlier plans: `tests/extraction/run.test.ts`, `tests/extraction/features.test.ts`, `tests/extraction/real-game.test.ts`
- Test: `tests/extraction/interiors.test.ts`

**Interfaces:**
- Consumes: Tasks 2 and 3; `ExtractContext`, `runExtract` from `tools/extract/run.ts`; `RegionSource` from `tools/extract/regions.ts`; `readMapSettings` from `tools/extract/map-settings.ts` (Plan 03); `TextureCache`, `TextureEntry` from `tools/extract/textures.ts`; `contentHash`, `directoryHash`, `writeHashed` from `tools/hash.ts`; `stableJson` from `tools/extract/json.ts`; `FixturePart`, `FIXTURE_PARTS` from `tools/fixtures/build.ts`; `TextureFixture` from `tools/fixtures/write-texture-cache.ts`; `sharp`, installed by Plan 03.
- Produces, added to `tools/extract/interiors.ts`:

  ```ts
  export interface InteriorCollector {
    readonly visitor: LayerVisitor
    sources(): ReadonlyArray<InteriorSource>
  }
  export function createInteriorCollector(game: Game): InteriorCollector
  export function interiorTextures(textures: TextureCache): ReadonlyMap<string, TextureEntry>
  export interface RegionInteriors {
    readonly file: string                       // interiors.<hash>.json, in regionDir
    readonly index: InteriorIndex
    readonly textures: ReadonlyArray<string>    // the picture names written, sorted
  }
  export function buildInteriors(
    context: ExtractContext,
    region: RegionSource,
    regionDir: string,
    sources: ReadonlyArray<InteriorSource>,
    features: ReadonlyArray<Feature>,
  ): Promise<RegionInteriors | undefined>
  ```

  - The collector's visitor looks at every entity it is handed. An entity with components of class `CR4InteriorAreaComponent` is a source with those components, `fromTemplate` false. Otherwise, an entity with a `template` is a source when the template resource has chunks of that class, with those chunks as `areas` and `fromTemplate` true. A template the game does not have gives no source.
  - A template is read at most once per collector: keep the areas found, or their absence, in a map by depot path. Before parsing a template, search its bytes for the ASCII text `CR4InteriorAreaComponent` and skip it when the text is absent; Velen and Novigrad place 2,631 distinct templates and one of them holds an interior.
  - `layerHash` is `contentHash` of the layer's bytes, computed once per layer that has a source. `sources()` returns the sources in the order they were found.
  - `interiorTextures` maps a picture name to its texture: every entry whose path matches `/(^|\/)gameplay\/gui_new\/interiors\/[^/]+\.png$/`, keyed by the file name without `.png`, lower-cased. The first entry with a name wins. On build `5.0.0.1145604` the map has 1,025 entries, all of format 8 or 253 with one mip and one slice, which `TextureCache.decode` reads.
  - `buildInteriors` is the stage:
    1. `readMapSettings(context.game, region)`. Without settings, or with an `interiorTextureSize` of 0, it adds the unresolved row `{ kind: "interior-scale", reference: region.gameWorld, reason: "no map settings; interiors not extracted" }` and returns `undefined`.
    2. Metres per pixel is `worldSize / tileCount / interiorTextureSize`: 0.125 for the fixture, 8625 / 46 / 2048 = 0.091552734375 for Velen and Novigrad.
    3. For each name of `textureNames(sources)` that `interiorTextures` knows, looked up lower-cased: decode the texture, encode it with `sharp(rgba, { raw: { width, height, channels: 4 } }).webp({ lossless: true }).toBuffer()` and write it to `<regionDir>/floors.tmp/<name>.webp`, with `<name>` lower-cased. A name that does not match `/^[a-z0-9_-]+$/` after lower-casing is treated as unknown. When all are written the directory is renamed to `<regionDir>/floors-<hash>`, with `<hash>` the `directoryHash` of the members `{ path: "<name>.webp", hash: contentHash(bytes) }`. A `floors.tmp` left by an earlier failed run is removed first. With no picture, no directory is left. Keep only the size and the hash of each picture in memory, not its bytes.
    4. `buildInteriorIndex` with `imageOf` returning `{ path: "floors-<hash>/<name>.webp", width, height }` for a written picture.
    5. Write the index as `interiors.<hash>.json` with `writeHashed` and `stableJson`, encoded through `Schema.encodeSync(InteriorIndex)`.
    6. Coverage, below.
  - Coverage rows the stage adds:

    | Row | Content |
    |---|---|
    | `source`, family `interiors`, with the region | `found` the number of floors, `emitted` those with a picture, `skipped` the non-zero counts of `missing-texture` and `no-texture-name` |
    | `source`, family `interior-entrances`, with the region | `found` the number of features of pin type `Entrance`, `emitted` those with at least one link, `skipped` the rest as `farther-than-15-m` when not zero |
    | `unresolved`, kind `interior-duplicate-guid`, one per group of `duplicates` | `reference` the GUID, `reason` `shared by <n> entities` |
    | `unresolved`, kind `interior-texture`, one per distinct unknown picture name | `reference` the name, `reason` `not in the texture cache; floors: <n>` |
    | `unresolved`, kind `interior-scale`, one per region that has floors of kind `component` | `reference` the game world, `reason` `<n> floors of plain entities are placed at this world's scale; a picture drawn for another scale does not fit its footprint` |

- Modifies `tools/extract/run.ts`. In the region loop of `extractOpened(game, textures, out, detailRegions)`, for a region named in `detailRegions`, after the tile stage and before the manifest is written. `features` is the array the features stage returned, and the stage is called directly, as Plan 03 calls the tile stage:

  ```ts
  let interiors: RegionInteriors | undefined
  if (detailRegions.includes(region.id)) {
    const collector = createInteriorCollector(game)
    scanLayers(game, region.worldDirs, [collector.visitor])
    interiors = await buildInteriors(context, region, regionDir, collector.sources(), features)
  }
  ```

  The manifest's `files.interiors` is `interiors.file` when the stage returned a value; otherwise, and for a region not in `detailRegions`, the key is absent. Plan 05 adds its visitor to the same `scanLayers` call. After the region loop, when at least one region is in `detailRegions`, add one row `{ family: "interior-textures", found, emitted, skipped }`: `found` is the size of `interiorTextures(context.textures)`, `emitted` the number of distinct picture names written over all regions, and the difference, when not zero, is skipped as `not-used-by-an-extracted-region`. Plan 02's report already expects 1,025 for this family on the real build.

- Modifies `tools/fixtures/pins.ts`: four records are appended to the base pin file, so the entrance rule has pins to work on. Each has `entityName`, the same string as its only tag, `entityType` `Entrance` and `entityPosition`:

  | Record | `entityName` | `entityPosition` | What it is for |
  |---|---|---|---|
  | 3 | `fixture_cave_mouth` | −108, −100, 0 | Inside the cave |
  | 4 | `fixture_cave_back` | −80, −74, 13 | 6 m north of the cave and 8 m above it: 10 m away |
  | 5 | `fixture_house_door` | −100, −152, 21 | Inside both house outlines, in the lower floor's height range |
  | 6 | `fixture_far_door` | −60, −190, 0 | 70 m from the nearest interior |

- Produces, from `tools/fixtures/interiors.ts`:

  ```ts
  export interface FixtureRoom {
    readonly guid: string
    readonly texture: string
    readonly box: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number; readonly minZ: number; readonly maxZ: number }
    readonly tags?: ReadonlyArray<string>
  }
  export function roomEntity(room: FixtureRoom): FixtureEntity
  export function flatPicture(name: string, width: number, height: number, colour: readonly [number, number, number]): TextureFixture
  export const interiorsPart: FixturePart
  ```

  - `roomEntity` is a one-floor interior of the entity kind, for this fixture and for Plan 05's: a `CR4InteriorAreaEntity` at the centre of the box and at `minZ`, with the `texture`, and one area named `InteriorTrigger` with the GUID `F0000000-00000000-00000000-000000FF`, the unit square as `localPoints`, the four corners of the box at `minZ` as `worldPoints` (south-west, south-east, north-east, north-west) and the box as `boundingBox`.
  - `flatPicture` is the texture `gameplay/gui_new/interiors/<name>.png`, format 8, every pixel the colour and opaque, except the 4 × 4 block in the top-left corner, which is transparent black. The sides are multiples of 4 and each colour channel is 0 or 255, as the texture writer requires.
  - `interiorsPart` has no strings in this task. Its resources are all in `startup.bundle` with compression 1; a new bundle would change the bundle list other tests compare.

The fixture's interiors. `SQUARE` is the unit square `(−0.5, −0.5, 0)`, `(0.5, −0.5, 0)`, `(0.5, 0.5, 0)`, `(−0.5, 0.5, 0)`. Every number is exact in 32 bits.

| Resource | Content |
|---|---|
| `fixtures/buildings/hut_interior.w2ent` | `writeTemplate` of one area: name `hut_floor`, GUID `E0000000-00000000-00000000-00000001`, transform position (1, 0, 0) and scale (8, 6, 1), `localPoints` `SQUARE`, `height` 3, `texture` `fixture_hut`, and, as a cooked template has them, `worldPoints` (−3, −3, 0), (5, −3, 0), (5, 3, 0), (−3, 3, 0) with the `boundingBox` (−3, −3, 0) to (5, 3, 3). These are in template space and must not reach the index |
| `levels/fixture_land/town/huts.w2l` | `writeLayer` of two entities of class `CEntity` with `template` the path above: GUID `A0000000-00000000-00000000-00000001` at (−180, −80, 10); GUID `A0000000-00000000-00000000-00000002` at (−140, −80, 12) with yaw 90 |
| `levels/fixture_land/town/house.w2l` | `writeLayer` of one `CEntity`, GUID `B0000000-00000000-00000000-00000001`, tag `fixture_house`, at (−100, −150, 20) with yaw 60, with two areas, the upper one first. Area `floor_2`: GUID `E0000000-00000000-00000000-00000003`, transform position (0, 0, 3) and yaw 30, `texture` `fixture_house_2`, `worldPoints` the rectangle −104 to −96 by −154 to −146 at Z 23, `boundingBox` Z 23 to 26. Area `floor_1`: GUID `E0000000-00000000-00000000-00000002`, transform yaw 30, `texture` `fixture_house_1`, `worldPoints` the rectangle −103 to −97 by −153 to −147 at Z 20, `boundingBox` Z 20 to 22.75. Both have `localPoints` `SQUARE`; rectangles start south-west and go counter-clockwise |
| `levels/fixture_land/caves/cave.w2l` | `writeLayer` of two entities. First a `CR4InteriorAreaEntity`, GUID `C0000000-00000000-00000000-00000001`, tag `fixture_cave`, at (−80, −100, −5) with yaw 90 and scale (20, 30, 5), `texture` `fixture_cave`; its area `InteriorTrigger` has the GUID `F0000000-00000000-00000000-000000FF`, transform scale (2, 2, 2), `height` 1, `localPoints` `SQUARE`, `worldPoints` (−50, −120, −5), (−50, −80, −5), (−110, −80, −5), (−110, −120, −5) and `boundingBox` (−110, −120, −5) to (−50, −80, 5). Then `roomEntity({ guid: "D0000000-00000000-00000000-00000001", texture: "fixture_missing", box: { minX: -190, minY: -190, maxX: -170, maxY: -170, minZ: 0, maxZ: 4 } })`, which has no picture |

Chunk numbers follow from `writeLayer`: in `cave.w2l` the cave is chunk 1, its area 2, the room 3, its area 4; in `house.w2l` the house is 1, `floor_2` is 2, `floor_1` is 3; in `huts.w2l` the huts are 1 and 2; in the template the area is chunk 2.

Pictures, with `flatPicture`: `fixture_hut` 64 × 48 red (255, 0, 0); `fixture_house_1` 48 × 48 green (0, 255, 0); `fixture_house_2` 64 × 64 blue (0, 0, 255); `fixture_cave` 480 × 320 white. At 0.125 m per pixel each picture is exactly as large as its floor.

- [ ] **Step 1: Write the failing test `tests/extraction/interiors.test.ts`**

```ts
import { existsSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { Schema } from "effect"
import sharp from "sharp"
import { expect, test } from "vitest"
import { InteriorIndex } from "../../src/data/schema.ts"
import { isMapped, worldToFloor } from "../../src/interiors/model.ts"
import { openGame } from "../../tools/extract/game.ts"
import { createInteriorCollector, interiorTextures } from "../../tools/extract/interiors.ts"
import { scanLayers } from "../../tools/extract/layers.ts"
import { runExtract } from "../../tools/extract/run.ts"
import { openTextureCache } from "../../tools/extract/textures.ts"
import { emptyDir, fixtureGame, loadAtlas, readJson } from "./helpers.ts"

const HUT_A = "A0000000-00000000-00000000-00000001"
const HUT_B = "A0000000-00000000-00000000-00000002"
const HOUSE = "B0000000-00000000-00000000-00000001"
const CAVE = "C0000000-00000000-00000000-00000001"
const LOST = "D0000000-00000000-00000000-00000001"
const HUT_FLOOR = "E0000000-00000000-00000000-00000001"
const HOUSE_FLOOR_1 = "E0000000-00000000-00000000-00000002"
const HOUSE_FLOOR_2 = "E0000000-00000000-00000000-00000003"
const TRIGGER = "F0000000-00000000-00000000-000000FF"
const HUTS = "levels/fixture_land/town/huts.w2l"
const HOUSES = "levels/fixture_land/town/house.w2l"
const CAVES = "levels/fixture_land/caves/cave.w2l"

const round = (value: number): number => Math.round(value * 1e6) / 1e6 + 0
const gameRoot = fixtureGame()

const run = async (detailRegions: ReadonlyArray<string>) => {
  const out = emptyDir()
  await runExtract({ gameRoot, out, detailRegions })
  const { atlas, manifest, coverage } = loadAtlas(out)
  const regionDir = dirname(join(out, atlas.regions[0]!.manifest))
  return { regionDir, manifest, coverage }
}
const detail = await run(["fixture-land"])
const index = Schema.decodeUnknownSync(InteriorIndex)(readJson(join(detail.regionDir, detail.manifest.files.interiors ?? "missing")))
const floors = index.interiors.flatMap((interior) => interior.floors)
const floor = (id: string) => {
  const found = floors.find((candidate) => candidate.id === id)
  if (found === undefined || !isMapped(found)) throw new Error(`no mapped floor ${id}`)
  return found
}
const pixelsOf = async (path: string) => {
  const { data, info } = await sharp(join(detail.regionDir, path)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const at = (x: number, y: number): Array<number> => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)]
  return { size: [info.width, info.height, info.channels], at }
}

test("the collector finds the five interiors, two of them through one template that is read once", () => {
  const game = openGame(gameRoot)
  const collector = createInteriorCollector(game)
  expect(scanLayers(game, ["fixture_land"], [collector.visitor])).toBe(3)
  const sources = collector.sources()
  expect(sources.map((source) => [source.entity.layer, source.entity.chunk, source.entity.guid, source.fromTemplate, source.areas.map((area) => area.index)])).toEqual([
    [CAVES, 1, CAVE, false, [2]],
    [CAVES, 3, LOST, false, [4]],
    [HOUSES, 1, HOUSE, false, [2, 3]],
    [HUTS, 1, HUT_A, true, [2]],
    [HUTS, 2, HUT_B, true, [2]],
  ])
  expect(sources[3]!.areas[0]).toBe(sources[4]!.areas[0])
  expect(sources.every((source) => /^[0-9a-f]{16}$/.test(source.layerHash))).toBe(true)
  expect(sources[0]!.layerHash).toBe(sources[1]!.layerHash)
  const textures = openTextureCache(game.textureCache)
  expect([...interiorTextures(textures).keys()].toSorted()).toEqual(["fixture_cave", "fixture_house_1", "fixture_house_2", "fixture_hut"])
  textures.close()
  game.close()
})

test("the run writes the fixture's interiors with their floors and entrances", () => {
  expect(detail.manifest.files.interiors).toMatch(/^interiors\.[0-9a-f]{16}\.json$/)
  expect(index.region).toBe("fixture-land")
  expect(index.interiors.map((interior) => [interior.id, interior.kind, interior.evidence.footprint, interior.source.depotPath, interior.source.recordIndex])).toEqual([
    [HUT_A, "component", "computed", HUTS, 1],
    [HUT_B, "component", "computed", HUTS, 2],
    [HOUSE, "component", "stored", HOUSES, 1],
    [CAVE, "entity", "stored", CAVES, 1],
    [LOST, "entity", "stored", CAVES, 3],
  ])
  expect(floors.map((each) => [each.id, each.name, each.image?.width, each.image?.height, each.minZ, each.maxZ, round(each.centre.x), round(each.centre.y), round(each.yaw), each.metresPerPixel])).toEqual([
    [`${HUT_A}.${HUT_FLOOR}`, "fixture_hut", 64, 48, 10, 13, -179, -80, 0, 0.125],
    [`${HUT_B}.${HUT_FLOOR}`, "fixture_hut", 64, 48, 12, 15, -140, -79, 90, 0.125],
    [`${HOUSE}.${HOUSE_FLOOR_1}`, "fixture_house_1", 48, 48, 20, 22.75, -100, -150, 90, 0.125],
    [`${HOUSE}.${HOUSE_FLOOR_2}`, "fixture_house_2", 64, 64, 23, 26, -100, -150, 90, 0.125],
    [`${CAVE}.${TRIGGER}`, "fixture_cave", 480, 320, -5, 5, -80, -100, 0, 0.125],
    [`${LOST}.${TRIGGER}`, "fixture_missing", undefined, undefined, 0, 4, -180, -180, 0, 0.125],
  ])
  expect(index.interiors.flatMap((interior) => interior.entrances.map((entrance) => [entrance.featureId, entrance.floorId, entrance.link, entrance.distance]))).toEqual([
    ["fixture-land/Entrance/fixture_house_door", `${HOUSE}.${HOUSE_FLOOR_1}`, "inside", 0],
    ["fixture-land/Entrance/fixture_cave_back", `${CAVE}.${TRIGGER}`, "nearest", 10],
    ["fixture-land/Entrance/fixture_cave_mouth", `${CAVE}.${TRIGGER}`, "inside", 0],
  ])
  const mouth = worldToFloor(floor(`${CAVE}.${TRIGGER}`), { x: -108, y: -100 })
  expect([round(mouth.u), round(mouth.v)]).toEqual([16, 160])
})

test("floor pictures are lossless WebP files in one hashed folder, one per picture name", async () => {
  const folders = readdirSync(detail.regionDir).filter((name) => name.startsWith("floors"))
  expect(folders).toHaveLength(1)
  expect(folders[0]).toMatch(/^floors-[0-9a-f]{16}$/)
  expect(readdirSync(join(detail.regionDir, folders[0]!)).toSorted()).toEqual(["fixture_cave.webp", "fixture_house_1.webp", "fixture_house_2.webp", "fixture_hut.webp"])
  expect(floor(`${HUT_A}.${HUT_FLOOR}`).image.path).toBe(`${folders[0]}/fixture_hut.webp`)
  expect(floor(`${HUT_B}.${HUT_FLOOR}`).image.path).toBe(`${folders[0]}/fixture_hut.webp`)
  const cave = await pixelsOf(floor(`${CAVE}.${TRIGGER}`).image.path)
  expect(cave.size).toEqual([480, 320, 4])
  expect([cave.at(0, 0), cave.at(3, 3), cave.at(4, 4), cave.at(240, 160)]).toEqual([
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [255, 255, 255, 255],
    [255, 255, 255, 255],
  ])
  const hut = await pixelsOf(floor(`${HUT_A}.${HUT_FLOOR}`).image.path)
  expect([hut.size, hut.at(32, 24)]).toEqual([
    [64, 48, 4],
    [255, 0, 0, 255],
  ])
})

test("the coverage report counts floors, entrances and pictures, and names what is missing", () => {
  expect(detail.coverage.sources.filter((row) => row.family.startsWith("interior"))).toEqual([
    { family: "interior-entrances", found: 4, emitted: 3, skipped: [{ reason: "farther-than-15-m", count: 1 }] },
    { family: "interior-entrances", region: "fixture-land", found: 4, emitted: 3, skipped: [{ reason: "farther-than-15-m", count: 1 }] },
    { family: "interior-textures", found: 4, emitted: 4, skipped: [] },
    { family: "interiors", found: 6, emitted: 5, skipped: [{ reason: "missing-texture", count: 1 }] },
    { family: "interiors", region: "fixture-land", found: 6, emitted: 5, skipped: [{ reason: "missing-texture", count: 1 }] },
  ])
  expect(detail.coverage.unresolved.filter((row) => row.kind.startsWith("interior"))).toEqual([
    { kind: "interior-scale", reference: "fixture_land", reason: "4 floors of plain entities are placed at this world's scale; a picture drawn for another scale does not fit its footprint" },
    { kind: "interior-texture", reference: "fixture_missing", reason: "not in the texture cache; floors: 1" },
  ])
})

test("a region that is not a detail region gets no interiors", async () => {
  const plain = await run([])
  expect("interiors" in plain.manifest.files).toBe(false)
  expect(readdirSync(plain.regionDir).filter((name) => name.startsWith("floors") || name.startsWith("interiors"))).toEqual([])
  expect(existsSync(join(plain.regionDir, plain.manifest.files.features))).toBe(true)
  expect(plain.coverage.sources.filter((row) => row.family.startsWith("interior"))).toEqual([])
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test tests/extraction/interiors.test.ts`
Expected: FAIL, `tools/extract/interiors.ts` has no export named `createInteriorCollector`.

- [ ] **Step 3: Write the fixture**

Add the four records to `tools/fixtures/pins.ts`. Write `tools/fixtures/interiors.ts` from the tables above, with `writeLayer` and `writeTemplate` of Task 2, and add `interiorsPart` to `FIXTURE_PARTS` in `tools/fixtures/build.ts`.

- [ ] **Step 4: Write the collector, `interiorTextures` and `buildInteriors`, and call the stage from `tools/extract/run.ts`**

Import `ExtractContext` with `import type`, as the features stage does.

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test tests/extraction/interiors.test.ts`
Expected: 5 tests pass.

- [ ] **Step 6: Update the earlier tests that compare whole values**

Run: `pnpm test --project unit`
Expected: the tests in this table fail, and only they. Change exactly these lines and loosen nothing else.

| File, test | Change |
|---|---|
| `tests/extraction/run.test.ts`, "the output is atlas.json, the marker and hashed files under data" | Leave the paths that contain `/floors-` out of the compared list and out of the hash-in-name check, as Plan 03 did for `/tiles/`; the marker `data/.atlas-export` stays in the list and out of the hash check. The list gains `"data/regions/fixture-land/interiors.<hash>.json"`, after the features file |
| `tests/extraction/run.test.ts`, "the region manifest has the map's bounds and both layers" | `files` is `{ features: expect.stringMatching(/^features\.[0-9a-f]{16}\.json$/), interiors: expect.stringMatching(/^interiors\.[0-9a-f]{16}\.json$/) }` |
| `tests/extraction/run.test.ts`, "the two same-named pins become ~1 and ~2 with different sources and one collision entry" | The list of feature IDs gains, after the `ArmorRepairTable` entry: `"fixture-land/Entrance/fixture_cave_back"`, `"fixture-land/Entrance/fixture_cave_mouth"`, `"fixture-land/Entrance/fixture_far_door"`, `"fixture-land/Entrance/fixture_house_door"` |
| `tests/extraction/run.test.ts`, "a tag with a space and capitals is escaped in the ID and exact in sourceTag" | Compare `data.coverage.unresolved.filter((row) => row.kind === "pin-custom-name")` with the same one row |
| `tests/extraction/run.test.ts`, "the coverage report counts every family" | `pin-types` is found 4, emitted 4. Both `pins` rows are found 8, emitted 8 |
| `tests/extraction/features.test.ts`, "the stage uses a custom name that the English table has" | The list of tags and names gains, after `["Repair Table", "2147483700"]`: `["fixture_cave_back", undefined]`, `["fixture_cave_mouth", undefined]`, `["fixture_far_door", undefined]`, `["fixture_house_door", undefined]`. Both `pins` rows are found 8, emitted 8 |

Plan 02's "a second run is byte-identical" stays as it is and now also covers the interior index and the pictures.

Run: `pnpm test --project unit && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

Run: `pnpm run data:fixtures && ls public/data/regions/fixture-land`
Expected: the listing has `interiors.<hash>.json` and one `floors-<hash>` directory beside the features file, the manifest and `tiles`. `data:fixtures` still ends with the `note:` line on stderr after its success line, because the fixture build `0.0.0.1` has no measured counts.

- [ ] **Step 7: Check Velen and Novigrad in `tests/extraction/real-game.test.ts`**

In "the whole pipeline, twice", raise the timeout to `2_400_000`: each run now also reads 15,871 layers. Compare `coverage.unresolved.filter((row) => row.kind === "pin-custom-name")` with the same three rows as before. Then add, at the end of the test, with `InteriorIndex` and `RegionManifest` imported from the schema, `isMapped` and `worldToFloor` from `src/interiors/model.ts`, `readJson` added to the import from `./helpers.ts`, and `import { dirname, join } from "node:path"` (the file has no `node:path` import yet):

```ts
  expect(coverage.sources.filter((row) => row.family.startsWith("interior"))).toEqual([
    { family: "interior-entrances", found: 29, emitted: 28, skipped: [{ reason: "farther-than-15-m", count: 1 }] },
    { family: "interior-entrances", region: "velen-novigrad", found: 29, emitted: 28, skipped: [{ reason: "farther-than-15-m", count: 1 }] },
    { family: "interior-textures", found: 1025, emitted: 413, expected: 1025, skipped: [{ reason: "not-used-by-an-extracted-region", count: 612 }] },
    { family: "interiors", found: 1036, emitted: 926, skipped: [{ reason: "missing-texture", count: 100 }, { reason: "no-texture-name", count: 10 }] },
    { family: "interiors", region: "velen-novigrad", found: 1036, emitted: 926, skipped: [{ reason: "missing-texture", count: 100 }, { reason: "no-texture-name", count: 10 }] },
  ])
  const kinds = coverage.unresolved.map((row) => row.kind)
  expect(["interior-duplicate-guid", "interior-scale", "interior-texture"].map((kind) => kinds.filter((each) => each === kind).length)).toEqual([1, 1, 26])

  const velen = entry.regions.find((region) => region.id === "velen-novigrad")!
  const regionDir = dirname(join(first, velen.manifest))
  const manifest = Schema.decodeUnknownSync(RegionManifest)(readJson(join(first, velen.manifest)))
  const interiors = Schema.decodeUnknownSync(InteriorIndex)(readJson(join(regionDir, manifest.files.interiors!)))
  const allFloors = interiors.interiors.flatMap((interior) => interior.floors)
  expect([interiors.interiors.length, interiors.interiors.filter((interior) => interior.kind === "entity").length]).toEqual([797, 272])
  expect([allFloors.length, allFloors.filter(isMapped).length, new Set(allFloors.filter(isMapped).map((floor) => floor.image.path)).size]).toEqual([1036, 926, 413])

  // The Crow's Perch werewolf lair: the worked example of the data sources document.
  const lair = interiors.interiors.find((interior) => interior.id === "E58C00C1-4ACF4FBD-C97987B0-85FED6F7")!
  const [den] = lair.floors
  expect([lair.kind, lair.floors.length, den!.id, den!.name, den!.yaw, den!.metresPerPixel]).toEqual([
    "entity",
    1,
    "E58C00C1-4ACF4FBD-C97987B0-85FED6F7.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
    "novigrad_cp10_werewolf_lair",
    0,
    0.091552734375,
  ])
  expect([den!.image?.width, den!.image?.height]).toEqual([992, 992])
  expect(den!.centre.x).toBeCloseTo(-375.8627, 3)
  expect(den!.centre.y).toBeCloseTo(542.0022, 3)
  expect(den!.minZ).toBeCloseTo(-19.5133, 3)
  expect(den!.maxZ).toBeCloseTo(9.3368, 3)
  expect(lair.entrances.map((entrance) => [entrance.featureId, entrance.link, entrance.distance])).toEqual([["velen-novigrad/Entrance/cave_entrance_01", "inside", 0]])
  if (!isMapped(den!)) throw new Error("the lair has no picture")
  const tip = worldToFloor(den, lair.entrances[0]!.position)
  expect(tip.u).toBeCloseTo(397.897, 1)
  expect(tip.v).toBeCloseTo(171.151, 1)

  // One house is stored twice under one GUID: once through its template, once inline.
  const twins = interiors.interiors.filter((interior) => interior.id.startsWith("C7304414-4EE7BA0B-CE3F1FAC-2C89166D"))
  expect(twins.map((interior) => [interior.id, interior.evidence.footprint, interior.source.recordIndex])).toEqual([
    ["C7304414-4EE7BA0B-CE3F1FAC-2C89166D~1", "computed", 27],
    ["C7304414-4EE7BA0B-CE3F1FAC-2C89166D~2", "stored", 34],
  ])
  const computed = twins[0]!.floors
  expect(computed.map((floor) => [floor.name, floor.image?.width])).toEqual([
    ["poor_woodenroof_med_interior_1", 108],
    ["poor_woodenroof_med_interior_2", 140],
  ])
  expect(computed[0]!.minZ).toBeCloseTo(37.6518, 3)
  expect(computed[0]!.maxZ).toBeCloseTo(42.6189, 3)
  expect(computed[0]!.yaw).toBeCloseTo(77.752243, 4)
  expect(computed[1]!.centre.x).toBeCloseTo(1421.9694, 3)
  expect(computed[1]!.centre.y).toBeCloseTo(-166.6361, 3)
```

Run, with the game root set: `pnpm test tests/extraction/real-game.test.ts`
Expected: all its tests pass. The numbers are the data sources document's, measured with the research reader. A different number is a finding: report it with the interior or the picture name it concerns, and change neither the rule table of Task 3 nor an expected value without the reviewer's agreement.

- [ ] **Step 8: Commit**

```bash
git add tools/extract/interiors.ts tools/extract/run.ts tools/fixtures/interiors.ts tools/fixtures/build.ts tools/fixtures/pins.ts tests/extraction
git commit -m "feat: extract interiors with lossless floor pictures"
```

---

### Task 5: Categories, the legend and what the app loads

Source: [data sources](../../data-sources.md), section Pin resources, parts "Pin types", "Filter groups" and "Display names". Measured on build `5.0.0.1145604` on 2026-12-08: the pin files hold 32 pin types; 31 of their name keys resolve (`Teleport` has none), to 30 distinct strings because the two stash types share one key; the three category keys resolve; one of those 33 strings, 1084980 "Grindstone", is already shipped as the name of the pins called `Whetstone`. The strings file therefore grows from 259 to 291 entries.

**Files:**
- Create: `src/map/categories.ts`, `tools/extract/legend.ts`
- Modify: `src/data/schema.ts`, `src/data/names.ts`, `src/data/atlas-data.ts`, `tools/extract/run.ts`, `tools/fixtures/pins.ts`
- Modify, tests of earlier plans: `tests/data/schema.test.ts`, `tests/data/names.test.ts`, `tests/data/atlas-data.browser.test.tsx`, `tests/routes/region.browser.test.tsx`, `tests/extraction/run.test.ts`, `tests/extraction/fixture-game.test.ts`, `tests/extraction/real-game.test.ts`
- Test: `tests/map/categories.test.ts`, `tests/extraction/legend.test.ts`

**Interfaces:**
- Consumes: `textOf` from `src/data/names.ts` and `AtlasData`, `atlasRuntime`, `ManifestError`, `MANIFEST_IDLE` from `src/data/atlas-data.ts` (Plan 03); `ExtractContext`, `runExtract` from `tools/extract/run.ts`; `writeHashed`; `stableJson`; `InteriorIndex` from Task 3.
- Produces, from `src/map/categories.ts`, which imports nothing:

  ```ts
  export type CategoryId = "general" | "exploration" | "buffs" | "other" | "hidden"
  export const CATEGORIES: ReadonlyArray<{ readonly id: CategoryId; readonly labelKey: string | undefined }>
  export const KNOWN_PIN_TYPES: ReadonlyArray<string>
  export function categoryOf(pinType: string): CategoryId
  export function isKnownPinType(pinType: string): boolean
  export function pinTypeLabelKey(pinType: string): string
  ```

  - `CATEGORIES`, in this order: `general` with `map_category_general`, `exploration` with `map_category_exploration`, `buffs` with `map_category_buffs`, `other` and `hidden` with `undefined`.
  - The 32 known types and their categories:

    | Category | Pin types |
    |---|---|
    | `general` | RoadSign, NoticeBoard, Harbor, PlayerStash, PlayerStashDiscoverable |
    | `exploration` | TreasureHuntMappin, Entrance, BossAndTreasure, Contraband, BanditCampfire, MonsterNest, RescuingTown, DungeonCrawl, BanditCamp, SpoilsOfWar, InfestedVineyard, Plegmund, WineContract, Hideout, KnightErrant, SignalingStake |
    | `buffs` | Whetstone, ArmorRepairTable, PlaceOfPower, AlchemyTable, Bookshelf, MutagenDismantle |
    | `other` | MagicLamp, Bed, WitcherHouse |
    | `hidden` | Rift, Teleport |

  - `categoryOf` of any other string is `other`. `isKnownPinType` is true for the 32.
  - `pinTypeLabelKey`: `map_location_playerstash` for both stash types, `map_location_armor_repair_table` for ArmorRepairTable, `map_location_noticeboard` for NoticeBoard, and `map_location_` followed by the lower-cased type for every other string.

- Produces, in `src/data/schema.ts`:
  - `LegendFile`: `pinTypes: ReadonlyArray<{ pinType: string; nameStringId?: StringId }>`, `categories: ReadonlyArray<{ id: string; nameStringId?: StringId }>`. Both optional fields use `Schema.optionalKey`.
  - `AtlasEntry` gains the required field `legend: string`, the path of the legend file relative to `atlas.json`.

- Produces, from `tools/extract/legend.ts`:

  ```ts
  export function legendFor(
    pinTypes: ReadonlyArray<string>,
    useKey: (key: string) => StringId | undefined,
  ): { readonly legend: LegendFile; readonly unknown: ReadonlyArray<string> }
  export function buildLegend(context: Pick<ExtractContext, "dataDir" | "coverage" | "useKey">, pinTypes: ReadonlyArray<string>): string
  ```

  - `legendFor`: one entry per distinct pin type, sorted by code unit, with `nameStringId` when `useKey(pinTypeLabelKey(type))` returns one; then the five categories in `CATEGORIES` order, with `nameStringId` when the category has a label key and `useKey` resolves it. `unknown` is the given types for which `isKnownPinType` is false, distinct and sorted.
  - `buildLegend` calls `legendFor` with `context.useKey`, adds one unresolved row `{ kind: "pin-type", reference: <type>, reason: "not a known pin type; drawn under other" }` per unknown type, writes the legend as `legend.<hash>.json` into `context.dataDir` and returns the file name.

- Modifies `tools/extract/run.ts`: after the `pin-types` row and before the strings file is written, `const legend = buildLegend(context, <the distinct pinType values of all regions>)`. `atlas.json` gains `legend: "data/<file name>"`. Because `buildLegend` goes through `useKey`, the names it uses are in the strings file and in the `strings` row.
- Modifies `tools/fixtures/pins.ts`: `pinsPart.strings` gains 9000200 "Entrance" with key `map_location_entrance`, 9000201 "Signpost" with key `map_location_roadsign`, 9000210 "General" with key `map_category_general`, 9000211 "Exploration" with key `map_category_exploration`, 9000212 "Buffs" with key `map_category_buffs`. The fixture's other two pin types, Whetstone and ArmorRepairTable, have no name, so the fallback is exercised.

- Produces, added to `src/data/names.ts`:

  ```ts
  export function pinTypeName(pinType: string, strings: StringsFile | undefined, legend: LegendFile | undefined): string | undefined
  export function categoryName(category: CategoryId, strings: StringsFile | undefined, legend: LegendFile | undefined): string | undefined
  export function featureLabel(feature: Feature, strings: StringsFile | undefined, legend: LegendFile | undefined): string
  ```

  `featureLabel` is the feature's own name, else the name of its pin type, else its `sourceTag`. The ledger's signature took loaded values only; `undefined` is accepted so that a label can be drawn while the strings or the legend are still loading, as `textOf` and `regionName` do. `categoryName` is the game's name of a category, or `undefined` for `other`, `hidden` and a legend that is not loaded; the filter panel then uses its own catalog text.

- Produces, added to `src/data/atlas-data.ts`:
  - The service gains `readonly legend: Effect.Effect<LegendFile, ManifestError>` and `interiors(id: RegionId): Effect.Effect<InteriorIndex, ManifestError>`.
  - `legend` requests `<base>` followed by the entry's `legend`. `interiors(id)` loads the region and requests `files.interiors` against its `baseUrl`. When the manifest has no `files.interiors` it succeeds with `{ region: id, interiors: [] }` and makes no request.
  - `export const legendAtom` and `export const interiorsAtom: (id: RegionId) => …`, built like `entryAtom` and `featuresAtom`, with the same idle time.

- [ ] **Step 1: Write the failing test `tests/map/categories.test.ts`**

```ts
import { expect, test } from "vitest"
import { CATEGORIES, type CategoryId, KNOWN_PIN_TYPES, categoryOf, isKnownPinType, pinTypeLabelKey } from "../../src/map/categories.ts"

const GROUPS: Readonly<Record<CategoryId, ReadonlyArray<string>>> = {
  general: ["RoadSign", "NoticeBoard", "Harbor", "PlayerStash", "PlayerStashDiscoverable"],
  exploration: [
    "TreasureHuntMappin", "Entrance", "BossAndTreasure", "Contraband", "BanditCampfire", "MonsterNest", "RescuingTown", "DungeonCrawl",
    "BanditCamp", "SpoilsOfWar", "InfestedVineyard", "Plegmund", "WineContract", "Hideout", "KnightErrant", "SignalingStake",
  ],
  buffs: ["Whetstone", "ArmorRepairTable", "PlaceOfPower", "AlchemyTable", "Bookshelf", "MutagenDismantle"],
  other: ["MagicLamp", "Bed", "WitcherHouse"],
  hidden: ["Rift", "Teleport"],
}

test("each of the game's 32 pin types has its category", () => {
  for (const [category, types] of Object.entries(GROUPS)) {
    for (const type of types) expect([type, categoryOf(type)]).toEqual([type, category])
  }
  expect([...KNOWN_PIN_TYPES].toSorted()).toEqual(Object.values(GROUPS).flat().toSorted())
  expect(KNOWN_PIN_TYPES).toHaveLength(32)
})

test("an unknown type is drawn under other and is not known", () => {
  expect([categoryOf("Zeppelin"), isKnownPinType("Zeppelin")]).toEqual(["other", false])
  expect([categoryOf("roadsign"), isKnownPinType("roadsign")]).toEqual(["other", false])
  expect([categoryOf(""), isKnownPinType("RoadSign"), isKnownPinType("Bed")]).toEqual(["other", true, true])
})

test("the categories are in the game's menu order, with the game's label keys", () => {
  expect(CATEGORIES).toEqual([
    { id: "general", labelKey: "map_category_general" },
    { id: "exploration", labelKey: "map_category_exploration" },
    { id: "buffs", labelKey: "map_category_buffs" },
    { id: "other", labelKey: undefined },
    { id: "hidden", labelKey: undefined },
  ])
})

test("a pin type's label key follows the game's rule", () => {
  expect(["RoadSign", "BanditCampfire", "PlayerStash", "PlayerStashDiscoverable", "ArmorRepairTable", "NoticeBoard", "Zeppelin"].map(pinTypeLabelKey)).toEqual([
    "map_location_roadsign",
    "map_location_banditcampfire",
    "map_location_playerstash",
    "map_location_playerstash",
    "map_location_armor_repair_table",
    "map_location_noticeboard",
    "map_location_zeppelin",
  ])
})
```

- [ ] **Step 2: Write the failing test `tests/extraction/legend.test.ts`**

```ts
import { join } from "node:path"
import { Schema } from "effect"
import { expect, test } from "vitest"
import { AtlasEntry, LegendFile, StringId, StringsFile } from "../../src/data/schema.ts"
import { buildLegend, legendFor } from "../../tools/extract/legend.ts"
import { createCoverage } from "../../tools/extract/report.ts"
import { runExtract } from "../../tools/extract/run.ts"
import { emptyDir, fixtureGame, readJson } from "./helpers.ts"

const IDS: Readonly<Record<string, string>> = {
  map_location_entrance: "9000200",
  map_location_roadsign: "9000201",
  map_location_playerstash: "9000300",
  map_category_general: "9000210",
  map_category_exploration: "9000211",
  map_category_buffs: "9000212",
}
const asked: Array<string> = []
const useKey = (key: string): StringId | undefined => {
  asked.push(key)
  const id = IDS[key]
  return id === undefined ? undefined : Schema.decodeSync(StringId)(id)
}
const CATEGORY_ROWS = [{ id: "general", nameStringId: "9000210" }, { id: "exploration", nameStringId: "9000211" }, { id: "buffs", nameStringId: "9000212" }, { id: "other" }, { id: "hidden" }]

test("the legend lists each pin type once, sorted, with the name its key resolves to", () => {
  const { legend, unknown } = legendFor(["RoadSign", "Whetstone", "Entrance", "RoadSign", "PlayerStashDiscoverable", "PlayerStash"], useKey)
  expect(legend.pinTypes).toEqual([
    { pinType: "Entrance", nameStringId: "9000200" },
    { pinType: "PlayerStash", nameStringId: "9000300" },
    { pinType: "PlayerStashDiscoverable", nameStringId: "9000300" },
    { pinType: "RoadSign", nameStringId: "9000201" },
    { pinType: "Whetstone" },
  ])
  expect(legend.categories).toEqual(CATEGORY_ROWS)
  expect(unknown).toEqual([])
  expect(asked).toContain("map_location_whetstone")
  expect(asked.filter((key) => key.startsWith("map_category_")).toSorted()).toEqual(["map_category_buffs", "map_category_exploration", "map_category_general"])
})

test("a type the atlas does not know is written, drawn under other and reported", () => {
  const dataDir = emptyDir()
  const coverage = createCoverage()
  const name = buildLegend({ dataDir, coverage, useKey }, ["Zeppelin", "RoadSign", "Zeppelin"])
  expect(name).toMatch(/^legend\.[0-9a-f]{16}\.json$/)
  const legend = Schema.decodeUnknownSync(LegendFile)(readJson(join(dataDir, name)))
  expect(legend.pinTypes).toEqual([{ pinType: "RoadSign", nameStringId: "9000201" }, { pinType: "Zeppelin" }])
  expect(coverage.build("0.0.0.1").unresolved).toEqual([{ kind: "pin-type", reference: "Zeppelin", reason: "not a known pin type; drawn under other" }])
})

test("a run writes the legend, names it in atlas.json and ships its strings", async () => {
  const gameRoot = fixtureGame()
  const out = emptyDir()
  const entry = await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] })
  const atlas = Schema.decodeUnknownSync(AtlasEntry)(readJson(join(out, "atlas.json")))
  expect(atlas.legend).toMatch(/^data\/legend\.[0-9a-f]{16}\.json$/)
  expect(entry.legend).toBe(atlas.legend)
  const legend = Schema.decodeUnknownSync(LegendFile)(readJson(join(out, atlas.legend)))
  expect(legend).toEqual({
    pinTypes: [{ pinType: "ArmorRepairTable" }, { pinType: "Entrance", nameStringId: "9000200" }, { pinType: "RoadSign", nameStringId: "9000201" }, { pinType: "Whetstone" }],
    categories: CATEGORY_ROWS,
  })
  const strings = Schema.decodeUnknownSync(StringsFile)(readJson(join(out, atlas.locales[0]!.strings)))
  expect(strings.strings).toEqual({
    "9000000": "Fixture Land",
    "9000001": "Fixture Crossing",
    "9000200": "Entrance",
    "9000201": "Signpost",
    "9000210": "General",
    "9000211": "Exploration",
    "9000212": "Buffs",
  })
})
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm test tests/map/categories.test.ts tests/extraction/legend.test.ts`
Expected: FAIL, cannot find `../../src/map/categories.ts` and `../../tools/extract/legend.ts`.

- [ ] **Step 4: Write `src/map/categories.ts`, the schema changes, `tools/extract/legend.ts`, the call in `run.ts` and the five fixture strings**

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test tests/map/categories.test.ts tests/extraction/legend.test.ts`
Expected: 4 and 3 tests pass.

- [ ] **Step 6: Add the failing tests for the names to `tests/data/names.test.ts`**

Add `Feature` and `LegendFile` to the schema import, the three functions to the import from `names.ts`, and:

```ts
const legend = Schema.decodeSync(LegendFile)({
  pinTypes: [{ pinType: "RoadSign", nameStringId: "9000201" }, { pinType: "Whetstone" }, { pinType: "Entrance", nameStringId: "77" }],
  categories: [{ id: "general", nameStringId: "9000210" }, { id: "exploration", nameStringId: "78" }, { id: "other" }],
})
const legendStrings = Schema.decodeSync(StringsFile)({ locale: "en", strings: { "9000001": "Fixture Crossing", "9000201": "Signpost", "9000210": "General" } })
const pin = (pinType: string, tag: string, nameStringId?: string) =>
  Schema.decodeSync(Feature)({
    id: `fixture-land/${pinType}/${tag}`,
    sourceTag: tag,
    kind: "pin",
    pinType,
    position: { x: 0, y: 0, z: 0 },
    ...(nameStringId === undefined ? {} : { nameStringId }),
    expansion: "base",
    source: { bundle: "startup.bundle", depotPath: "game/hub_pins/fixture_land.w2em", recordIndex: 0, contentHash: "0123456789abcdef" },
  })

test("a feature is labelled with its own name, else its type's name, else its tag", () => {
  expect(featureLabel(pin("RoadSign", "fixture_crossing", "9000001"), legendStrings, legend)).toBe("Fixture Crossing")
  expect(featureLabel(pin("RoadSign", "unnamed_sign"), legendStrings, legend)).toBe("Signpost")
  expect(featureLabel(pin("RoadSign", "lost_name", "55"), legendStrings, legend)).toBe("Signpost")
  expect(featureLabel(pin("Whetstone", "Whetstone"), legendStrings, legend)).toBe("Whetstone")
  expect(featureLabel(pin("Entrance", "cave_door"), legendStrings, legend)).toBe("cave_door")
  expect(featureLabel(pin("Zeppelin", "zeppelin_1"), legendStrings, legend)).toBe("zeppelin_1")
})

test("while the strings or the legend are loading the label is the tag", () => {
  expect(featureLabel(pin("RoadSign", "fixture_crossing", "9000001"), undefined, legend)).toBe("fixture_crossing")
  expect(featureLabel(pin("RoadSign", "unnamed_sign"), legendStrings, undefined)).toBe("unnamed_sign")
})

test("pin types and categories have the game's name when the legend and the strings hold it", () => {
  expect([pinTypeName("RoadSign", legendStrings, legend), pinTypeName("Whetstone", legendStrings, legend), pinTypeName("Entrance", legendStrings, legend)]).toEqual(["Signpost", undefined, undefined])
  expect([categoryName("general", legendStrings, legend), categoryName("exploration", legendStrings, legend), categoryName("other", legendStrings, legend), categoryName("buffs", legendStrings, legend)]).toEqual(["General", undefined, undefined, undefined])
  expect([pinTypeName("RoadSign", undefined, legend), categoryName("general", legendStrings, undefined)]).toEqual([undefined, undefined])
})
```

- [ ] **Step 7: Add the failing tests for the data service to `tests/data/atlas-data.browser.test.tsx`**

Add `interiorsAtom` and `legendAtom` to the import from `atlas-data.ts`, and below the existing constants:

```tsx
const FIRST = "first"
const SECOND = "second"
const LEGEND_URL = "/data/legend.eeeeeeeeeeeeeeee.json"
const INTERIORS_URL = "/data/regions/fixture-land/interiors.ffffffffffffffff.json"
const LEGEND = { pinTypes: [{ pinType: "RoadSign", nameStringId: "9000201" }, { pinType: "Whetstone" }], categories: [{ id: "general" }] }
const INTERIORS = {
  region: "fixture-land",
  interiors: [
    {
      id: "C0000000-00000000-00000000-00000001",
      kind: "entity",
      tags: [],
      position: { x: -80, y: -100, z: -5 },
      expansion: "base",
      floors: [],
      entrances: [],
      source: { bundle: "startup.bundle", depotPath: "levels/fixture_land/caves/cave.w2l", recordIndex: 1, contentHash: "0123456789abcdef" },
      evidence: { placement: "entity-position", footprint: "stored", entrances: "position" },
    },
  ],
}
const WITH_INTERIORS = {
  ...ALL,
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": { ...MANIFEST, files: { ...MANIFEST.files, interiors: "interiors.ffffffffffffffff.json" } },
  [INTERIORS_URL]: INTERIORS,
}

function Legend({ label }: { label: string }) {
  const result = useAtomValue(legendAtom)
  const text = AsyncResult.isSuccess(result) ? `${label}: ${result.value.pinTypes.length} types` : `${label}: waiting`
  return <p>{text}</p>
}
function Interiors({ id }: { id: RegionId }) {
  const result = useAtomValue(interiorsAtom(id))
  const text = AsyncResult.isSuccess(result) ? `interiors: ${result.value.interiors.length} in ${result.value.region}` : "interiors: waiting"
  return <p>{text}</p>
}

test("two readers of the legend cause one request", async () => {
  const spy = serve({ ...ALL, [LEGEND_URL]: LEGEND })
  await show(
    <>
      <Legend label={FIRST} />
      <Legend label={SECOND} />
    </>,
  )
  await expect.element(page.getByText("first: 2 types")).toBeVisible()
  await expect.element(page.getByText("second: 2 types")).toBeVisible()
  expect(urls(spy)).toEqual(["/atlas.json", LEGEND_URL])
})

test("the interiors of a region come from the file its manifest names", async () => {
  const spy = serve(WITH_INTERIORS)
  await show(<Interiors id={region("fixture-land")} />)
  await expect.element(page.getByText("interiors: 1 in fixture-land")).toBeVisible()
  expect(urls(spy)).toEqual(["/atlas.json", INTERIORS_URL, "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json"])
})

test("a region without an interiors file has an empty index and causes no request for one", async () => {
  const spy = serve(ALL)
  await show(<Interiors id={region("fixture-land")} />)
  await expect.element(page.getByText("interiors: 0 in fixture-land")).toBeVisible()
  expect(urls(spy)).toEqual(["/atlas.json", "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json"])
})
```

In the same file, `ENTRY` gains `legend: "data/legend.eeeeeeeeeeeeeeee.json"`.

- [ ] **Step 8: Run the tests to verify they fail**

Run: `pnpm test tests/data/names.test.ts && pnpm test --project browser tests/data/atlas-data.browser.test.tsx`
Expected: FAIL. `names.ts` has no export named `featureLabel`, and `atlas-data.ts` has no export named `legendAtom`.

- [ ] **Step 9: Write the three name functions and the two service methods with their atoms**

- [ ] **Step 10: Update the earlier tests that compare whole values**

Run: `pnpm test`
Expected: the tests in this table fail, and only they. Change exactly these lines.

| File, test | Change |
|---|---|
| `tests/data/schema.test.ts`, "an unknown layer tag and an unknown schema version fail" | The entry literal gains `legend: "l.json"`, so the version is its only fault |
| `tests/data/names.test.ts`, the `entry` constant | Gains `legend: "l.json"` |
| `tests/routes/region.browser.test.tsx`, the `/atlas.json` value in `FILES` | Gains `legend: "data/legend.eeeeeeeeeeeeeeee.json"`. The file itself is not served; the page must work without it |
| `tests/extraction/fixture-game.test.ts`, "the fixture has an obfuscated English table and a plain second table" | The list of English strings gains `[9000200, "Entrance"]`, `[9000201, "Signpost"]`, `[9000210, "General"]`, `[9000211, "Exploration"]`, `[9000212, "Buffs"]` after the third entry. `en.keys.size` is 7 |
| `tests/extraction/run.test.ts`, "the output is atlas.json, the marker and hashed files under data" | The file list gains `"data/legend.<hash>.json"`, after the coverage file. The expected `atlas.json` gains `legend: expect.stringMatching(/^data\/legend\.[0-9a-f]{16}\.json$/)` |
| `tests/extraction/run.test.ts`, "the strings file holds only the strings a manifest refers to" | Rename it "the strings file holds only the strings a manifest or the legend refers to". The expected `strings` gain `"9000200": "Entrance"`, `"9000201": "Signpost"`, `"9000210": "General"`, `"9000211": "Exploration"`, `"9000212": "Buffs"` |
| `tests/extraction/run.test.ts`, "the coverage report counts every family" | `strings` is found 7, emitted 7 |

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: 3 + 3 new tests pass with the rest; every command exits 0.

- [ ] **Step 11: Check the real legend in `tests/extraction/real-game.test.ts`**

In "the whole pipeline, twice": the `strings` row is `{ family: "strings", found: 291, emitted: 291, skipped: [] }`, and `Object.keys(strings.strings)` has length 291. Add, with `LegendFile` imported:

```ts
  const legend = Schema.decodeUnknownSync(LegendFile)(readJson(join(first, entry.legend)))
  expect(legend.pinTypes).toHaveLength(32)
  expect(legend.pinTypes.filter((row) => row.nameStringId === undefined).map((row) => row.pinType)).toEqual(["Teleport"])
  const typeName = (pinType: string): string | undefined => {
    const id = legend.pinTypes.find((row) => row.pinType === pinType)?.nameStringId
    return id === undefined ? undefined : strings.strings[id]
  }
  expect(["RoadSign", "Whetstone", "BanditCamp", "BanditCampfire", "DungeonCrawl", "PlayerStashDiscoverable", "Entrance"].map(typeName)).toEqual([
    "Signpost",
    "Grindstone",
    "Person(s) in Distress",
    "Bandit Camp",
    "Monster Den",
    "Stash",
    "Entrance",
  ])
  expect(legend.categories.map((row) => [row.id, row.nameStringId === undefined ? undefined : strings.strings[row.nameStringId]])).toEqual([
    ["general", "General"],
    ["exploration", "Exploration"],
    ["buffs", "Buffs"],
    ["other", undefined],
    ["hidden", undefined],
  ])
  expect(coverage.unresolved.filter((row) => row.kind === "pin-type")).toEqual([])
```

Run, with the game root set: `pnpm test tests/extraction/real-game.test.ts`
Expected: all its tests pass.

- [ ] **Step 12: Commit**

```bash
git add src/map/categories.ts src/data tools/extract/legend.ts tools/extract/run.ts tools/fixtures/pins.ts tests
git commit -m "feat: add pin categories and a legend of the game's names"
```

---

### Task 6: Preferences in `localStorage`

Prototype: this test ran in Browser Mode on 2026-12-08 against these exact atom forms, with `effect` 4.2.1, `@effect/atom-react` 4.2.1 and `@effect/platform-browser` 4.2.1. One thing it showed: an atom writes its default to storage when it is first read, so a key can hold the text `null` before anything was chosen. No test may assert that a key is absent.

**Files:**
- Create: `src/state/preferences.ts`
- Test: `tests/state/preferences.browser.test.tsx`

**Interfaces:**
- Consumes: `Expansion`, `LayerKind`, `LocaleTag`, `QuestId`, `RegionId` from `src/data/schema.ts`; `DEFAULT_LOCALE` from `src/data/atlas-data.ts`.
- Produces, from `src/state/preferences.ts`:

  ```ts
  export const Filters = Schema.Struct({
    hiddenCategories: Schema.Array(Schema.String),
    hiddenExpansions: Schema.Array(Expansion),
  })
  export type Filters = typeof Filters.Type
  export const DEFAULT_FILTERS: Filters            // { hiddenCategories: ["hidden"], hiddenExpansions: [] }
  export const StoredView = Schema.Struct({
    x: Schema.Finite,
    y: Schema.Finite,
    res: Schema.Finite.check(Schema.isGreaterThan(0)),
    layer: Schema.optionalKey(LayerKind),
  })
  export type StoredView = typeof StoredView.Type

  const runtime = Atom.runtime(BrowserKeyValueStore.layerLocalStorage)
  export const filtersAtom = Atom.kvs({ runtime, key: "atlas.filters", schema: Filters, defaultValue: () => DEFAULT_FILTERS })
  export const localeAtom = Atom.kvs({ runtime, key: "atlas.locale", schema: LocaleTag, defaultValue: () => DEFAULT_LOCALE })
  export const lastViewAtom = Atom.family((region: RegionId) =>
    Atom.kvs({ runtime, key: `atlas.view.${region}`, schema: Schema.UndefinedOr(StoredView), defaultValue: () => undefined }),
  )
  export const spoilersAtom = Atom.kvs({ runtime, key: "atlas.spoilers", schema: Schema.Array(QuestId), defaultValue: (): ReadonlyArray<QuestId> => [] })
  ```

  - `Atom` is from `effect/reactivity`, `BrowserKeyValueStore` from `@effect/platform-browser`.
  - `hiddenCategories` is an array of strings, not of `CategoryId`, so a value stored by a later version with more categories still decodes. Plan 05 adds `hiddenQuestTypes` to `Filters`.
  - A stored value that is not JSON, or that does not decode, reads as the default. The atom does this itself; nothing in this file catches an error.
  - `StoredView` is Plan 03's `Camera` plus the layer that was shown. `layer` is absent for a region without artwork.
  - Nothing reads `localeAtom` or `spoilersAtom` yet: the first is for roadmap Task 6, the second for Plan 05.

- [ ] **Step 1: Write the failing test `tests/state/preferences.browser.test.tsx`**

```tsx
import { RegistryContext, useAtom, useAtomValue } from "@effect/atom-react"
import { Schema } from "effect"
import { AtomRegistry } from "effect/reactivity"
import { beforeEach, expect, test } from "vitest"
import { page } from "vitest/browser"
import { render } from "vitest-browser-react"
import { RegionId } from "../../src/data/schema.ts"
import { DEFAULT_FILTERS, filtersAtom, lastViewAtom, localeAtom, spoilersAtom } from "../../src/state/preferences.ts"

const FIXTURE = Schema.decodeSync(RegionId)("fixture-land")
const OTHER = Schema.decodeSync(RegionId)("other-land")
const HIDE_BUFFS = "hide buffs"
const MOVE = "move"

function Panel() {
  const [filters, setFilters] = useAtom(filtersAtom)
  const [view, setView] = useAtom(lastViewAtom(FIXTURE))
  const other = useAtomValue(lastViewAtom(OTHER))
  const locale = useAtomValue(localeAtom)
  const spoilers = useAtomValue(spoilersAtom)
  const lines = [
    `hidden: ${filters.hiddenCategories.join(",")} / ${filters.hiddenExpansions.join(",")}`,
    `view: ${view === undefined ? "none" : `${view.x},${view.y},${view.res},${view.layer ?? "no layer"}`}`,
    `other view: ${other === undefined ? "none" : "some"}`,
    `locale: ${locale}`,
    `spoilers: ${spoilers.length}`,
  ]
  return (
    <div>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <button onClick={() => setFilters({ ...filters, hiddenCategories: [...filters.hiddenCategories, "buffs"] })}>{HIDE_BUFFS}</button>
      <button onClick={() => setView({ x: 12.5, y: -3, res: 2, layer: "outdoor" })}>{MOVE}</button>
    </div>
  )
}
const mount = () =>
  render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <Panel />
    </RegistryContext.Provider>,
  )

beforeEach(() => {
  localStorage.clear()
})

test("the filters start at the default, and a change is stored and survives a new registry", async () => {
  const first = await mount()
  await expect.element(page.getByText("hidden: hidden /")).toBeVisible()
  expect(DEFAULT_FILTERS).toEqual({ hiddenCategories: ["hidden"], hiddenExpansions: [] })
  await page.getByRole("button", { name: HIDE_BUFFS }).click()
  await expect.element(page.getByText("hidden: hidden,buffs /")).toBeVisible()
  expect(JSON.parse(localStorage.getItem("atlas.filters") ?? "null")).toEqual({ hiddenCategories: ["hidden", "buffs"], hiddenExpansions: [] })
  await first.unmount()
  await mount()
  await expect.element(page.getByText("hidden: hidden,buffs /")).toBeVisible()
})

test("a stored value that fails its schema, or is not JSON, falls back to the default", async () => {
  localStorage.setItem("atlas.filters", JSON.stringify({ hiddenCategories: "all", hiddenExpansions: [] }))
  localStorage.setItem("atlas.view.fixture-land", "{not json")
  localStorage.setItem("atlas.locale", JSON.stringify(7))
  localStorage.setItem("atlas.spoilers", JSON.stringify({ quest: 1 }))
  await mount()
  await expect.element(page.getByText("hidden: hidden /")).toBeVisible()
  await expect.element(page.getByText("view: none")).toBeVisible()
  await expect.element(page.getByText("locale: en")).toBeVisible()
  await expect.element(page.getByText("spoilers: 0")).toBeVisible()
})

test("an expansion that does not exist makes the whole stored filter invalid", async () => {
  localStorage.setItem("atlas.filters", JSON.stringify({ hiddenCategories: ["general"], hiddenExpansions: ["thronebreaker"] }))
  await mount()
  await expect.element(page.getByText("hidden: hidden /")).toBeVisible()
})

test("the last view is kept for each region on its own", async () => {
  const first = await mount()
  await expect.element(page.getByText("view: none")).toBeVisible()
  await page.getByRole("button", { name: MOVE }).click()
  await expect.element(page.getByText("view: 12.5,-3,2,outdoor")).toBeVisible()
  await expect.element(page.getByText("other view: none")).toBeVisible()
  expect(JSON.parse(localStorage.getItem("atlas.view.fixture-land") ?? "null")).toEqual({ x: 12.5, y: -3, res: 2, layer: "outdoor" })
  await first.unmount()
  await mount()
  await expect.element(page.getByText("view: 12.5,-3,2,outdoor")).toBeVisible()
})

test("stored values with the right shape are read", async () => {
  localStorage.setItem("atlas.locale", JSON.stringify("pl"))
  localStorage.setItem("atlas.spoilers", JSON.stringify(["q1", "q2"]))
  localStorage.setItem("atlas.filters", JSON.stringify({ hiddenCategories: [], hiddenExpansions: ["blood-and-wine"] }))
  await mount()
  await expect.element(page.getByText("locale: pl")).toBeVisible()
  await expect.element(page.getByText("spoilers: 2")).toBeVisible()
  await expect.element(page.getByText("hidden: / blood-and-wine")).toBeVisible()
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test --project browser tests/state/preferences.browser.test.tsx`
Expected: FAIL, cannot find `../../src/state/preferences.ts`.

- [ ] **Step 3: Write `src/state/preferences.ts`**

Exactly the Interfaces block, with its imports.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test --project browser tests/state/preferences.browser.test.tsx`
Expected: 5 tests pass.

- [ ] **Step 5: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

```bash
git add src/state/preferences.ts tests/state/preferences.browser.test.tsx
git commit -m "feat: keep filters, locale, last view and spoilers in localStorage"
```

---

### Task 7: Draw the pins: filter, then cluster, then draw

Prototype: the browser test below ran on 2026-12-08 against a throwaway implementation of this interface with `ol` 10.11.0, with these exact positions, colours and expected groups. The OpenLayers forms it relies on: a `Cluster` source whose `geometryFunction` returns `null` leaves that feature out of every cluster; `cluster.refresh()` clusters again after the filter changed; a cluster sits at the mean position of its members; and two features fall into one cluster when both their X and their Y distance are within `distance` pixels.

**Files:**
- Create: `src/map/symbols.ts`, `src/map/filters.ts`, `src/map/features.ts`
- Test: `tests/map/filters.test.ts`, `tests/map/features.browser.test.ts`

**Interfaces:**
- Consumes: `Feature`, `FeatureId`, `Expansion` from `src/data/schema.ts`; `CategoryId`, `categoryOf` from Task 5; the type `Filters` from Task 6.
- Produces, from `src/map/symbols.ts`:

  ```ts
  export const CATEGORY_COLOURS: Readonly<Record<CategoryId, string>>
  export const MIXED_COLOUR = "#374151"
  export const SELECTED_COLOUR = "#facc15"
  export const PIN_RADIUS = 7
  export const CLUSTER_RADIUS = 10
  export function pinStyle(category: CategoryId, selected: boolean): Style
  export function clusterStyle(category: CategoryId | undefined, count: number, selected: boolean): Style
  ```

  - `CATEGORY_COLOURS`: `general` `#2563eb`, `exploration` `#b45309`, `buffs` `#15803d`, `other` `#7c3aed`, `hidden` `#6b7280`. A canvas cannot read a CSS variable, which is why the colours are here and not in the stylesheet.
  - `pinStyle`: `new Style({ image: new Circle({ radius: PIN_RADIUS, fill, stroke }) })` from `ol/style`, the fill in the category's colour, the stroke white and 2 px wide, or `SELECTED_COLOUR` and 3 px wide when `selected`.
  - `clusterStyle`: the same circle with `CLUSTER_RADIUS`, filled with the category's colour or with `MIXED_COLOUR` for `undefined`, plus `text: new Text({ text: String(count), font: "bold 11px sans-serif", fill: white })`.
  - Both return the same `Style` object for the same arguments: keep the ones made in a `Map`.

- Produces, from `src/map/filters.ts`, which imports no browser module (`Filters` is imported with `import type`):

  ```ts
  export interface FeatureCounts {
    readonly total: number
    readonly visible: number
    readonly categories: Readonly<Record<CategoryId, number>>
    readonly expansions: Readonly<Record<Expansion, number>>
  }
  export function isVisible(feature: Feature, filters: Filters): boolean
  export function countFeatures(features: ReadonlyArray<Feature>, filters: Filters): FeatureCounts
  ```

  - `isVisible`: the feature's category is not in `hiddenCategories` and its expansion is not in `hiddenExpansions`.
  - `countFeatures`: `categories[c]` counts the features of category `c` whose expansion is shown; `expansions[e]` counts the features of expansion `e` whose category is shown. So the number beside a checkbox is what ticking it would add or what unticking it would remove. `visible` counts the features for which `isVisible` holds.

- Produces, from `src/map/features.ts`:

  ```ts
  export const PIN_OVERLAY = "pins"
  export const CLUSTER_DISTANCE = 40
  export function createFeatureLayer(features: ReadonlyArray<Feature>, filters: Filters): VectorLayer<Cluster>
  export function setLayerFilters(layer: VectorLayer<Cluster>, filters: Filters): void
  export function setLayerSelection(layer: VectorLayer<Cluster>, selected: FeatureId | undefined): void
  export function clusterMembers(cluster: FeatureLike): ReadonlyArray<FeatureId>
  export function clusterExtent(cluster: FeatureLike): Extent
  ```

  - `VectorLayer` is `ol/layer/Vector`, `Cluster` is `ol/source/Cluster`, `FeatureLike` is a type export of `ol/Feature`, `Extent` of `ol/extent`.
  - `createFeatureLayer` makes one OpenLayers point feature per atlas feature, at `[position.x, position.y]`, with the feature's ID as its ID, in a `VectorSource`; a `Cluster` over it with `distance: CLUSTER_DISTANCE`; and a `VectorLayer` over the cluster with `zIndex: 20` and the property `overlay` set to `PIN_OVERLAY`. Other code finds the pin layer by that property, never by a reference.
  - The cluster's `geometryFunction` returns the point when the feature `isVisible` under the layer's current filters or is the selected feature, and `null` otherwise. That is the whole filter: nothing hidden reaches a cluster, and a cluster's count is its visible members.
  - The style of a cluster with one member is `pinStyle`; with more, `clusterStyle` with the members' category when they share one, else `undefined`, and the member count. `selected` is true when the selected feature is among the members.
  - `setLayerFilters` and `setLayerSelection` store the new value and call `refresh()` on the cluster source. The current filters and selection live in one object the layer holds; they are not React state.
  - `clusterMembers` returns the IDs of a cluster feature's members in source order, each made with `Schema.decodeUnknownSync(FeatureId)`; for anything that is not a cluster feature it returns an empty list. `clusterExtent` is `boundingExtent` of the members' coordinates.

- [ ] **Step 1: Write the failing test `tests/map/filters.test.ts`**

```ts
import { Schema } from "effect"
import { expect, test } from "vitest"
import { Feature } from "../../src/data/schema.ts"
import { countFeatures, isVisible } from "../../src/map/filters.ts"
import type { Filters } from "../../src/state/preferences.ts"

const feature = (tag: string, pinType: string, expansion: Feature["expansion"] = "base"): Feature =>
  Schema.decodeSync(Feature)({
    id: `fixture-land/${pinType}/${tag}`,
    sourceTag: tag,
    kind: "pin",
    pinType,
    position: { x: 0, y: 0, z: 0 },
    expansion,
    source: { bundle: "startup.bundle", depotPath: "game/hub_pins/fixture_land.w2em", recordIndex: 0, contentHash: "0123456789abcdef" },
  })
const FEATURES = [
  feature("a", "RoadSign"),
  feature("b", "Harbor"),
  feature("c", "Whetstone"),
  feature("d", "RoadSign"),
  feature("e", "Rift"),
  feature("f", "Entrance", "hearts-of-stone"),
]
const DEFAULT: Filters = { hiddenCategories: ["hidden"], hiddenExpansions: [] }

test("a feature is visible unless its category or its expansion is hidden", () => {
  const [a, , , , e, f] = FEATURES
  expect([isVisible(a!, DEFAULT), isVisible(e!, DEFAULT), isVisible(f!, DEFAULT)]).toEqual([true, false, true])
  expect(isVisible(f!, { hiddenCategories: [], hiddenExpansions: ["hearts-of-stone"] })).toBe(false)
  expect(isVisible(f!, { hiddenCategories: ["exploration"], hiddenExpansions: [] })).toBe(false)
  expect(isVisible(e!, { hiddenCategories: [], hiddenExpansions: [] })).toBe(true)
  expect(isVisible(a!, { hiddenCategories: ["a category of a later version"], hiddenExpansions: [] })).toBe(true)
})

test("with the default filters the hidden category is counted but not visible", () => {
  expect(countFeatures(FEATURES, DEFAULT)).toEqual({
    total: 6,
    visible: 5,
    categories: { general: 3, exploration: 1, buffs: 1, other: 0, hidden: 1 },
    expansions: { base: 4, "hearts-of-stone": 1, "blood-and-wine": 0 },
  })
})

test("hiding an expansion changes the category counts, and hiding a category the expansion counts", () => {
  expect(countFeatures(FEATURES, { hiddenCategories: ["hidden"], hiddenExpansions: ["hearts-of-stone"] })).toEqual({
    total: 6,
    visible: 4,
    categories: { general: 3, exploration: 0, buffs: 1, other: 0, hidden: 1 },
    expansions: { base: 4, "hearts-of-stone": 1, "blood-and-wine": 0 },
  })
  expect(countFeatures(FEATURES, { hiddenCategories: ["hidden", "general"], hiddenExpansions: [] })).toEqual({
    total: 6,
    visible: 2,
    categories: { general: 3, exploration: 1, buffs: 1, other: 0, hidden: 1 },
    expansions: { base: 1, "hearts-of-stone": 1, "blood-and-wine": 0 },
  })
})

test("an unknown pin type counts as other, and no features give zeros", () => {
  expect(countFeatures([feature("z", "Zeppelin", "blood-and-wine")], DEFAULT)).toEqual({
    total: 1,
    visible: 1,
    categories: { general: 0, exploration: 0, buffs: 0, other: 1, hidden: 0 },
    expansions: { base: 0, "hearts-of-stone": 0, "blood-and-wine": 1 },
  })
  expect(countFeatures([], DEFAULT).visible).toBe(0)
})
```

- [ ] **Step 2: Write the failing test `tests/map/features.browser.test.ts`**

```ts
import { Schema } from "effect"
import OlMap from "ol/Map"
import View from "ol/View"
import type VectorLayer from "ol/layer/Vector"
import { Projection } from "ol/proj"
import type Cluster from "ol/source/Cluster"
import { afterEach, expect, test } from "vitest"
import { Feature, FeatureId } from "../../src/data/schema.ts"
import { CLUSTER_DISTANCE, PIN_OVERLAY, clusterExtent, clusterMembers, createFeatureLayer, setLayerFilters, setLayerSelection } from "../../src/map/features.ts"
import { CATEGORY_COLOURS, MIXED_COLOUR, SELECTED_COLOUR } from "../../src/map/symbols.ts"
import type { Filters } from "../../src/state/preferences.ts"

const feature = (tag: string, pinType: string, x: number, y: number, expansion: Feature["expansion"] = "base"): Feature =>
  Schema.decodeSync(Feature)({
    id: `fixture-land/${pinType}/${tag}`,
    sourceTag: tag,
    kind: "pin",
    pinType,
    position: { x, y, z: 0 },
    expansion,
    source: { bundle: "startup.bundle", depotPath: "game/hub_pins/fixture_land.w2em", recordIndex: 0, contentHash: "0123456789abcdef" },
  })
const FEATURES = [
  feature("a", "RoadSign", 0, 0),
  feature("b", "Harbor", 30, 0),
  feature("c", "Whetstone", 100, 100),
  feature("d", "RoadSign", 102, 100),
  feature("e", "Rift", -100, 100),
  feature("f", "Entrance", -100, -100, "hearts-of-stone"),
]
const DEFAULT: Filters = { hiddenCategories: ["hidden"], hiddenExpansions: [] }
const rgb = (hex: string): Array<number> => [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16))

const mounted: Array<{ map: OlMap; target: HTMLElement }> = []
afterEach(() => {
  for (const { map, target } of mounted.splice(0)) {
    map.setTarget(undefined)
    target.remove()
  }
})
const settled = (map: OlMap): Promise<void> => new Promise((resolve) => map.once("rendercomplete", () => resolve()))
const mount = async (filters: Filters = DEFAULT) => {
  const target = document.createElement("div")
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0"
  document.body.append(target)
  const layer = createFeatureLayer(FEATURES, filters)
  const view = new View({ projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }), center: [0, 0], resolution: 1 })
  const map = new OlMap({ target, view, controls: [], layers: [layer] })
  mounted.push({ map, target })
  await settled(map)
  const redraw = async (change: () => void): Promise<void> => {
    change()
    await settled(map)
  }
  /** The colour drawn `right` pixels to the right of a world position. */
  const colourAt = (x: number, y: number, right: number): Array<number> => {
    const canvas = target.querySelector("canvas")!
    const ratio = canvas.width / 400
    const [px, py] = map.getPixelFromCoordinate([x, y])
    return [...canvas.getContext("2d")!.getImageData(Math.round((px! + right) * ratio), Math.round(py! * ratio), 1, 1).data].slice(0, 3)
  }
  return { layer, redraw, colourAt }
}
/** The clusters as strings of their members' tags, such as "ab". */
const groups = (layer: VectorLayer<Cluster>): Array<string> =>
  layer
    .getSource()!
    .getFeatures()
    .map((cluster) =>
      clusterMembers(cluster)
        .map((id) => id.split("/").at(-1))
        .join(""),
    )
    .sort()

test("filters are applied before clustering", async () => {
  const { layer, redraw } = await mount()
  expect(groups(layer)).toEqual(["ab", "cd", "f"])
  await redraw(() => setLayerFilters(layer, { hiddenCategories: ["hidden", "general"], hiddenExpansions: [] }))
  expect(groups(layer)).toEqual(["c", "f"])
  await redraw(() => setLayerFilters(layer, { hiddenCategories: ["hidden"], hiddenExpansions: ["hearts-of-stone"] }))
  expect(groups(layer)).toEqual(["ab", "cd"])
  await redraw(() => setLayerFilters(layer, { hiddenCategories: [], hiddenExpansions: [] }))
  expect(groups(layer)).toEqual(["ab", "cd", "e", "f"])
})

test("a cluster of one category has its colour, a mixed cluster the neutral one, a single pin its own", async () => {
  const { layer, redraw, colourAt } = await mount()
  expect(colourAt(15, 0, 6)).toEqual(rgb(CATEGORY_COLOURS.general))
  expect(colourAt(101, 100, 6)).toEqual(rgb(MIXED_COLOUR))
  expect(colourAt(-100, -100, 3)).toEqual(rgb(CATEGORY_COLOURS.exploration))
  await redraw(() => setLayerFilters(layer, { hiddenCategories: ["hidden", "general"], hiddenExpansions: [] }))
  expect(colourAt(100, 100, 3)).toEqual(rgb(CATEGORY_COLOURS.buffs))
  expect(colourAt(15, 0, 6)).toEqual([0, 0, 0])
})

test("the selected feature stays drawn when its category is hidden, with a ring", async () => {
  const { layer, redraw, colourAt } = await mount()
  expect(colourAt(-100, 100, 3)).toEqual([0, 0, 0])
  await redraw(() => setLayerSelection(layer, Schema.decodeSync(FeatureId)("fixture-land/Rift/e")))
  expect(groups(layer)).toEqual(["ab", "cd", "e", "f"])
  expect(colourAt(-100, 100, 3)).toEqual(rgb(CATEGORY_COLOURS.hidden))
  expect(colourAt(-100, 100, 7)).toEqual(rgb(SELECTED_COLOUR))
  await redraw(() => setLayerSelection(layer, undefined))
  expect(groups(layer)).toEqual(["ab", "cd", "f"])
})

test("the layer is marked as the pin overlay and a cluster knows its members and their extent", async () => {
  const { layer } = await mount()
  expect([layer.get("overlay"), PIN_OVERLAY, CLUSTER_DISTANCE]).toEqual(["pins", "pins", 40])
  const pair = layer
    .getSource()!
    .getFeatures()
    .find((cluster) => clusterMembers(cluster).some((id) => id.endsWith("/a")))
  expect(clusterMembers(pair!)).toEqual(["fixture-land/RoadSign/a", "fixture-land/Harbor/b"])
  expect(clusterExtent(pair!)).toEqual([0, 0, 30, 0])
})
```

`[0, 0, 0]` is the colour of a transparent canvas pixel. The colours are sampled inside the fill and away from the count: 6 px right of a cluster's centre, 3 px right of a pin's centre, and 7 px for the selection ring, which is centred on the pin's edge.

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm test tests/map/filters.test.ts tests/map/features.browser.test.ts`
Expected: FAIL, cannot find `../../src/map/filters.ts` and `../../src/map/features.ts`.

- [ ] **Step 4: Write `src/map/symbols.ts`, `src/map/filters.ts` and `src/map/features.ts`**

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test tests/map/filters.test.ts tests/map/features.browser.test.ts`
Expected: 4 and 4 tests pass.

- [ ] **Step 6: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

```bash
git add src/map/symbols.ts src/map/filters.ts src/map/features.ts tests/map/filters.test.ts tests/map/features.browser.test.ts
git commit -m "feat: draw pins filtered, then clustered"
```

---

### Task 8: Clicks, taps, hover and keys on the map

This task is plain OpenLayers and DOM code with no React in it, so that every rule of selection and of the hover preview is tested against a real map with real pointer events. Task 9 and Task 11 connect it to the URL and to the components.

Prototype: the test below ran three times in a row on 2026-12-08 against a throwaway implementation of this interface. What it established:

- `map.on("singleclick")` fires about 250 ms after the click, because OpenLayers waits to rule out a double click. A test therefore polls for the effect of a click, and leaves 300 ms between two clicks so that they are not taken for a double click.
- `MapBrowserEvent.originalEvent` is a `PointerEvent`; its `pointerType` tells a touch from a mouse. A synthetic touch tap is a `pointerdown` dispatched on `map.getViewport()` followed by a `pointerup` dispatched on `document`, both with `pointerType: "touch"`.
- `view.fit(extent, { duration: 0 })` still reports `getAnimating()` as true inside the change event, so the test for reduced motion counts the `change:resolution` events instead: exactly one, carrying the final value.
- `cdp().send("Emulation.setEmulatedMedia", …)` from `vitest/browser` switches `prefers-reduced-motion`; its types need the line `/// <reference types="@vitest/browser-playwright" />` at the top of the test file. The setting outlives the test, so `afterEach` resets it.
- `userEvent.hover(element, { position })` moves the real pointer, and hovering another element fires `pointerleave` on the map's viewport.
- A dialog opened from a `keydown` of Enter was closed again by the same key press, through the button that took focus, until the handler called `preventDefault()`.

**Files:**
- Create: `src/map/motion.ts`, `src/map/selection.ts`
- Test: `tests/map/selection.browser.test.ts`

**Interfaces:**
- Consumes: `PIN_OVERLAY`, `clusterMembers`, `clusterExtent`, `createFeatureLayer` from Task 7; `FeatureId`, `FloorId` from `src/data/schema.ts`.
- Produces, from `src/map/motion.ts`:

  ```ts
  export const MOVE_DURATION_MS = 250
  export function prefersReducedMotion(): boolean
  export function moveTo(view: View, centre: readonly [number, number]): void
  export function fitTo(view: View, extent: Extent, padding: number): void
  ```

  - `prefersReducedMotion`: `matchMedia("(prefers-reduced-motion: reduce)").matches`, read at each call.
  - `moveTo`: `view.setCenter` under reduced motion, else `view.animate({ center, duration: MOVE_DURATION_MS })`.
  - `fitTo`: `view.fit(extent, { padding: [padding, padding, padding, padding], duration })` with duration 0 under reduced motion, else `MOVE_DURATION_MS`.
  - These two are the only places in the app that move the camera with an animation.

- Produces, from `src/map/selection.ts`:

  ```ts
  export const FOOTPRINT_OVERLAY = "footprints"
  export const HOVER_DELAY_MS = 350
  export const CLUSTER_FIT_PADDING = 80
  export const HIT_TOLERANCE = 4
  export interface PreviewTarget {
    readonly floor: FloorId
    readonly clientX: number
    readonly clientY: number
    readonly pinned: boolean
  }
  export interface MapHandlers {
    readonly floorOf: (feature: FeatureId) => FloorId | undefined
    readonly onSelect: (feature: FeatureId | undefined) => void
    readonly onOpen: (floor: FloorId, feature: FeatureId | undefined) => void
    readonly onPreview: (preview: PreviewTarget | undefined) => void
    readonly onEnter: () => void
  }
  export function attachMapInteractions(map: OlMap, handlers: MapHandlers): () => void
  ```

  The function looks layers up when an event arrives, by their `overlay` property: `PIN_OVERLAY` for pins and `FOOTPRINT_OVERLAY` for footprints. So it works whichever layer is added first and whether or not a region has interiors. A footprint feature has a `FloorId` as its ID and its floor's lowest height in the property `minZ`; Task 11 creates them. The returned function removes every listener and cancels a pending preview.

  The pin under a pixel is the first feature there on the pin layer, with `hitTolerance: HIT_TOLERANCE`. The floor under a pixel is, of the footprint features there, the one with the lowest `minZ`, and of equal ones the one with the smaller ID.

  On `singleclick`:

  | Under the pointer | Mouse or pen | Touch |
  |---|---|---|
  | a cluster of several pins | `fitTo` the members' extent with `CLUSTER_FIT_PADDING`; nothing is selected | the same |
  | one pin for which `floorOf(id)` gives a floor | `onOpen(floor, id)` and nothing else | `onSelect(id)` |
  | one pin without a floor | `onSelect(id)` | `onSelect(id)` |
  | no pin, a footprint | `onOpen(floor, undefined)` | `onPreview({ floor, clientX, clientY, pinned: true })` |
  | neither | `onSelect(undefined)` | the same |

  Every click first cancels a pending preview and hides a shown one. A click on an entrance reports the feature and the floor in one call, so that the page can put both in the URL with one navigation; two navigations in a row could each start from the same old URL.

  On `pointermove`, for a pointer that is not touch and not dragging: the hover target is the floor that `floorOf` gives for the single pin under the pointer, or, when no pin is under it, the floor under it. When the target differs from the previous one, a pending preview is cancelled and a shown one hidden with `onPreview(undefined)`; then, for a target, a timer of `HOVER_DELAY_MS` starts, and when it ends `onPreview({ floor, clientX, clientY, pinned: false })` is called with the pointer's last client position. A pinned preview is not replaced by hovering.

  A pending preview is cancelled and a shown one hidden by: `pointerleave` on the map's viewport, unless the preview is pinned; the map's `movestart`; any click; and the Escape key anywhere in the document. `onPreview(undefined)` is called only when a preview was shown.

  A `keydown` of Enter whose target is the map's target element itself calls `event.preventDefault()` and then `onEnter`. Enter on a control inside the map does neither. The `preventDefault` is needed: a dialog opened by `onEnter` moves focus to its first button before the key press is over, and without it the same key press activates that button and closes the dialog again.

- [ ] **Step 1: Write the failing test `tests/map/selection.browser.test.ts`**

```ts
/// <reference types="@vitest/browser-playwright" />
import { Schema } from "effect"
import OlFeature from "ol/Feature"
import OlMap from "ol/Map"
import View from "ol/View"
import Polygon from "ol/geom/Polygon"
import VectorLayer from "ol/layer/Vector"
import { Projection } from "ol/proj"
import VectorSource from "ol/source/Vector"
import { Fill, Style } from "ol/style"
import { afterEach, expect, test } from "vitest"
import { cdp, userEvent } from "vitest/browser"
import { Feature, FloorId } from "../../src/data/schema.ts"
import { clusterMembers, createFeatureLayer } from "../../src/map/features.ts"
import { MOVE_DURATION_MS, moveTo } from "../../src/map/motion.ts"
import { CLUSTER_FIT_PADDING, FOOTPRINT_OVERLAY, HOVER_DELAY_MS, attachMapInteractions } from "../../src/map/selection.ts"

const feature = (tag: string, pinType: string, x: number, y: number): Feature =>
  Schema.decodeSync(Feature)({
    id: `fixture-land/${pinType}/${tag}`,
    sourceTag: tag,
    kind: "pin",
    pinType,
    position: { x, y, z: 0 },
    expansion: "base",
    source: { bundle: "startup.bundle", depotPath: "game/hub_pins/fixture_land.w2em", recordIndex: 0, contentHash: "0123456789abcdef" },
  })
const FEATURES = [feature("a", "RoadSign", 0, 0), feature("b", "Harbor", 30, 0), feature("door", "Entrance", -100, -100), feature("sign", "RoadSign", 100, 100)]
const DOOR = "fixture-land/Entrance/door"
const SIGN = "fixture-land/RoadSign/sign"
const CAVE = Schema.decodeSync(FloorId)("cave.t")
const rect = (id: string, minX: number, minY: number, maxX: number, maxY: number, minZ: number): OlFeature<Polygon> => {
  const ring = [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
    [minX, minY],
  ]
  const footprint = new OlFeature({ geometry: new Polygon([ring]) })
  footprint.setId(id)
  footprint.set("minZ", minZ)
  return footprint
}
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const mounted: Array<() => void> = []
afterEach(async () => {
  for (const undo of mounted.splice(0)) undo()
  await cdp().send("Emulation.setEmulatedMedia", { features: [] })
})
const mount = async () => {
  const target = document.createElement("div")
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0"
  target.tabIndex = 0
  const outside = document.createElement("button")
  outside.style.cssText = "position:absolute;left:450px;top:10px;width:40px;height:40px"
  document.body.append(target, outside)
  const pins = createFeatureLayer(FEATURES, { hiddenCategories: [], hiddenExpansions: [] })
  const footprints = new VectorLayer({
    properties: { overlay: FOOTPRINT_OVERLAY },
    source: new VectorSource({
      features: [rect("cave.t", -200, 50, -150, 100, -5), rect("house.2", -60, -160, -20, -120, 23), rect("house.1", -60, -160, -20, -120, 20)],
    }),
    style: new Style({ fill: new Fill({ color: "rgba(0,0,0,0.01)" }) }),
  })
  const view = new View({
    projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }),
    center: [0, 0],
    resolution: 1,
    minResolution: 0.0625,
    maxResolution: 4,
  })
  const map = new OlMap({ target, view, controls: [], layers: [footprints, pins] })
  await new Promise<void>((resolve) => map.once("rendercomplete", () => resolve()))
  const log: Array<string> = []
  const detach = attachMapInteractions(map, {
    floorOf: (id) => (id === DOOR ? CAVE : undefined),
    onSelect: (id) => log.push(`select:${id ?? "none"}`),
    onOpen: (floor, feature) => log.push(`open:${floor}:${feature ?? "none"}`),
    onPreview: (preview) => log.push(preview === undefined ? "preview:none" : `preview:${preview.floor}:${preview.pinned ? "pinned" : "hover"}`),
    onEnter: () => log.push("enter"),
  })
  mounted.push(() => {
    detach()
    map.setTarget(undefined)
    target.remove()
    outside.remove()
  })
  /** The click or hover position, inside the map element, of a world position. */
  const at = (x: number, y: number) => {
    const [px, py] = map.getPixelFromCoordinate([x, y])
    return { position: { x: Math.round(px!), y: Math.round(py!) } }
  }
  const tap = (x: number, y: number): void => {
    const { position } = at(x, y)
    const init = { bubbles: true, cancelable: true, clientX: position.x, clientY: position.y, pointerId: 7, pointerType: "touch", isPrimary: true, button: 0 }
    map.getViewport().dispatchEvent(new PointerEvent("pointerdown", init))
    document.dispatchEvent(new PointerEvent("pointerup", init))
  }
  const groups = (): Array<string> =>
    pins
      .getSource()!
      .getFeatures()
      .map((cluster) =>
        clusterMembers(cluster)
          .map((id) => id.split("/").at(-1))
          .join(""),
      )
      .sort()
  return { target, outside, view, log, at, tap, groups, detach }
}

test("a click on a pin selects it, and on an entrance with a floor opens the floor with the entrance", async () => {
  const { target, log, at } = await mount()
  await userEvent.click(target, at(100, 100))
  await expect.poll(() => log).toEqual([`select:${SIGN}`])
  await wait(300)
  await userEvent.click(target, at(-100, -100))
  await expect.poll(() => log).toEqual([`select:${SIGN}`, `open:cave.t:${DOOR}`])
})

test("a touch tap on an entrance selects it without opening anything", async () => {
  const { log, tap } = await mount()
  tap(-100, -100)
  await expect.poll(() => log).toEqual([`select:${DOOR}`])
  await wait(300)
  expect(log).toEqual([`select:${DOOR}`])
})

test("a click on a cluster zooms, animated, until its members separate, and selects nothing", async () => {
  const { target, view, log, at, groups } = await mount()
  expect(groups()).toEqual(["ab", "door", "sign"])
  const steps: Array<number | undefined> = []
  view.on("change:resolution", () => steps.push(view.getResolution()))
  await userEvent.click(target, at(15, 0))
  // the 30 m between the two pins must fill 400 - 2 x 80 pixels
  await expect.poll(() => view.getResolution()).toBe(30 / (400 - 2 * CLUSTER_FIT_PADDING))
  expect(view.getCenter()).toEqual([15, 0])
  expect(steps.length).toBeGreaterThan(1)
  await expect.poll(() => groups()).toContain("a")
  expect(log).toEqual([])
})

test("with reduced motion the zoom and a move are not animated", async () => {
  await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] })
  const { target, view, at } = await mount()
  const steps: Array<number | undefined> = []
  view.on("change:resolution", () => steps.push(view.getResolution()))
  await userEvent.click(target, at(15, 0))
  await expect.poll(() => view.getResolution()).toBe(0.125)
  expect(steps).toEqual([0.125])
  moveTo(view, [50, 50])
  expect([view.getCenter(), view.getAnimating()]).toEqual([[50, 50], false])
})

test("without reduced motion a move is animated and ends at the target", async () => {
  const { view } = await mount()
  moveTo(view, [50, 50])
  expect(view.getAnimating()).toBe(true)
  await expect.poll(() => view.getCenter()).toEqual([50, 50])
  expect(MOVE_DURATION_MS).toBe(250)
})

test("hovering a footprint shows its preview after the delay and not before", async () => {
  const { target, log, at } = await mount()
  await userEvent.hover(target, at(-175, 75))
  await wait(HOVER_DELAY_MS - 150)
  expect(log).toEqual([])
  await expect.poll(() => log).toEqual(["preview:cave.t:hover"])
  await userEvent.hover(target, at(-175, 150))
  await expect.poll(() => log).toEqual(["preview:cave.t:hover", "preview:none"])
})

test("the preview does not open when the pointer leaves the map within the delay", async () => {
  const { target, outside, log, at } = await mount()
  await userEvent.hover(target, at(-175, 75))
  await userEvent.hover(outside)
  await wait(HOVER_DELAY_MS + 150)
  expect(log).toEqual([])
})

test("the preview does not open when the map moves within the delay, and a move hides a shown one", async () => {
  const { target, view, log, at } = await mount()
  await userEvent.hover(target, at(-175, 75))
  view.setCenter([5, 5])
  await wait(HOVER_DELAY_MS + 150)
  expect(log).toEqual([])
  await userEvent.hover(target, at(-40, -140))
  await expect.poll(() => log).toEqual(["preview:house.1:hover"])
  view.setCenter([0, 0])
  await expect.poll(() => log).toEqual(["preview:house.1:hover", "preview:none"])
})

test("hovering an entrance previews its floor, and a pin without a floor previews nothing", async () => {
  const { target, log, at } = await mount()
  await userEvent.hover(target, at(-100, -100))
  await expect.poll(() => log).toEqual(["preview:cave.t:hover"])
  await userEvent.hover(target, at(100, 100))
  await wait(HOVER_DELAY_MS + 150)
  expect(log).toEqual(["preview:cave.t:hover", "preview:none"])
})

test("where footprints overlap the lowest floor is taken, and a click opens it", async () => {
  const { target, log, at } = await mount()
  await userEvent.click(target, at(-40, -140))
  await expect.poll(() => log).toContain("open:house.1:none")
  expect(log.filter((line) => line.startsWith("open:") || line.startsWith("select:"))).toEqual(["open:house.1:none"])
})

test("a touch tap on a footprint pins a preview, and Escape closes it", async () => {
  const { log, tap } = await mount()
  tap(-175, 75)
  await expect.poll(() => log).toEqual(["preview:cave.t:pinned"])
  await userEvent.keyboard("{Escape}")
  expect(log).toEqual(["preview:cave.t:pinned", "preview:none"])
})

test("a click on the empty map clears the selection", async () => {
  const { target, log, at } = await mount()
  await userEvent.click(target, at(150, -150))
  await expect.poll(() => log).toEqual(["select:none"])
})

test("Enter on the focused map is reported, and nothing is reported after detaching", async () => {
  const { target, log, at, detach } = await mount()
  const prevented: Array<boolean> = []
  target.addEventListener("keydown", (event) => prevented.push(event.defaultPrevented))
  target.focus()
  await userEvent.keyboard("{Enter}")
  expect(log).toEqual(["enter"])
  expect(prevented).toEqual([true])
  detach()
  await userEvent.keyboard("{Enter}")
  await userEvent.click(target, at(100, 100))
  await wait(400)
  expect(log).toEqual(["enter"])
  expect(prevented).toEqual([true, false])
})
```

The map element sits at the page's top left corner, so a position inside the element is also a client position; `tap` relies on that. In the test "where footprints overlap", the filter leaves out the hover preview that a real pointer may start on its way to the click.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test tests/map/selection.browser.test.ts`
Expected: FAIL, cannot find `../../src/map/motion.ts`.

- [ ] **Step 3: Write `src/map/motion.ts` and `src/map/selection.ts`**

Keep the pending timer, the hovered target and the shown preview in variables inside `attachMapInteractions`. Read the pointer type and client position from `event.originalEvent` after an `instanceof PointerEvent` check; treat anything else as a mouse. Make each floor ID with `Schema.decodeUnknownSync(FloorId)` from the footprint feature's ID, and read `minZ` through a `typeof` check, not a cast.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test tests/map/selection.browser.test.ts`
Expected: 13 tests pass. Run it three times: every wait in it is longer than the delay it waits for by at least 100 ms, and a failure in one run of three is a defect to fix, not to retry.

- [ ] **Step 5: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

```bash
git add src/map/motion.ts src/map/selection.ts tests/map/selection.browser.test.ts
git commit -m "feat: select, zoom into clusters and preview floors on the map"
```

---

### Task 9: The filter panel, the pins on the region page, the selection in the URL and the last view

Prototype, 2026-12-08, in a scratch project with the shadcn components of Task 1 and the throwaway layer code of Tasks 7 and 8:

- The filter panel test below passed against a throwaway `MapFilters`, with a stand-in for `t`. A shadcn `Checkbox` inside a `<label>` takes its accessible name from the label's text, and a click on the text toggles it.
- A React page with an OpenLayers map, a `FeatureLayer` and a `MapInteractions` component in the form described below passed the click idiom of the region test: `clickMapUntil` with the camera centred on the pin, at 1280 × 800 and at 390 × 844.
- A stored preference is read synchronously: the first render of a component already sees the value in `localStorage`. The last view can therefore be restored during render, without an effect.
- `page.viewport(width, height)` from `vitest/browser` resizes the test frame, and Tailwind's `md:` variants follow it. The default is 414 × 896.

Not prototyped: the wiring in `Region.tsx` itself, because Plan 03's code does not exist yet. The region test below was written from the interfaces.

**Files:**
- Create: `src/ui/MapFilters.tsx`, `src/ui/FeatureCard.tsx`, `src/map/FeatureLayer.tsx`, `src/map/MapInteractions.tsx`
- Modify: `src/state/url.ts`, `src/routes/Region.tsx`, `src/map/atlas-map.css`, `src/i18n/locales/en/ui.json`, `src/i18n/resources.d.ts`
- Modify, tests of Plan 03: `tests/state/url.test.ts`, `tests/routes/region.browser.test.tsx`
- Test: `tests/ui/filters.browser.test.tsx`, `tests/routes/region-pins.browser.test.tsx`

**Interfaces:**
- Consumes: `featuresAtom`, `legendAtom`, `stringsAtom`, `entryAtom`, `regionAtom` from `src/data/atlas-data.ts`; `featureLabel`, `categoryName` from `src/data/names.ts`; `CATEGORIES`, `CategoryId` from Task 5; `filtersAtom`, `lastViewAtom`, `Filters` from Task 6; `countFeatures`, `FeatureCounts`, `createFeatureLayer`, `setLayerFilters`, `setLayerSelection` from Task 7; `attachMapInteractions`, `MapHandlers` from Task 8; `useMap`, `AtlasMap`, `LayerSwitch`, `useRegionParam`, `useRegionSearch`, `cameraOf`, `effectiveLayer` from Plan 03; `Button`, `Checkbox` from Task 1.
- Modifies `src/state/url.ts`: `SEARCH_FIELDS` gains `sel: FeatureId` and `floor: FloorId`, after `layer`. Nothing else in the file changes; `RegionSearch` and `parseRegionSearch` follow from the table.
- Produces, from `src/ui/MapFilters.tsx`:

  ```ts
  export function MapFilters(props: {
    readonly legend: LegendFile | undefined
    readonly strings: StringsFile | undefined
    readonly counts: FeatureCounts
  }): React.ReactNode
  ```

  - It reads and writes `filtersAtom` with `useAtom`. The counts are a prop because they depend on the region's features, which the page has.
  - A paragraph with `filters.showing`, then a `<fieldset>` with the legend `filters.categories` and one row per entry of `CATEGORIES`, then a `<fieldset>` with the legend `filters.expansions` and one row for each of `base`, `hearts-of-stone` and `blood-and-wine`.
  - A row is `<label><Checkbox checked={…} onCheckedChange={…} /><span>{t("filters.option", { name, number })}</span></label>`. It is ticked when the category or expansion is not in the hidden list.
  - A category's `name` is `categoryName(id, strings, legend)`, the game's own word, and otherwise the catalog's `filters.category.<id>`. Each of the five catalog texts is read with its own literal `t(...)` call into an object keyed by `CategoryId`; the three expansion names likewise.
  - Unticking appends the ID to its hidden list, ticking removes it. The other list is passed on unchanged.
  - The interpolation value is called `number`, not `count`: i18next treats `count` as a request for a plural form.

- Produces, from `src/ui/FeatureCard.tsx`:

  ```ts
  export function FeatureCard(props: {
    readonly title: string
    readonly onOpen: (() => void) | undefined      // undefined: the feature has no floor plan
    readonly onClose: () => void
  }): React.ReactNode
  ```

  A `<section aria-label={t("feature.card")}>` with the title in an `<h3>`, a `Button` with `feature.open` when `onOpen` is given, and a `Button` with `feature.close`.

- Produces, from `src/map/FeatureLayer.tsx`:

  ```ts
  export function FeatureLayer(props: {
    readonly features: ReadonlyArray<Feature>
    readonly filters: Filters
    readonly selected: FeatureId | undefined
  }): null
  ```

  `const [layer] = useState(() => createFeatureLayer(props.features, props.filters))`. One effect adds the layer to `useMap()` and its cleanup removes it; a second calls `setLayerFilters(layer, props.filters)`; a third calls `setLayerSelection(layer, props.selected)`. The layer keeps the features it was created with, so the caller gives the component a `key` that changes with them: the region ID.

- Produces, from `src/map/MapInteractions.tsx`: `export function MapInteractions(props: MapHandlers): null`. Each of the five handlers is wrapped with `useEffectEvent`, and one effect that depends on the map alone returns `attachMapInteractions(map, { floorOf: (feature) => floorOf(feature), onSelect: (feature) => onSelect(feature), onOpen: (floor, feature) => onOpen(floor, feature), … })`. The handlers given to OpenLayers are arrow functions made inside the effect, because an effect event may be called from an effect but not handed out of one. The listeners are attached once for each map and always call the latest props.

- Modifies `src/routes/Region.tsx`. The loaded page becomes:
  - It also reads `useAtomValue(featuresAtom(id))`, `useAtomValue(legendAtom)`, `useAtomValue(filtersAtom)` and `useAtom(lastViewAtom(id))`. A features file or a legend that is loading or has failed counts as no features and no legend; the map and the layer switch still work. Plan 03's region tests serve neither file and must keep passing.
  - Layout: a container that is a two-column grid from 768 px (`md:grid md:grid-cols-[320px_1fr]`). The first column is an `<aside>` with a `Button` labelled `filters.heading`, shown below 768 px only (`md:hidden`) and carrying `aria-expanded`, and a `<section aria-label={t("filters.heading")}>` holding `<MapFilters>`; the section has the classes `hidden md:block` until the button opens it. Task 10 puts the search field at the top of the `<aside>`. The second column holds the heading, the layer switch and a `relative` box with the map and, over its lower inline-start corner, the feature card.
  - `src/map/atlas-map.css` becomes `.atlas-map { width: 100%; height: 75dvh; min-height: 320px; }`.
  - Inside `<AtlasMap>`: `<FeatureLayer key={id} features={…} filters={filters} selected={search.sel} />` once the features are loaded, and `<MapInteractions floorOf={() => undefined} onSelect={(feature) => setSearch({ sel: feature }, { replace: true })} onOpen={() => {}} onPreview={() => {}} onEnter={() => {}} />`. Task 11 replaces the four placeholders.
  - The card is shown when `search.sel` is the ID of a loaded feature, with `featureLabel(feature, strings, legend)` as its title, `onOpen={undefined}` until Task 11, and `onClose={() => setSearch({ sel: undefined }, { replace: true })}`. A `sel` that names no loaded feature shows no card and stays in the URL.
  - The last view. `const restored = cameraOf(search) === undefined && search.layer === undefined ? lastView : undefined`: the stored view counts only when the URL names neither a view nor a layer, so a link always shows what it says. The map gets `camera={cameraOf(search) ?? restored}` and `layer={effectiveLayer(manifest, search.layer ?? restored?.layer)}`. `onCameraChange` writes the camera to the URL as before, together with `restored.layer` when there is one, in the same `setSearch` call; and it stores the camera through the atom's setter, with `layer` added only when a layer is in effect: `layer === undefined ? camera : { ...camera, layer }`. A layer switch stores the new layer too when the URL holds a camera.
- Catalog keys added: `filters.heading` "Filters", `filters.categories` "Categories", `filters.expansions` "Expansions", `filters.option` "{{name}} ({{number}})", `filters.showing` "{{visible}} of {{total}} shown", `filters.category.general` "General", `filters.category.exploration` "Exploration", `filters.category.buffs` "Buffs", `filters.category.other` "Other", `filters.category.hidden` "Not on the game's map", `filters.expansion.base` "Base game", `filters.expansion.heartsOfStone` "Hearts of Stone", `filters.expansion.bloodAndWine` "Blood and Wine", `feature.card` "Selected place", `feature.open` "Open floor plan", `feature.close` "Close".

- [ ] **Step 1: Add the catalog keys**

Add the sixteen keys to `src/i18n/locales/en/ui.json`.

Run: `pnpm run i18n:types`
Expected: exits 0; of the two generated files only `src/i18n/resources.d.ts` is expected to change.

- [ ] **Step 2: Write the failing test `tests/ui/filters.browser.test.tsx`**

```tsx
import { RegistryContext, useAtomValue } from "@effect/atom-react"
import { Schema } from "effect"
import { AtomRegistry } from "effect/reactivity"
import { Suspense } from "react"
import { beforeEach, expect, test } from "vitest"
import { page } from "vitest/browser"
import { render } from "vitest-browser-react"
import "../../src/index.css"
import "../../src/i18n/i18n.ts"
import { Feature, LegendFile, StringsFile } from "../../src/data/schema.ts"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import { countFeatures } from "../../src/map/filters.ts"
import { filtersAtom } from "../../src/state/preferences.ts"
import { MapFilters } from "../../src/ui/MapFilters.tsx"

const feature = (tag: string, pinType: string, expansion: Feature["expansion"] = "base"): Feature =>
  Schema.decodeSync(Feature)({
    id: `fixture-land/${pinType}/${tag}`,
    sourceTag: tag,
    kind: "pin",
    pinType,
    position: { x: 0, y: 0, z: 0 },
    expansion,
    source: { bundle: "startup.bundle", depotPath: "game/hub_pins/fixture_land.w2em", recordIndex: 0, contentHash: "0123456789abcdef" },
  })
const FEATURES = [
  feature("a", "RoadSign"),
  feature("b", "Harbor"),
  feature("c", "Whetstone"),
  feature("d", "RoadSign"),
  feature("e", "Rift"),
  feature("f", "Entrance", "hearts-of-stone"),
]
// the legend names three categories; the strings hold two of those names
const LEGEND = Schema.decodeSync(LegendFile)({
  pinTypes: [],
  categories: [{ id: "general", nameStringId: "9000210" }, { id: "exploration", nameStringId: "77" }, { id: "buffs", nameStringId: "9000212" }, { id: "other" }, { id: "hidden" }],
})
const STRINGS = Schema.decodeSync(StringsFile)({ locale: "en", strings: { "9000210": "Common places", "9000212": "Workshops" } })
const fill = (text: string, values: Readonly<Record<string, string | number>>): string => text.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => String(values[key]))

function Harness({ named }: { named: boolean }) {
  const filters = useAtomValue(filtersAtom)
  return <MapFilters legend={named ? LEGEND : undefined} strings={named ? STRINGS : undefined} counts={countFeatures(FEATURES, filters)} />
}
const mount = (named = true) =>
  render(
    <Suspense fallback={null}>
      <RegistryContext.Provider value={AtomRegistry.make()}>
        <Harness named={named} />
      </RegistryContext.Provider>
    </Suspense>,
  )
const box = (name: string, number: number) => page.getByRole("checkbox", { name: fill(en.filters.option, { name, number }) })
const showing = (visible: number, total: number) => page.getByText(fill(en.filters.showing, { visible, total }))
const stored = (): unknown => JSON.parse(localStorage.getItem("atlas.filters") ?? "null")

beforeEach(() => {
  localStorage.clear()
})

test("each category and expansion has a checkbox with its name and count, and the hidden category starts unticked", async () => {
  await mount()
  await expect.element(showing(5, 6)).toBeVisible()
  await expect.element(page.getByRole("group", { name: en.filters.categories })).toBeVisible()
  await expect.element(page.getByRole("group", { name: en.filters.expansions })).toBeVisible()
  // the game's name where the legend and the strings have one, the catalog's otherwise
  await expect.element(box("Common places", 3)).toBeChecked()
  await expect.element(box(en.filters.category.exploration, 1)).toBeChecked()
  await expect.element(box("Workshops", 1)).toBeChecked()
  await expect.element(box(en.filters.category.other, 0)).toBeChecked()
  await expect.element(box(en.filters.category.hidden, 1)).not.toBeChecked()
  await expect.element(box(en.filters.expansion.base, 4)).toBeChecked()
  await expect.element(box(en.filters.expansion.heartsOfStone, 1)).toBeChecked()
  await expect.element(box(en.filters.expansion.bloodAndWine, 0)).toBeChecked()
  expect(page.getByRole("checkbox").elements()).toHaveLength(8)
})

test("unticking a category is stored and changes the summary and the expansion counts", async () => {
  await mount()
  await box("Common places", 3).click()
  await expect.element(box("Common places", 3)).not.toBeChecked()
  await expect.element(showing(2, 6)).toBeVisible()
  await expect.element(box(en.filters.expansion.base, 1)).toBeChecked()
  expect(stored()).toEqual({ hiddenCategories: ["hidden", "general"], hiddenExpansions: [] })
  await box(en.filters.category.hidden, 1).click()
  await expect.element(showing(3, 6)).toBeVisible()
  await expect.element(box(en.filters.expansion.base, 2)).toBeChecked()
  expect(stored()).toEqual({ hiddenCategories: ["general"], hiddenExpansions: [] })
})

test("unticking an expansion is stored and changes the category counts", async () => {
  await mount()
  await box(en.filters.expansion.heartsOfStone, 1).click()
  await expect.element(box(en.filters.expansion.heartsOfStone, 1)).not.toBeChecked()
  await expect.element(box(en.filters.category.exploration, 0)).toBeChecked()
  await expect.element(showing(4, 6)).toBeVisible()
  expect(stored()).toEqual({ hiddenCategories: ["hidden"], hiddenExpansions: ["hearts-of-stone"] })
})

test("the choice survives a remount with a new registry", async () => {
  const first = await mount()
  await box("Workshops", 1).click()
  await expect.element(box("Workshops", 1)).not.toBeChecked()
  await first.unmount()
  await mount()
  await expect.element(box("Workshops", 1)).not.toBeChecked()
  await expect.element(showing(4, 6)).toBeVisible()
})

test("without the legend the catalog's names are used, and a click on the text toggles too", async () => {
  await mount(false)
  await expect.element(box(en.filters.category.general, 3)).toBeChecked()
  await page.getByText(fill(en.filters.option, { name: en.filters.category.buffs, number: 1 })).click()
  await expect.element(box(en.filters.category.buffs, 1)).not.toBeChecked()
})

test("the panel was compiled by React Compiler", () => {
  expect(MapFilters.toString()).toContain("$[")
})
```

A checkbox keeps its name while it is toggled: a category's count does not depend on the hidden categories, and an expansion's not on the hidden expansions.

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm test --project browser tests/ui/filters.browser.test.tsx`
Expected: FAIL, cannot find `../../src/ui/MapFilters.tsx`.

- [ ] **Step 4: Write `src/ui/MapFilters.tsx`**

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test --project browser tests/ui/filters.browser.test.tsx`
Expected: 6 tests pass.

- [ ] **Step 6: Add the two search params, test first**

In `tests/state/url.test.ts` make the changes of this table and add the test under it.

| File, test | Change |
|---|---|
| `tests/state/url.test.ts`, the constant `EMPTY` | Gains `sel: undefined, floor: undefined` |
| `tests/state/url.test.ts`, "valid fields are kept and every key is always present" | The expected key list is `["floor", "layer", "res", "sel", "x", "y"]` |
| `tests/state/url.test.ts`, "a camera needs all three numbers" | The two object literals become `{ ...EMPTY, x: 1, y: 2, res: 3 }` and `{ ...EMPTY, x: 1, y: 2, layer: "outdoor" }`, because a `RegionSearch` now has six keys |

```ts
test("a selection and a floor are kept when they are strings", () => {
  expect(parseRegionSearch({ sel: "fixture-land/RoadSign/fixture_crossing", floor: "cave.t" })).toEqual({ ...EMPTY, sel: "fixture-land/RoadSign/fixture_crossing", floor: "cave.t" })
  expect(parseRegionSearch({ sel: 5, floor: ["cave.t"] })).toEqual(EMPTY)
  expect(parseRegionSearch({ x: 1, y: 2, res: 3, floor: "cave.t" })).toEqual({ ...EMPTY, x: 1, y: 2, res: 3, floor: "cave.t" })
})
```

Run: `pnpm test --project unit tests/state/url.test.ts`
Expected: FAIL: the key list lacks `floor` and `sel`.

Add the two entries to `SEARCH_FIELDS`.

Run: `pnpm test --project unit tests/state/url.test.ts`
Expected: 4 tests pass.

- [ ] **Step 7: Write the failing test `tests/routes/region-pins.browser.test.tsx`**

```tsx
import { AtomRegistry } from "effect/reactivity"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { page } from "vitest/browser"
import { render } from "vitest-browser-react"
import "../../src/index.css"
import { App } from "../../src/App.tsx"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import { createAppRouter } from "../../src/router.tsx"

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
const LEVELS = [
  { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
  { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [] },
]
const layerOf = (kind: string) => ({ _tag: "Available", kind, urlTemplate: `tiles/${kind}-0000000000000000/{z}/{x}/{y}.webp`, tileSize: 64, origin: { x: -256, y: 256 }, resolutions: [8, 4], levels: LEVELS })
const pin = (tag: string, pinType: string, x: number, y: number, extra: Readonly<Record<string, unknown>> = {}) => ({
  id: `fixture-land/${pinType}/${tag}`,
  sourceTag: tag,
  kind: "pin",
  pinType,
  position: { x, y, z: 0 },
  expansion: "base",
  source: { bundle: "startup.bundle", depotPath: "game/hub_pins/fixture_land.w2em", recordIndex: 0, contentHash: "0123456789abcdef" },
  ...extra,
})
// At 2 m per pixel a cluster spans 80 m. No two of these pins are within 80 m of each other on both axes, so none cluster.
const FEATURES = [
  pin("fixture_crossing", "RoadSign", 100, 50, { nameStringId: "9000001" }),
  pin("fixture_mill", "RoadSign", -100, 150),
  pin("old_quay", "Harbor", 200, 150),
  pin("Whetstone", "Whetstone", 150, -100, { expansion: "hearts-of-stone" }),
  pin("rift_1", "Rift", 0, -200),
  pin("fixture_cave_mouth", "Entrance", -108, -100),
]
const CROSSING = "fixture-land/RoadSign/fixture_crossing"
const MILL = "fixture-land/RoadSign/fixture_mill"
const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [{ id: "fixture-land", manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json", nameStringIds: ["9000000"] }],
    locales: [{ tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" }],
    coverage: "data/coverage.dddddddddddddddd.json",
    legend: "data/legend.eeeeeeeeeeeeeeee.json",
  },
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": {
    id: "fixture-land",
    gameWorld: "fixture_land",
    bounds: { minX: -256, minY: -256, maxX: 256, maxY: 256 },
    layers: [layerOf("regional"), layerOf("outdoor")],
    controlPoints: [],
    files: { features: "features.ffffffffffffffff.json" },
  },
  "/data/regions/fixture-land/features.ffffffffffffffff.json": { region: "fixture-land", features: FEATURES },
  "/data/legend.eeeeeeeeeeeeeeee.json": {
    pinTypes: [{ pinType: "Entrance", nameStringId: "9000200" }, { pinType: "Harbor" }, { pinType: "Rift" }, { pinType: "RoadSign", nameStringId: "9000201" }, { pinType: "Whetstone" }],
    categories: [{ id: "general", nameStringId: "9000210" }, { id: "exploration", nameStringId: "9000211" }, { id: "buffs", nameStringId: "9000212" }, { id: "other" }, { id: "hidden" }],
  },
  "/data/strings/en.cccccccccccccccc.json": {
    locale: "en",
    strings: { "9000000": "Fixture Land", "9000001": "Fixture Crossing", "9000200": "Entrance", "9000201": "Signpost", "9000210": "Common places", "9000211": "Exploration", "9000212": "Workshops" },
  },
}

let start = ""
beforeEach(async () => {
  start = location.href
  localStorage.clear()
  await page.viewport(1280, 800)
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input)
    return url in FILES ? new Response(JSON.stringify(FILES[url])) : new Response("no", { status: 404 })
  })
  const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (this: HTMLImageElement, _value: string) {
    descriptor.set!.call(this, PIXEL)
  })
})
afterEach(async () => {
  vi.restoreAllMocks()
  history.replaceState(null, "", start)
  await page.viewport(414, 896)
})
const open = async (url: string) => {
  history.replaceState(null, "", url)
  return render(<App router={createAppRouter()} registry={AtomRegistry.make()} />)
}
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const fill = (text: string, values: Readonly<Record<string, string | number>>): string => text.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => String(values[key]))
const map = () => page.getByRole("application", { name: en.map.label })
const sel = (): string | null => new URLSearchParams(location.search).get("sel")
const box = (name: string, number: number) => page.getByRole("checkbox", { name: fill(en.filters.option, { name, number }) })
const showing = (visible: number, total: number) => page.getByText(fill(en.filters.showing, { visible, total }))
const card = () => page.getByRole("region", { name: en.feature.card })
const storedView = (): unknown => JSON.parse(localStorage.getItem("atlas.view.fixture-land") ?? "null")
/** Clicks the middle of the map until `done` holds. The pins are drawn a frame after they arrive, and the map reports a click 250 ms after it happens. */
const clickMapUntil = async (done: () => boolean): Promise<void> => {
  for (let attempt = 0; attempt < 5 && !done(); attempt++) {
    await map().click()
    await wait(500)
  }
  expect(done()).toBe(true)
}

test("the filter panel shows the game's category names and the counts of the region's pins", async () => {
  await open("/fixture-land?x=100&y=50&res=2")
  await expect.element(page.getByRole("region", { name: en.filters.heading })).toBeVisible()
  await expect.element(showing(5, 6)).toBeVisible()
  await expect.element(box("Common places", 3)).toBeChecked()
  await expect.element(box("Exploration", 1)).toBeChecked()
  await expect.element(box("Workshops", 1)).toBeChecked()
  await expect.element(box(en.filters.category.hidden, 1)).not.toBeChecked()
  await expect.element(box(en.filters.expansion.base, 4)).toBeChecked()
  await expect.element(page.getByRole("button", { name: en.filters.heading })).not.toBeInTheDocument()
})

test("a click on a pin puts it in the URL without a new history entry and shows its card, and Close clears it", async () => {
  await open("/fixture-land?x=100&y=50&res=2")
  await expect.element(showing(5, 6)).toBeVisible()
  const entries = history.length
  await clickMapUntil(() => sel() === CROSSING)
  await expect.element(card().getByRole("heading", { level: 3, name: "Fixture Crossing" })).toBeVisible()
  await expect.element(card().getByRole("button", { name: en.feature.open })).not.toBeInTheDocument()
  expect(history.length).toBe(entries)
  expect(new URLSearchParams(location.search).get("x")).toBe("100")
  await card().getByRole("button", { name: en.feature.close }).click()
  await expect.poll(sel).toBeNull()
  await expect.element(card()).not.toBeInTheDocument()
})

test("a selection in the URL shows the card, with the type's name for a pin without a name of its own", async () => {
  await open(`/fixture-land?x=0&y=0&res=2&sel=${MILL}`)
  await expect.element(card().getByRole("heading", { level: 3, name: "Signpost" })).toBeVisible()
  expect(sel()).toBe(MILL)
})

test("a click on the empty map clears the selection", async () => {
  await open(`/fixture-land?x=0&y=0&res=2&sel=${MILL}`)
  await expect.element(card()).toBeVisible()
  await clickMapUntil(() => sel() === null)
  await expect.element(card()).not.toBeInTheDocument()
})

test("a pin of a hidden category cannot be clicked, and can again once the category is shown", async () => {
  await open("/fixture-land?x=100&y=50&res=2")
  await clickMapUntil(() => sel() === CROSSING)
  await card().getByRole("button", { name: en.feature.close }).click()
  await expect.poll(sel).toBeNull()
  await box("Common places", 3).click()
  await expect.element(showing(2, 6)).toBeVisible()
  await wait(300)
  await map().click()
  await wait(500)
  expect(sel()).toBeNull()
  await box("Common places", 3).click()
  await clickMapUntil(() => sel() === CROSSING)
})

test("on a phone the filter panel is closed until the Filters button is pressed", async () => {
  await page.viewport(390, 844)
  await open("/fixture-land?x=100&y=50&res=2")
  const button = page.getByRole("button", { name: en.filters.heading })
  await expect.element(button).toHaveAttribute("aria-expanded", "false")
  await expect.element(page.getByRole("region", { name: en.filters.heading })).not.toBeInTheDocument()
  await expect.element(map()).toBeVisible()
  await button.click()
  await expect.element(button).toHaveAttribute("aria-expanded", "true")
  await expect.element(box("Common places", 3)).toBeChecked()
  await clickMapUntil(() => sel() === CROSSING)
})

test("a move stores the view with its layer, and a later visit without a view returns to it", async () => {
  const first = await open("/fixture-land?x=100&y=50&res=4&layer=outdoor")
  await expect.poll(storedView).toEqual({ x: 100, y: 50, res: 4, layer: "outdoor" })
  await first.unmount()
  await open("/fixture-land")
  await expect.poll(() => location.search).toBe("?x=100&y=50&res=4&layer=outdoor")
  await expect.element(page.getByRole("radio", { name: en.map.layer.outdoor })).toBeChecked()
})

test("a link that names a view or a layer is not replaced by the stored view", async () => {
  localStorage.setItem("atlas.view.fixture-land", JSON.stringify({ x: 100, y: 50, res: 4, layer: "outdoor" }))
  const first = await open("/fixture-land?x=-50&y=20&res=8")
  await expect.element(page.getByRole("radio", { name: en.map.layer.regional })).toBeChecked()
  await expect.poll(storedView).toEqual({ x: -50, y: 20, res: 8, layer: "regional" })
  expect(location.search).toBe("?x=-50&y=20&res=8")
  await first.unmount()
  localStorage.setItem("atlas.view.fixture-land", JSON.stringify({ x: 100, y: 50, res: 4, layer: "outdoor" }))
  await open("/fixture-land?layer=regional")
  await expect.poll(() => location.search).toBe("?x=0&y=0&res=2&layer=regional")
})
```

Notes for the expectations:

- The camera in each URL is centred on the pin the test clicks, so the pin is in the middle of the map element whatever the layout is. `locator.click()` clicks the middle of an element.
- `sel` is read through `URLSearchParams` because the router percent-encodes the slashes of a feature ID.
- The stylesheet is imported because the app's own import of it is in `src/main.tsx`, which a test does not run; without it the `md:` classes do nothing.
- In the last test the fitted view is `x=0&y=0&res=2`, as in Plan 03's region test: the layers limit the view to 2 m per pixel and finer is not allowed.

- [ ] **Step 8: Run the test to verify it fails**

Run: `pnpm test --project browser tests/routes/region-pins.browser.test.tsx`
Expected: FAIL: the first test finds no region named "Filters".

- [ ] **Step 9: Write `FeatureCard.tsx`, `FeatureLayer.tsx`, `MapInteractions.tsx`, the new rule in `atlas-map.css` and the wiring in `Region.tsx`**

- [ ] **Step 10: Update Plan 03's region test**

| File, test | Change |
|---|---|
| `tests/routes/region.browser.test.tsx`, `beforeEach` | Gains `localStorage.clear()` as its first line. The page now stores the last view, and "without a view the fitted view is written to the URL" would otherwise open at the view an earlier test left |

No assertion of that file changes: the selection and the last view add nothing to a URL that has a view and no selection.

- [ ] **Step 11: Run the checks**

Run: `pnpm test --project browser tests/routes tests/ui`
Expected: 8 tests pass in `region-pins.browser.test.tsx`, 9 in `region.browser.test.tsx`, 6 in `filters.browser.test.tsx` and 3 in `shadcn.browser.test.tsx`.

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run i18n:check`
Expected: all pass. `i18n:check` reports no unused key: each of the sixteen is read in a literal `t(...)` call.

- [ ] **Step 12: Commit**

```bash
git add src tests/ui/filters.browser.test.tsx tests/routes tests/state/url.test.ts
git commit -m "feat: show filterable pins on the region page with the selection in the URL"
```

---

### Task 10: Search

Settings and measurements: [stack decisions](../../stack.md), section Search. The place names in the unit test are invented for the test; the expected results were produced by running these exact settings on this exact list.

Prototype, 2026-12-08:

- The component test below passed against a throwaway `SearchBox` over the real search functions, with a stand-in for `t`. A shadcn `Input` accepts `role="combobox"` and the ARIA attributes, and `locator.fill` drives its `onChange`.
- A page that changes the selection and moves the view in one handler was run against two forms of the map's camera effect. When the effect depended on the camera object, a new object with the old numbers arrived with the selection and, under reduced motion, put the map back where it had been. When it depended on the three numbers, the map ended on the chosen place with and without reduced motion. Hence the change to `AtlasMap.tsx` below.

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`
- Create: `src/search/normalize.ts`, `src/search/index.ts`, `src/ui/SearchBox.tsx`
- Modify: `src/map/AtlasMap.tsx`, `src/routes/Region.tsx`, `src/i18n/locales/en/ui.json`, `src/i18n/resources.d.ts`, `tests/routes/region-pins.browser.test.tsx`
- Test: `tests/search/search.test.ts`, `tests/ui/search.browser.test.tsx`

**Interfaces:**
- Consumes: `featuresAtom(id)` and `stringsAtom(locale)` from Plan 03; `textOf` from `src/data/names.ts`; `moveTo` from Task 8; `useRegionSearch` from Plan 03; `Input` from Task 1. The selection is set with `setSearch({ sel })`; there is no `select` function.
- Produces, from `src/search/normalize.ts`:

  ```ts
  export function fold(text: string): string
  export function tokenize(text: string): ReadonlyArray<string>
  ```

- Produces, from `src/search/index.ts`:

  ```ts
  export const SEARCH_RESULT_LIMIT = 10
  export interface SearchEntry {
    readonly id: string
    readonly text: string
    readonly kind: "feature" | "quest"
  }
  export interface SearchIndex {
    readonly size: number
  }
  export function buildIndex(entries: ReadonlyArray<SearchEntry>): SearchIndex
  export function search(index: SearchIndex, query: string): ReadonlyArray<SearchEntry>
  ```

  `search` returns at most `SEARCH_RESULT_LIMIT` entries, best first, and an empty list for a query with no tokens. Plan 05 adds quest titles as entries of kind `quest`.

- Produces, from `src/ui/SearchBox.tsx`:

  ```ts
  export function SearchBox(props: {
    readonly entries: ReadonlyArray<SearchEntry>
    readonly onChoose: (entry: SearchEntry) => void
  }): React.ReactNode
  ```

  - State: the query, the index of the active result, and whether the list is open. `const results = open ? search(buildIndex(props.entries), query) : []`, written as plain expressions in render; React Compiler rebuilds the index only when `entries` is a new array.
  - The field is the shadcn `Input` with `role="combobox"`, `aria-label` and `placeholder` from the catalog, `aria-autocomplete="list"`, `autoComplete="off"`, `aria-expanded` true while results are listed, `aria-controls` the list's ID from `useId()`, and `aria-activedescendant` the active option's ID while results are listed.
  - Typing sets the query, makes the first result active and opens the list.
  - The list is a `<ul role="listbox">` named `search.results`, rendered only while there are results, with one `<li role="option">` for each result carrying an ID, `aria-selected` and the entry's text. A click on an option chooses it.
  - Keys in the field: Down and Up move the active result and stop at the ends, and their default action is prevented; Enter chooses the active result, and does nothing without one; Escape empties the field and closes the list.
  - Choosing puts the entry's text in the field, closes the list and calls `onChoose`.
  - While the list is open, the query is not blank and there is no result, a `<p role="status">` shows `search.noResults`.
  - One effect listens for `keydown` on the document: `/` focuses the field and its default action is prevented, unless the event's target is an `input`, a `textarea` or editable content, or Ctrl, Meta or Alt is held.

- Modifies `src/map/AtlasMap.tsx`: the effect that applies the camera depends on the camera's three numbers, read into three constants before it, and not on the camera object. A parent that renders again with the same view, because the selection changed, must not make the map go back to that view while it is on its way to another.
- Modifies `src/routes/Region.tsx`:
  - `<SearchBox>` is the first child of the `<aside>`.
  - Its entries are the loaded features whose own name resolves: `{ id: feature.id, text, kind: "feature" }` with `text = textOf(strings, feature.nameStringId)`. A pin that shows only the name of its type is not an entry; there would be hundreds of identical results.
  - The page keeps the map it gets from `onMapReady` in state. Choosing an entry finds the feature with that ID, calls `setSearch({ sel: feature.id }, { replace: true })` and `moveTo(map.getView(), [feature.position.x, feature.position.y])`. The URL's view follows when the move ends, as for any move.
- Catalog keys added: `search.label` "Search places", `search.placeholder` "Search…", `search.noResults` "No places found", `search.results` "Search results".

The two functions of `normalize.ts`, exactly. They are the 20 lines the stack decisions say the atlas owns:

```ts
const SPECIAL: Readonly<Record<string, string>> = { ł: "l", ø: "o", đ: "d", ß: "ss", ı: "i", æ: "ae", œ: "oe", ð: "d", þ: "th", ґ: "г" }
const KEPT_MARKS = new Set(["゙", "゚"]) // Japanese voicing marks: ガ must not become カ
const CJK = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}]/u

export function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, (mark) => (KEPT_MARKS.has(mark) ? mark : ""))
    .toLowerCase()
    .replace(/[łøđßıæœðþґ]/g, (letter) => SPECIAL[letter] ?? letter)
}

export function tokenize(text: string): ReadonlyArray<string> {
  const tokens: Array<string> = []
  for (const word of text.normalize("NFKC").split(/[^\p{L}\p{N}\p{M}]+/u)) {
    if (word === "") continue
    if (CJK.test(word)) tokens.push(...word)
    else tokens.push(word)
  }
  return tokens
}
```

MiniSearch settings, exactly:

- Index: `fields: ["text"]`, `storeFields: ["text", "kind", "length"]`, `tokenize: (text) => [...tokenize(text)]`, `processTerm: (term) => fold(term) || null`. Each document also carries `length`, the length of its text.
- Query: `prefix: true`, `combineWith: "AND"`, `fuzzy: (term) => (term.length < 4 ? false : term.length < 6 ? 1 : 2)`, `weights: { fuzzy: 0.2, prefix: 0.6 }`, `boostDocument: (_id, _term, stored) => 1 + 4 / (4 + stored.length)`.

- [ ] **Step 1: Install MiniSearch**

Run: `pnpm add minisearch@7.2.0`
Expected: exits 0. If pnpm refuses the version as younger than a day, add exactly `minisearch@7.2.0` to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`, stage that file with the commit, and say so in the report. If pnpm prints `Packages awaiting approval: <package> skills`, the install has still succeeded; name the package in the report and leave the decision to the controller.

- [ ] **Step 2: Write the failing test `tests/search/search.test.ts`**

```ts
import { expect, test } from "vitest"
import { SEARCH_RESULT_LIMIT, type SearchEntry, buildIndex, search } from "../../src/search/index.ts"
import { fold, tokenize } from "../../src/search/normalize.ts"

const NAMES = [
  "Raven's Perch", "Lower Warren", "Upper Warren", "Miller's Ford", "Old Salt Harbour", "Gallows Crossroads",
  "Wolf Hill Lighthouse", "Hermit's Hollow", "Burnt Mill", "Drowned Chapel", "Stonecutters' Camp", "Widow's Grotto",
  "Heron Marsh", "Blackwater Ferry", "Thornfield Inn", "Abandoned Watchtower", "Harbour Notice Board", "Smugglers' Cache",
  "Whispering Barrow", "Northern Gate", "Southern Gate", "Bridge of the Three Sisters", "Ashen Grove", "Kingfisher Inn",
  "Raven's Ford", "Perch Street Market", "Salt Works", "Lighthouse Keeper's Hut", "Mill Pond", "Crossroads Shrine",
]
const entries: ReadonlyArray<SearchEntry> = NAMES.map((text, index) => ({ id: `fixture-land/RoadSign/n${index}`, text, kind: "feature" }))
const index = buildIndex(entries)
const texts = (query: string): ReadonlyArray<string> => search(index, query).map((entry) => entry.text)

test("fold removes marks, lower-cases and maps the letters NFKD leaves alone", () => {
  expect(fold("Żółw")).toBe("zolw")
  expect(fold("Straße")).toBe("strasse")
  expect(fold("ガード")).toBe("ガード".normalize("NFKD"))
  expect(fold("ﺍﻟﻌﺮﺑﻴﺔ")).toBe("العربية")
})

test("tokenize splits on punctuation and splits CJK words into characters", () => {
  expect(tokenize("Raven's Perch")).toEqual(["Raven", "s", "Perch"])
  expect(tokenize("古い砦")).toEqual(["古", "い", "砦"])
  expect(tokenize(" - ' ")).toEqual([])
})

test.each([
  ["a full name", "Wolf Hill Lighthouse", "Wolf Hill Lighthouse"],
  ["a half-typed name", "Gallows Cro", "Gallows Crossroads"],
  ["the wrong case", "oLD sALT hARBOUR", "Old Salt Harbour"],
  ["two adjacent letters swapped", "Drwoned Chapel", "Drowned Chapel"],
  ["one letter replaced", "Whispering Barriw", "Whispering Barrow"],
  ["the last word only", "Watchtower", "Abandoned Watchtower"],
  ["the words reversed", "Sisters Three the of Bridge", "Bridge of the Three Sisters"],
  ["an apostrophe left out", "ravens perch", "Raven's Perch"],
])("%s finds the place first", (_label, query, expected) => {
  expect(texts(query)[0]).toBe(expected)
})

test("a word shared by two places returns both", () => {
  expect(texts("perch")).toEqual(["Raven's Perch", "Perch Street Market"])
})

test("no tokens and no match both return nothing", () => {
  expect(texts("")).toEqual([])
  expect(texts("'-")).toEqual([])
  expect(texts("zzzz")).toEqual([])
})

test("results are capped and carry the entry", () => {
  const many = buildIndex(Array.from({ length: 40 }, (_, n): SearchEntry => ({ id: `r/Rift/${n}`, text: `Rift ${n}`, kind: "feature" })))
  const results = search(many, "rift")
  expect(results).toHaveLength(SEARCH_RESULT_LIMIT)
  expect(results[0]).toMatchObject({ kind: "feature" })
  expect(results[0]?.id.startsWith("r/Rift/")).toBe(true)
  expect(many.size).toBe(40)
})
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm test --project unit tests/search/search.test.ts`
Expected: FAIL, cannot find `../../src/search/index.ts`.

- [ ] **Step 4: Write `src/search/normalize.ts` and `src/search/index.ts`**

`SearchIndex` wraps the MiniSearch instance; the instance itself is not exported. The values MiniSearch hands back are untyped: read `text`, `kind` and `length` through `typeof` checks, not casts.

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test --project unit tests/search/search.test.ts`
Expected: 13 tests pass: two, the eight rows of the table, and three.

- [ ] **Step 6: Add the catalog keys**

Add the four keys to `src/i18n/locales/en/ui.json`.

Run: `pnpm run i18n:types`
Expected: exits 0.

- [ ] **Step 7: Write the failing test `tests/ui/search.browser.test.tsx`**

```tsx
import { Suspense } from "react"
import { afterEach, expect, test } from "vitest"
import { page, userEvent } from "vitest/browser"
import { render } from "vitest-browser-react"
import "../../src/index.css"
import "../../src/i18n/i18n.ts"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import type { SearchEntry } from "../../src/search/index.ts"
import { SearchBox } from "../../src/ui/SearchBox.tsx"

const ENTRIES: ReadonlyArray<SearchEntry> = [
  { id: "fixture-land/RoadSign/fixture_crossing", text: "Fixture Crossing", kind: "feature" },
  { id: "fixture-land/RoadSign/fixture_mill", text: "Fixture Mill", kind: "feature" },
  { id: "fixture-land/Harbor/old_quay", text: "Old Quay", kind: "feature" },
]
const chosen: Array<string> = []
afterEach(() => {
  chosen.length = 0
})
const mount = () =>
  render(
    <Suspense fallback={null}>
      <button>elsewhere</button>
      <SearchBox entries={ENTRIES} onChoose={(entry) => chosen.push(entry.id)} />
    </Suspense>,
  )
const field = () => page.getByRole("combobox", { name: en.search.label })
const options = (): Array<string | null> =>
  page
    .getByRole("option")
    .elements()
    .map((option) => option.textContent)
const option = (name: string) => page.getByRole("option", { name })

test("typing lists the matching places, best first, with the first one active", async () => {
  await mount()
  await expect.element(field()).toHaveAttribute("aria-expanded", "false")
  await expect.element(field()).toHaveAttribute("placeholder", en.search.placeholder)
  await field().fill("fixture")
  await expect.element(page.getByRole("listbox", { name: en.search.results })).toBeVisible()
  expect(options()).toEqual(["Fixture Mill", "Fixture Crossing"])
  await expect.element(option("Fixture Mill")).toHaveAttribute("aria-selected", "true")
  await expect.element(option("Fixture Crossing")).toHaveAttribute("aria-selected", "false")
  await expect.element(field()).toHaveAttribute("aria-expanded", "true")
  expect(field().element().getAttribute("aria-activedescendant")).toBe(option("Fixture Mill").element().id)
  expect(field().element().getAttribute("aria-controls")).toBe(page.getByRole("listbox").element().id)
})

test("Down and Up move through the results without leaving them, and Enter chooses", async () => {
  await mount()
  await field().fill("fixture")
  await userEvent.keyboard("{ArrowDown}")
  await expect.element(option("Fixture Crossing")).toHaveAttribute("aria-selected", "true")
  await userEvent.keyboard("{ArrowDown}")
  await expect.element(option("Fixture Crossing")).toHaveAttribute("aria-selected", "true")
  await userEvent.keyboard("{ArrowUp}{ArrowUp}")
  await expect.element(option("Fixture Mill")).toHaveAttribute("aria-selected", "true")
  await userEvent.keyboard("{ArrowDown}{Enter}")
  expect(chosen).toEqual(["fixture-land/RoadSign/fixture_crossing"])
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument()
  await expect.element(field()).toHaveValue("Fixture Crossing")
  await expect.element(field()).toHaveFocus()
})

test("a click on a result chooses it", async () => {
  await mount()
  await field().fill("quay")
  await option("Old Quay").click()
  expect(chosen).toEqual(["fixture-land/Harbor/old_quay"])
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument()
})

test("a misspelt and a half-typed name still find the place", async () => {
  await mount()
  await field().fill("crosing")
  await expect.element(option("Fixture Crossing")).toBeVisible()
  expect(options()).toEqual(["Fixture Crossing"])
  await field().fill("fixture cro")
  await expect.poll(options).toEqual(["Fixture Crossing"])
})

test("no match says so, Enter then chooses nothing, and Escape clears the field", async () => {
  await mount()
  await field().fill("zzzz")
  await expect.element(page.getByRole("status")).toHaveTextContent(en.search.noResults)
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument()
  await userEvent.keyboard("{Enter}")
  expect(chosen).toEqual([])
  await userEvent.keyboard("{Escape}")
  await expect.element(field()).toHaveValue("")
  await expect.element(page.getByRole("status")).not.toBeInTheDocument()
})

test("the slash key focuses the field from elsewhere and is an ordinary character inside it", async () => {
  await mount()
  await page.getByRole("button", { name: "elsewhere" }).click()
  await userEvent.keyboard("/")
  await expect.element(field()).toHaveFocus()
  await expect.element(field()).toHaveValue("")
  await userEvent.keyboard("a/b")
  await expect.element(field()).toHaveValue("a/b")
})

test("the search box was compiled by React Compiler", () => {
  expect(SearchBox.toString()).toContain("$[")
})
```

"Fixture Mill" comes before "Fixture Crossing" for the query `fixture` because the settings favour the shorter name.

- [ ] **Step 8: Run the test to verify it fails**

Run: `pnpm test --project browser tests/ui/search.browser.test.tsx`
Expected: FAIL, cannot find `../../src/ui/SearchBox.tsx`.

- [ ] **Step 9: Write `src/ui/SearchBox.tsx`**

- [ ] **Step 10: Run the test to verify it passes**

Run: `pnpm test --project browser tests/ui/search.browser.test.tsx`
Expected: 7 tests pass.

- [ ] **Step 11: Add the failing region tests to `tests/routes/region-pins.browser.test.tsx`**

Make `/// <reference types="@vitest/browser-playwright" />` the first line of the file, import `cdp` and `userEvent` from `vitest/browser` beside `page`, add `await cdp().send("Emulation.setEmulatedMedia", { features: [] })` to `afterEach`, and add:

```tsx
const chooseCrossing = async (): Promise<void> => {
  await expect.element(showing(5, 6)).toBeVisible()
  await page.getByRole("combobox", { name: en.search.label }).fill("crossing")
  await expect.element(page.getByRole("option", { name: "Fixture Crossing" })).toBeVisible()
  await userEvent.keyboard("{Enter}")
}

test("choosing a search result with the keyboard selects the place and centres the map on it", async () => {
  await open("/fixture-land?x=-100&y=-100&res=2")
  const entries = history.length
  await chooseCrossing()
  await expect.poll(sel).toBe(CROSSING)
  await expect.poll(() => location.search.startsWith("?x=100&y=50&res=2&sel=")).toBe(true)
  await expect.element(card().getByRole("heading", { level: 3, name: "Fixture Crossing" })).toBeVisible()
  expect(history.length).toBe(entries)
})

test("with reduced motion the map also ends on the chosen place", async () => {
  await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] })
  await open("/fixture-land?x=-100&y=-100&res=2")
  await chooseCrossing()
  await expect.poll(sel).toBe(CROSSING)
  await expect.poll(() => location.search.startsWith("?x=100&y=50&res=2&sel=")).toBe(true)
})

test("a pin without a name of its own is not in the search", async () => {
  await open("/fixture-land?x=0&y=0&res=2")
  await expect.element(showing(5, 6)).toBeVisible()
  await page.getByRole("combobox", { name: en.search.label }).fill("signpost")
  await expect.element(page.getByRole("status")).toHaveTextContent(en.search.noResults)
})
```

Run: `pnpm test --project browser tests/routes/region-pins.browser.test.tsx`
Expected: FAIL: the three new tests find no combobox.

- [ ] **Step 12: Change the camera effect in `AtlasMap.tsx` and wire the search into `Region.tsx`**

- [ ] **Step 13: Run the checks**

Run: `pnpm test --project browser tests/routes tests/map`
Expected: 11 tests pass in `region-pins.browser.test.tsx`; the tests of `atlas-map.browser.test.tsx` and `region.browser.test.tsx` pass unchanged. The reduced-motion test is the one that fails if the camera effect still depends on the camera object.

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run i18n:check`
Expected: all pass.

- [ ] **Step 14: Commit**

```bash
git add package.json pnpm-lock.yaml src tests/search tests/ui/search.browser.test.tsx tests/routes/region-pins.browser.test.tsx
git commit -m "feat: find a place by name"
```

---

### Task 11: Footprints, the floor preview and the interior dialog

Prototype, 2026-12-08, in the scratch project of Task 9:

- The footprint test and the dialog test below passed against throwaway implementations, with a stand-in for `t`.
- A shadcn `Dialog` whose `open` prop is driven from outside, with its content rendered only while open, closes on Escape through `onOpenChange(false)` and returns focus to the element that had it, a plain button or the map's element.
- A footprint filled with `rgba(0,0,0,0.01)` is found by `getFeaturesAtPixel` anywhere inside its outline; without a fill only the outline is.
- On a page with the map, the layers and the handlers of Task 8: a click on an entrance opened the dialog and Escape put focus back on the map; Enter on the map then opened it again, once the Enter handler prevented the default action; hovering the middle of the map showed the preview and hovering another element hid it; a synthetic touch tap pinned a preview whose Open button opened the dialog.

Not prototyped: the wiring in `Region.tsx`, the region test and the end-to-end test, which need Plan 03's code and the built fixture data.

**Files:**
- Create: `src/interiors/footprints.ts`, `src/interiors/FootprintLayer.tsx`, `src/interiors/FloorPreview.tsx`, `src/interiors/InteriorDialog.tsx`, `e2e/catalog.ts`, `e2e/interiors.spec.ts`
- Modify: `src/routes/Region.tsx`, `src/i18n/locales/en/ui.json`, `src/i18n/resources.d.ts`
- Test: `tests/interiors/footprints.browser.test.ts`, `tests/interiors/dialog.browser.test.tsx`, `tests/routes/region-interiors.browser.test.tsx`

**Interfaces:**
- Consumes: `InteriorIndex`, `Interior`, `InteriorFloor`, `FloorId` from the schema; `findFloor`, `entranceFloors`, `isMapped`, `worldToFloor` from Task 3; `interiorsAtom` from Task 5; `FOOTPRINT_OVERLAY`, `PreviewTarget` from Task 8; `FeatureCard`, `MapInteractions` from Task 9; `featureLabel`; `Button`, `Dialog`, `DialogContent`, `DialogTitle`, `DialogDescription` from Task 1.
- Produces, from `src/interiors/footprints.ts`:

  ```ts
  export const FOOTPRINT_STROKE = "#52525b"
  export function createFootprintLayer(index: InteriorIndex): VectorLayer<VectorSource<OlFeature<Polygon>>>
  ```

  One polygon for each floor of each interior: its ring is the floor's `footprint` with the first point repeated at the end, its ID the floor's ID, and its property `minZ` the floor's. The layer has `zIndex: 10`, below the pins, the property `overlay` set to `FOOTPRINT_OVERLAY`, and one style: a fill of `rgba(0,0,0,0.01)` and a stroke of `FOOTPRINT_STROKE`, 1 px wide.

- Produces, from `src/interiors/FootprintLayer.tsx`: `export function FootprintLayer(props: { readonly index: InteriorIndex }): null`, in the form of `FeatureLayer`: the layer is made once in `useState`, an effect adds it to `useMap()` and removes it, and the caller gives the component the region ID as `key`.

- Produces, from `src/interiors/InteriorDialog.tsx`:

  ```ts
  export type OpenFloor = NonNullable<ReturnType<typeof findFloor>>   // the interior, the floor and its number
  export function FloorPicture(props: { readonly open: OpenFloor; readonly baseUrl: string }): React.ReactNode
  export function InteriorDialog(props: {
    readonly open: OpenFloor | undefined           // undefined: closed
    readonly baseUrl: string                       // the region's baseUrl; picture paths are relative to it
    readonly name: string | undefined              // shown as the title; undefined: the catalog's title
    readonly onFloorChange: (floor: FloorId) => void
    readonly onClose: () => void
  }): React.ReactNode
  ```

  - `InteriorDialog` always renders `<Dialog open={props.open !== undefined} onOpenChange={(next) => { if (!next) props.onClose() }}>`, and inside it, only while open, `<DialogContent showCloseButton={false}>` at most 720 px wide. The root stays mounted so that the dialog can return focus when it closes.
  - In the content: `<DialogTitle>` with `props.name ?? t("interior.title")`; `<DialogDescription>` with `interior.description`; when the interior has more than one floor, a `<div role="group">` named `interior.floors` with one `Button` for each floor in stored order, labelled `interior.floor` with its number, with `aria-pressed` true on the open floor, calling `onFloorChange` with the floor's ID; then `<FloorPicture>`; then a `Button` with `interior.close` that calls `onClose`.
  - `FloorPicture` of a floor without an image is a paragraph with `interior.missing`. Otherwise it is a `relative` box holding `<img src={baseUrl + image.path} width={image.width} height={image.height} alt={t("interior.imageAlt", { number })} />` and one marker for each entrance of the interior whose `floorId` is this floor and whose pixel, from `worldToFloor(floor, entrance.position)`, lies inside the picture. A marker is a `<span role="img">` named `interior.entrance`, positioned with `left` and `top` in percent of the picture's size, carrying the pixel rounded to one decimal in `data-u` and `data-v`. An entrance linked as `nearest` usually lies outside the picture and is not drawn.

- Produces, from `src/interiors/FloorPreview.tsx`:

  ```ts
  export const PREVIEW_OFFSET = 12
  export function FloorPreview(props: {
    readonly found: OpenFloor
    readonly baseUrl: string
    readonly clientX: number
    readonly clientY: number
    readonly pinned: boolean
    readonly onOpen: () => void
  }): React.ReactNode
  ```

  A `<figure>` named `interior.preview`, with `position: fixed`, `left` and `top` the client position plus `PREVIEW_OFFSET`, and `pointer-events: none` unless pinned, so that it can never come between the pointer and the map and end the hover that shows it. It holds `<FloorPicture open={found} baseUrl={baseUrl} />`, so the picture, its `alt`, the entrance marks and the missing state are the dialog's; a `<figcaption>` with `interior.description`; and, when pinned, a `Button` with `feature.open` that calls `onOpen`.

- Modifies `src/routes/Region.tsx`:
  - It reads `useAtomValue(interiorsAtom(id))`. While the index is loading, and when it has failed, the page behaves as if the region had no interiors: no footprints, no entrance has a floor, and `floor` opens nothing. Plan 03's region tests serve no interiors file and must keep passing.
  - `floors` is `entranceFloors(index)` of the loaded index, and an empty map otherwise. Inside `<AtlasMap>`, `<FootprintLayer key={id} index={index} />` once the index is loaded.
  - The preview is page state: `const [preview, setPreview] = useState<PreviewTarget>()`.
  - `<MapInteractions>` now gets `floorOf={(feature) => floors.get(feature)}`, `onOpen={(floor, feature) => setSearch(feature === undefined ? { floor } : { sel: feature, floor })}`, `onPreview={setPreview}` and an `onEnter` that calls `setSearch({ floor })` with the floor of the selected feature when it has one.
  - The card's `onOpen` is `() => setSearch({ floor })` for a selected feature with a floor, and `undefined` otherwise.
  - `<FloorPreview>` is rendered when `preview` is set and `findFloor(index, preview.floor)` finds the floor. Its `onOpen` clears the preview and calls `setSearch({ floor: preview.floor })`.
  - `<InteriorDialog open={search.floor === undefined ? undefined : findFloor(index, search.floor)} …>`. `name` is the label of the selected feature when that feature is one of the open interior's entrances. `onFloorChange` is `setSearch({ floor }, { replace: true })` and `onClose` is `setSearch({ floor: undefined }, { replace: true })`.
  - History: opening a floor adds an entry, so Back closes the dialog. Changing the floor and closing replace the entry. `floor` works without `sel`. A `floor` the index does not know opens nothing and stays in the URL.
- Catalog keys added: `interior.title` "Floor plan", `interior.description` "Floor {{number}} of {{total}}", `interior.floors` "Floors", `interior.floor` "Floor {{number}}", `interior.imageAlt` "Plan of floor {{number}}", `interior.missing` "The game has no plan of this floor.", `interior.entrance` "Entrance", `interior.close` "Close", `interior.preview` "Floor plan preview".

- [ ] **Step 1: Add the catalog keys**

Add the nine keys to `src/i18n/locales/en/ui.json`.

Run: `pnpm run i18n:types`
Expected: exits 0.

- [ ] **Step 2: Write the failing test `tests/interiors/footprints.browser.test.ts`**

```ts
import { Schema } from "effect"
import { expect, test } from "vitest"
import { Interior, InteriorFloor, InteriorIndex } from "../../src/data/schema.ts"
import { createFootprintLayer } from "../../src/interiors/footprints.ts"
import { FOOTPRINT_OVERLAY } from "../../src/map/selection.ts"

const rect = (minX: number, minY: number, maxX: number, maxY: number) => [
  { x: minX, y: minY },
  { x: maxX, y: minY },
  { x: maxX, y: maxY },
  { x: minX, y: maxY },
]
const floor = (id: string, footprint: typeof InteriorFloor.Encoded["footprint"], minZ: number, maxZ: number): typeof InteriorFloor.Encoded => ({ id, name: "", centre: { x: 0, y: 0 }, yaw: 0, metresPerPixel: 0.125, footprint, minZ, maxZ })
const interior = (id: string, floors: ReadonlyArray<typeof InteriorFloor.Encoded>): typeof Interior.Encoded => ({
  id,
  kind: "component",
  tags: [],
  position: { x: 0, y: 0, z: 0 },
  expansion: "base",
  floors,
  entrances: [],
  source: { bundle: "startup.bundle", depotPath: "levels/fixture_land/a.w2l", recordIndex: 1, contentHash: "0123456789abcdef" },
  evidence: { placement: "component-position", footprint: "stored", entrances: "position" },
})
const index = (interiors: ReadonlyArray<typeof Interior.Encoded>): InteriorIndex => Schema.decodeSync(InteriorIndex)({ region: "fixture-land", interiors })

test("each floor becomes one closed outline with its ID and its lowest height", () => {
  const layer = createFootprintLayer(
    index([
      interior("cave", [floor("cave.t", rect(-110, -120, -50, -80), -5, 5)]),
      interior("house", [floor("house.1", rect(-103, -153, -97, -147), 20, 22.75), floor("house.2", rect(-104, -154, -96, -146), 23, 26)]),
    ]),
  )
  const source = layer.getSource()!
  expect(
    source
      .getFeatures()
      .map((footprint) => `${footprint.getId()} from ${footprint.get("minZ")}`)
      .sort(),
  ).toEqual(["cave.t from -5", "house.1 from 20", "house.2 from 23"])
  expect(source.getFeatureById("cave.t")?.getGeometry()?.getCoordinates()).toEqual([
    [
      [-110, -120],
      [-50, -120],
      [-50, -80],
      [-110, -80],
      [-110, -120],
    ],
  ])
  expect([layer.get("overlay"), FOOTPRINT_OVERLAY, layer.getZIndex()]).toEqual(["footprints", "footprints", 10])
})

test("an index without interiors gives an empty layer", () => {
  expect(createFootprintLayer(index([])).getSource()?.getFeatures()).toEqual([])
})
```

- [ ] **Step 3: Write the failing test `tests/interiors/dialog.browser.test.tsx`**

```tsx
import { Schema } from "effect"
import { Suspense, useState } from "react"
import { afterEach, expect, test } from "vitest"
import { page, userEvent } from "vitest/browser"
import { render } from "vitest-browser-react"
import "../../src/index.css"
import "../../src/i18n/i18n.ts"
import { FloorId, Interior, InteriorEntrance, InteriorFloor, InteriorIndex } from "../../src/data/schema.ts"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import { FloorPreview } from "../../src/interiors/FloorPreview.tsx"
import { InteriorDialog } from "../../src/interiors/InteriorDialog.tsx"
import { findFloor } from "../../src/interiors/model.ts"

const rect = (minX: number, minY: number, maxX: number, maxY: number) => [
  { x: minX, y: minY },
  { x: maxX, y: minY },
  { x: maxX, y: maxY },
  { x: minX, y: maxY },
]
const floor = (id: string, name: string, centre: { x: number; y: number }, yaw: number, footprint: typeof InteriorFloor.Encoded["footprint"], minZ: number, maxZ: number, size?: readonly [number, number]): typeof InteriorFloor.Encoded => ({
  id,
  name,
  centre,
  yaw,
  metresPerPixel: 0.125,
  footprint,
  minZ,
  maxZ,
  ...(size === undefined ? {} : { image: { path: `floors-0/${name}.webp`, width: size[0], height: size[1] } }),
})
const entrance = (tag: string, floorId: string, x: number, y: number, z: number, link: "inside" | "nearest", distance: number): typeof InteriorEntrance.Encoded => ({
  featureId: `fixture-land/Entrance/${tag}`,
  floorId,
  position: { x, y, z },
  link,
  distance,
})
const interior = (id: string, floors: ReadonlyArray<typeof InteriorFloor.Encoded>, entrances: ReadonlyArray<typeof InteriorEntrance.Encoded>): typeof Interior.Encoded => ({
  id,
  kind: "component",
  tags: [],
  position: { x: 0, y: 0, z: 0 },
  expansion: "base",
  floors,
  entrances,
  source: { bundle: "startup.bundle", depotPath: "levels/fixture_land/a.w2l", recordIndex: 1, contentHash: "0123456789abcdef" },
  evidence: { placement: "component-position", footprint: "stored", entrances: "position" },
})
const INDEX = Schema.decodeSync(InteriorIndex)({
  region: "fixture-land",
  interiors: [
    interior(
      "cave",
      [floor("cave.t", "fixture_cave", { x: -80, y: -100 }, 0, rect(-110, -120, -50, -80), -5, 5, [480, 320])],
      [entrance("fixture_cave_back", "cave.t", -80, -74, 13, "nearest", 10), entrance("fixture_cave_mouth", "cave.t", -108, -100, 0, "inside", 0)],
    ),
    interior(
      "house",
      [
        floor("house.1", "fixture_house_1", { x: -100, y: -150 }, 90, rect(-103, -153, -97, -147), 20, 22.75, [48, 48]),
        floor("house.2", "fixture_house_2", { x: -100, y: -150 }, 90, rect(-104, -154, -96, -146), 23, 26, [64, 64]),
      ],
      [entrance("fixture_house_door", "house.1", -100, -152, 21, "inside", 0)],
    ),
    interior("lost", [floor("lost.t", "fixture_missing", { x: -180, y: -180 }, 0, rect(-190, -190, -170, -170), 0, 4)], []),
  ],
})
const BASE = "/data/regions/fixture-land/"
const id = (text: string): FloorId => Schema.decodeSync(FloorId)(text)
const fill = (text: string, values: Readonly<Record<string, string | number>>): string => text.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => String(values[key]))
const log: Array<string> = []
afterEach(() => {
  log.length = 0
})

function Harness({ first, name }: { first: string | undefined; name?: string }) {
  const [open, setOpen] = useState(first)
  return (
    <Suspense fallback={null}>
      <button onClick={() => setOpen("house.2")}>opener</button>
      <InteriorDialog
        open={open === undefined ? undefined : findFloor(INDEX, id(open))}
        baseUrl={BASE}
        name={name}
        onFloorChange={(next) => {
          log.push(`floor:${next}`)
          setOpen(next)
        }}
        onClose={() => {
          log.push("close")
          setOpen(undefined)
        }}
      />
    </Suspense>
  )
}
const preview = (floorId: string, pinned: boolean) => (
  <Suspense fallback={null}>
    <FloorPreview found={findFloor(INDEX, id(floorId))!} baseUrl={BASE} clientX={100} clientY={60} pinned={pinned} onOpen={() => log.push("open")} />
  </Suspense>
)
const dialog = (name: string = en.interior.title) => page.getByRole("dialog", { name })
const floorButton = (number: number) => page.getByRole("button", { name: fill(en.interior.floor, { number }) })
const picture = (number: number) => page.getByRole("img", { name: fill(en.interior.imageAlt, { number }) })
const marks = (): Array<Array<string | null>> =>
  page
    .getByRole("img", { name: en.interior.entrance })
    .elements()
    .map((mark) => [mark.getAttribute("data-u"), mark.getAttribute("data-v")])

test("closed, no dialog is rendered", async () => {
  await render(<Harness first={undefined} />)
  await expect.element(page.getByRole("button", { name: "opener" })).toBeVisible()
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
})

test("the dialog shows the floor it is given, not the first one", async () => {
  await render(<Harness first="house.2" />)
  await expect.element(dialog()).toBeVisible()
  await expect.element(dialog()).toHaveAccessibleDescription(fill(en.interior.description, { number: 2, total: 2 }))
  await expect.element(page.getByRole("group", { name: en.interior.floors })).toBeVisible()
  await expect.element(floorButton(2)).toHaveAttribute("aria-pressed", "true")
  await expect.element(floorButton(1)).toHaveAttribute("aria-pressed", "false")
  await expect.element(picture(2)).toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_2.webp")
  await expect.element(picture(2)).toHaveAttribute("width", "64")
  expect(marks()).toEqual([])
})

test("choosing another floor reports it and shows that floor with its entrance", async () => {
  await render(<Harness first="house.2" />)
  await floorButton(1).click()
  expect(log).toEqual(["floor:house.1"])
  await expect.element(picture(1)).toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_1.webp")
  await expect.element(floorButton(1)).toHaveAttribute("aria-pressed", "true")
  await expect.element(picture(2)).not.toBeInTheDocument()
  expect(marks()).toEqual([["8", "24"]])
})

test("an entrance outside the picture is not drawn, and a single floor has no floor buttons", async () => {
  await render(<Harness first="cave.t" name="Fixture Cave" />)
  await expect.element(dialog("Fixture Cave")).toBeVisible()
  await expect.element(picture(1)).toHaveAttribute("height", "320")
  expect(marks()).toEqual([["16", "160"]])
  await expect.element(page.getByRole("group", { name: en.interior.floors })).not.toBeInTheDocument()
})

test("a floor without a picture shows the missing state", async () => {
  await render(<Harness first="lost.t" />)
  await expect.element(dialog()).toBeVisible()
  await expect.element(page.getByText(en.interior.missing)).toBeVisible()
  await expect.element(picture(1)).not.toBeInTheDocument()
})

test("Escape closes the dialog and returns focus to where it was, and so does Close", async () => {
  await render(<Harness first={undefined} />)
  const opener = page.getByRole("button", { name: "opener" })
  await opener.click()
  await expect.element(dialog()).toBeVisible()
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  expect(log).toEqual(["close"])
  await expect.element(opener).toHaveFocus()
  await opener.click()
  await page.getByRole("button", { name: en.interior.close }).click()
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  expect(log).toEqual(["close", "close"])
  await expect.element(opener).toHaveFocus()
})

test("a hover preview shows the floor beside the pointer and lets the pointer through", async () => {
  await render(preview("house.2", false))
  const figure = page.getByRole("figure", { name: en.interior.preview })
  await expect.element(figure).toBeVisible()
  await expect.element(picture(2)).toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_2.webp")
  await expect.element(page.getByText(fill(en.interior.description, { number: 2, total: 2 }))).toBeVisible()
  const style = getComputedStyle(figure.element())
  expect([style.position, style.left, style.top, style.pointerEvents]).toEqual(["fixed", "112px", "72px", "none"])
  await expect.element(page.getByRole("button", { name: en.feature.open })).not.toBeInTheDocument()
})

test("a pinned preview has an Open button, and a floor without a picture says so", async () => {
  await render(preview("lost.t", true))
  await expect.element(page.getByRole("figure", { name: en.interior.preview })).toBeVisible()
  await expect.element(page.getByText(en.interior.missing)).toBeVisible()
  await page.getByRole("button", { name: en.feature.open }).click()
  expect(log).toEqual(["open"])
})

test("the dialog was compiled by React Compiler", () => {
  expect(InteriorDialog.toString()).toContain("$[")
})
```

The entrance of the house lies at (−100, −152); with the floor turned 90° and 0.125 m per pixel that is pixel (8, 24) of the 48 × 48 picture, as in Task 3's `worldToFloor` test. The cave's back entrance maps to (240, −48), above the picture. The pictures are not served in this test; an `<img>` with an `alt` and a size is in the page whether or not it loads.

- [ ] **Step 4: Run the tests to verify they fail**

Run: `pnpm test --project browser tests/interiors`
Expected: FAIL, cannot find `../../src/interiors/footprints.ts` and `../../src/interiors/FloorPreview.tsx`.

- [ ] **Step 5: Write `footprints.ts`, `FootprintLayer.tsx`, `InteriorDialog.tsx` and `FloorPreview.tsx`**

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm test --project browser tests/interiors`
Expected: 2 and 9 tests pass.

- [ ] **Step 7: Write the failing test `tests/routes/region-interiors.browser.test.tsx`**

```tsx
import { AtomRegistry } from "effect/reactivity"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { render } from "vitest-browser-react"
import "../../src/index.css"
import { App } from "../../src/App.tsx"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import { createAppRouter } from "../../src/router.tsx"

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
// Levels of 1 and 0.5 m per pixel, so the view may go down to 0.25. At 0.5 a cluster spans 20 m and the two entrances, 52 m apart, stay separate.
const LEVELS = [
  { z: 0, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [] },
  { z: 1, minX: 0, maxX: 3, minY: 0, maxY: 3, absent: [] },
]
const layerOf = (kind: string) => ({ _tag: "Available", kind, urlTemplate: `tiles/${kind}-0000000000000000/{z}/{x}/{y}.webp`, tileSize: 256, origin: { x: -256, y: 256 }, resolutions: [1, 0.5], levels: LEVELS })
const pin = (tag: string, pinType: string, x: number, y: number, z: number, extra: Readonly<Record<string, unknown>> = {}) => ({
  id: `fixture-land/${pinType}/${tag}`,
  sourceTag: tag,
  kind: "pin",
  pinType,
  position: { x, y, z },
  expansion: "base",
  source: { bundle: "startup.bundle", depotPath: "game/hub_pins/fixture_land.w2em", recordIndex: 0, contentHash: "0123456789abcdef" },
  ...extra,
})
const MOUTH = "fixture-land/Entrance/fixture_cave_mouth"
const DOOR = "fixture-land/Entrance/fixture_house_door"
const rect = (minX: number, minY: number, maxX: number, maxY: number) => [
  { x: minX, y: minY },
  { x: maxX, y: minY },
  { x: maxX, y: maxY },
  { x: minX, y: maxY },
]
const floor = (id: string, name: string, centre: { x: number; y: number }, yaw: number, footprint: ReadonlyArray<unknown>, minZ: number, maxZ: number, size?: readonly [number, number]) => ({
  id,
  name,
  centre,
  yaw,
  metresPerPixel: 0.125,
  footprint,
  minZ,
  maxZ,
  ...(size === undefined ? {} : { image: { path: `floors-0/${name}.webp`, width: size[0], height: size[1] } }),
})
const interior = (id: string, floors: ReadonlyArray<unknown>, entrances: ReadonlyArray<unknown>) => ({
  id,
  kind: "component",
  tags: [],
  position: { x: 0, y: 0, z: 0 },
  expansion: "base",
  floors,
  entrances,
  source: { bundle: "startup.bundle", depotPath: "levels/fixture_land/a.w2l", recordIndex: 1, contentHash: "0123456789abcdef" },
  evidence: { placement: "component-position", footprint: "stored", entrances: "position" },
})
const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [{ id: "fixture-land", manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json", nameStringIds: ["9000000"] }],
    locales: [{ tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" }],
    coverage: "data/coverage.dddddddddddddddd.json",
    legend: "data/legend.eeeeeeeeeeeeeeee.json",
  },
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": {
    id: "fixture-land",
    gameWorld: "fixture_land",
    bounds: { minX: -256, minY: -256, maxX: 256, maxY: 256 },
    layers: [layerOf("regional"), layerOf("outdoor")],
    controlPoints: [],
    files: { features: "features.ffffffffffffffff.json", interiors: "interiors.9999999999999999.json" },
  },
  "/data/regions/fixture-land/features.ffffffffffffffff.json": {
    region: "fixture-land",
    features: [
      pin("fixture_crossing", "RoadSign", 100, 50, 0, { nameStringId: "9000001" }),
      pin("fixture_cave_mouth", "Entrance", -108, -100, 0),
      pin("fixture_house_door", "Entrance", -100, -152, 21),
    ],
  },
  "/data/regions/fixture-land/interiors.9999999999999999.json": {
    region: "fixture-land",
    interiors: [
      interior(
        "cave",
        [floor("cave.t", "fixture_cave", { x: -80, y: -100 }, 0, rect(-110, -120, -50, -80), -5, 5, [480, 320])],
        [{ featureId: MOUTH, floorId: "cave.t", position: { x: -108, y: -100, z: 0 }, link: "inside", distance: 0 }],
      ),
      interior(
        "house",
        [
          floor("house.1", "fixture_house_1", { x: -100, y: -150 }, 90, rect(-103, -153, -97, -147), 20, 22.75, [48, 48]),
          floor("house.2", "fixture_house_2", { x: -100, y: -150 }, 90, rect(-104, -154, -96, -146), 23, 26, [64, 64]),
        ],
        [{ featureId: DOOR, floorId: "house.1", position: { x: -100, y: -152, z: 21 }, link: "inside", distance: 0 }],
      ),
      interior("lost", [floor("lost.t", "fixture_missing", { x: -180, y: -180 }, 0, rect(-190, -190, -170, -170), 0, 4)], []),
    ],
  },
  "/data/legend.eeeeeeeeeeeeeeee.json": {
    pinTypes: [{ pinType: "Entrance", nameStringId: "9000200" }, { pinType: "RoadSign", nameStringId: "9000201" }],
    categories: [{ id: "general" }, { id: "exploration" }, { id: "buffs" }, { id: "other" }, { id: "hidden" }],
  },
  "/data/strings/en.cccccccccccccccc.json": { locale: "en", strings: { "9000000": "Fixture Land", "9000001": "Fixture Crossing", "9000200": "Entrance", "9000201": "Signpost" } },
}

let start = ""
beforeEach(async () => {
  start = location.href
  localStorage.clear()
  await page.viewport(1280, 800)
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input)
    return url in FILES ? new Response(JSON.stringify(FILES[url])) : new Response("no", { status: 404 })
  })
  const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (this: HTMLImageElement, value: string) {
    descriptor.set!.call(this, value.includes("/tiles/") ? PIXEL : value)
  })
})
afterEach(async () => {
  vi.restoreAllMocks()
  history.replaceState(null, "", start)
  await page.viewport(414, 896)
})
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const fill = (text: string, values: Readonly<Record<string, string | number>>): string => text.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => String(values[key]))
const map = () => page.getByRole("application", { name: en.map.label })
const param = (name: string): string | null => new URLSearchParams(location.search).get(name)
const dialog = (name: string = en.interior.title) => page.getByRole("dialog", { name })
const floorButton = (number: number) => page.getByRole("button", { name: fill(en.interior.floor, { number }) })
const picture = (number: number) => page.getByRole("img", { name: fill(en.interior.imageAlt, { number }) })
const figure = () => page.getByRole("figure", { name: en.interior.preview })
const card = () => page.getByRole("region", { name: en.feature.card })
/** Opens the page and waits until the pins and the footprints are drawn: the panel shows the counts once the features are there, and the layers draw a frame later. */
const open = async (url: string): Promise<void> => {
  history.replaceState(null, "", url)
  await render(<App router={createAppRouter()} registry={AtomRegistry.make()} />)
  await expect.element(page.getByText(fill(en.filters.showing, { visible: 3, total: 3 }))).toBeVisible()
  await wait(300)
}
const repeatUntil = async (act: () => Promise<void> | void, done: () => boolean): Promise<void> => {
  for (let attempt = 0; attempt < 5 && !done(); attempt++) {
    await act()
    await wait(500)
  }
  expect(done()).toBe(true)
}
const tapMap = (): void => {
  const box = map().element().getBoundingClientRect()
  const init = { bubbles: true, cancelable: true, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2, pointerId: 7, pointerType: "touch", isPrimary: true, button: 0 }
  map().element().querySelector(".ol-viewport")?.dispatchEvent(new PointerEvent("pointerdown", init))
  document.dispatchEvent(new PointerEvent("pointerup", init))
}

test("a URL with a floor opens the dialog on that floor, and another floor replaces it in the URL", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5&floor=house.2")
  await expect.element(dialog()).toBeVisible()
  await expect.element(floorButton(2)).toHaveAttribute("aria-pressed", "true")
  await expect.element(picture(2)).toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_2.webp")
  expect(param("sel")).toBeNull()
  const entries = history.length
  await floorButton(1).click()
  await expect.poll(() => param("floor")).toBe("house.1")
  await expect.element(picture(1)).toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_1.webp")
  expect(history.length).toBe(entries)
})

test("Escape closes the dialog and leaves the view and the selection, and the card opens it again", async () => {
  await open(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}&floor=house.1`)
  await expect.element(dialog("Entrance")).toBeVisible()
  const entries = history.length
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  await expect.poll(() => param("floor")).toBeNull()
  expect([param("x"), param("y"), param("res"), param("sel")]).toEqual(["-100", "-150", "0.5", DOOR])
  expect(history.length).toBe(entries)
  await card().getByRole("button", { name: en.feature.open }).click()
  await expect.element(dialog("Entrance")).toBeVisible()
  expect(param("floor")).toBe("house.1")
  expect(history.length).toBe(entries + 1)
})

test("a click on an entrance selects it and opens its floor; Escape puts focus back on the map and Enter opens it again", async () => {
  await open("/fixture-land?x=-108&y=-100&res=0.5")
  const entries = history.length
  await repeatUntil(
    () => map().click(),
    () => param("floor") === "cave.t",
  )
  expect(param("sel")).toBe(MOUTH)
  expect(history.length).toBe(entries + 1)
  await expect.element(dialog("Entrance")).toBeVisible()
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  await expect.element(map()).toHaveFocus()
  expect(param("sel")).toBe(MOUTH)
  await userEvent.keyboard("{Enter}")
  await expect.element(dialog("Entrance")).toBeVisible()
  expect(param("floor")).toBe("cave.t")
})

test("hovering a footprint shows the preview, and leaving the map hides it", async () => {
  await open("/fixture-land?x=-80&y=-100&res=0.5")
  await map().hover()
  await expect.element(figure()).toBeVisible()
  await expect.element(picture(1)).toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_cave.webp")
  await expect.element(page.getByRole("button", { name: en.feature.open })).not.toBeInTheDocument()
  await page.getByRole("combobox", { name: en.search.label }).hover()
  await expect.element(page.getByRole("figure")).not.toBeInTheDocument()
  expect(param("floor")).toBeNull()
})

test("a click on a footprint opens its floor without selecting anything", async () => {
  await open("/fixture-land?x=-80&y=-100&res=0.5")
  await repeatUntil(
    () => map().click(),
    () => param("floor") === "cave.t",
  )
  await expect.element(dialog()).toBeVisible()
  expect(param("sel")).toBeNull()
})

test("a touch tap on a footprint pins a preview whose Open button opens the floor", async () => {
  await open("/fixture-land?x=-80&y=-100&res=0.5")
  await repeatUntil(tapMap, () => figure().elements().length > 0)
  await figure().getByRole("button", { name: en.feature.open }).click()
  await expect.element(dialog()).toBeVisible()
  expect(param("floor")).toBe("cave.t")
  await expect.element(page.getByRole("figure")).not.toBeInTheDocument()
})

test("a floor without a picture shows the missing state", async () => {
  await open("/fixture-land?x=-180&y=-180&res=0.5&floor=lost.t")
  await expect.element(dialog()).toBeVisible()
  await expect.element(page.getByText(en.interior.missing)).toBeVisible()
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
})

test("a floor the region does not have opens nothing", async () => {
  await open("/fixture-land?x=0&y=0&res=0.5&floor=nowhere")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  await expect.element(map()).toBeVisible()
})
```

Notes for the expectations:

- The camera of each URL is centred on what the test clicks, taps or hovers, and `locator.click()` and `locator.hover()` act on the middle of the map element.
- `open` waits for the pins before a test clicks. Without the wait, a click in the third test could arrive before the entrance is drawn, hit the cave's footprint under it and open the floor without the selection.
- The dialog's name is "Entrance" when the selected feature is an entrance of the open interior: the pin has no name of its own and shows the name of its type.
- `param` reads through `URLSearchParams`, because the router percent-encodes the slashes of a feature ID.
- The stub of the image `src` setter differs from Plan 03's: it replaces tile addresses only. React 19 sets an `<img>`'s `src` through the same property, so Plan 03's stub would give every floor picture the one-pixel image as its address; this ran in a prototype on 2026-12-08. Nothing serves the pictures here, and the tests assert the address, not that the picture loaded.

- [ ] **Step 8: Run the test to verify it fails**

Run: `pnpm test --project browser tests/routes/region-interiors.browser.test.tsx`
Expected: FAIL: no dialog appears in the first test.

- [ ] **Step 9: Wire the footprints, the preview and the dialog into `Region.tsx`**

- [ ] **Step 10: Run the browser tests**

Run: `pnpm test --project browser tests/routes tests/interiors`
Expected: 8 tests pass in `region-interiors.browser.test.tsx`, 11 in `region-pins.browser.test.tsx` and 9 in `region.browser.test.tsx`; 2 and 9 in `tests/interiors`. Run `region-interiors.browser.test.tsx` three times in a row; all three runs must pass.

- [ ] **Step 11: Write `e2e/catalog.ts` and `e2e/interiors.spec.ts`**

`e2e/catalog.ts` is the one helper through which every end-to-end spec reads catalog text (Plan 05's journey imports it too). Its JSON import form was tested on 2026-12-08 in a scratch project with the repository's installed Playwright Test 1.65.2: a spec importing the helper passed, and effect-tsgo, oxlint and oxfmt accepted the file. `resolveJsonModule` in `tsconfig.json` types `en` from the file, so no `as` is needed.

```ts
import en from "../src/i18n/locales/en/ui.json" with { type: "json" }

/** The English catalog, for the accessible names an end-to-end test looks up. */
export { en }
```

```ts
import { expect, test } from "@playwright/test"
import { en } from "./catalog.ts"

const MOUTH = "fixture-land/Entrance/fixture_cave_mouth"
const CAVE_FLOOR = "C0000000-00000000-00000000-00000001.F0000000-00000000-00000000-000000FF"
const param = (url: string, name: string): string | null => new URL(url).searchParams.get(name)

test("an entrance's floor plan opens from its card with a real picture, and Back, a reload and Escape behave", async ({ page }) => {
  const pictures: Array<number> = []
  page.on("response", (response) => {
    if (/^\/data\/regions\/fixture-land\/floors-[0-9a-f]{16}\/fixture_cave\.webp$/.test(new URL(response.url()).pathname)) pictures.push(response.status())
  })
  await page.goto(`/fixture-land?x=-108&y=-100&res=2&sel=${MOUTH}`)
  const card = page.getByRole("region", { name: en.feature.card })
  await expect(card.getByRole("heading", { level: 3, name: "Entrance" })).toBeVisible()
  await card.getByRole("button", { name: en.feature.open }).click()
  const dialog = page.getByRole("dialog", { name: "Entrance" })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole("img", { name: en.interior.imageAlt.replace("{{number}}", "1") })).toBeVisible()
  await expect.poll(() => pictures).toEqual([200])
  expect(param(page.url(), "floor")).toBe(CAVE_FLOOR)

  await page.goBack()
  await expect(dialog).toBeHidden()
  expect(param(page.url(), "floor")).toBeNull()
  await page.goForward()
  await expect(dialog).toBeVisible()

  await page.reload()
  await expect(dialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  expect(param(page.url(), "floor")).toBeNull()
  expect(param(page.url(), "sel")).toBe(MOUTH)
})
```

The floor ID is the cave's entity GUID and its trigger's GUID from Task 4's fixture. "Entrance" is game text from the fixture's strings, not catalog text, so it stays a literal.

- [ ] **Step 12: Run the built fixture app**

Run: `pnpm run data:fixtures && pnpm run build && pnpm run test:e2e`
Expected: 6 tests pass: the five of Plans 01 to 03 and this one.

- [ ] **Step 13: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run i18n:check`
Expected: all pass.

```bash
git add src e2e/catalog.ts e2e/interiors.spec.ts tests/interiors tests/routes/region-interiors.browser.test.tsx
git commit -m "feat: preview and open the floor plan of a cave or building"
```

---

### Task 12: The Velen slice with one calibrated entrance and its floor

The calibrated entrance is the one the data sources document works through: the pin `cave_entrance_01` of the Crow's Perch werewolf lair, at world (−384.84, 571.74), which lands on pixel (397.9, 171.2) of the lair's 992 × 992 picture. Task 3 pins the arithmetic and Task 4 the extracted values; this task shows them in the running app.

Prototype, 2026-12-08, with `@playwright/test` 1.65.2 from Node: `chromium.launch()`, `browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })`, `page.touchscreen.tap(x, y)` on such a page arrives as a pointer event of type `touch`, `locator.boundingBox()`, `locator.getAttribute(name)` and `page.screenshot({ path })` behave as this task uses them. Not prototyped: the script against the real Velen data, which needs the code of this plan.

**Files:**
- Create: `tools/review/capture-pins-interiors.ts`
- Not committed: `reference/review/pins-interiors/*.png`

**Interfaces:**
- Consumes: the built app on a local preview server with real Velen data; the catalog `src/i18n/locales/en/ui.json`, imported `with { type: "json" }`, for every accessible name the script looks up.
- Produces: `node tools/review/capture-pins-interiors.ts --base-url <origin> --out <directory>`. It writes the twelve images of the table below, prints one line for each image and the line `entrance mark <data-u> <data-v>` for each of the two dialog captures, and exits 1 when a mark is not `397.9 171.2` or a step times out.

  ```ts
  const LAIR_FLOOR = "E58C00C1-4ACF4FBD-C97987B0-85FED6F7.61A9E9EF-452F6EE7-5855D2A4-7F117EF2"
  const LAIR_ENTRANCE = "velen-novigrad/Entrance/cave_entrance_01"
  const AT_ENTRANCE = "x=-384.84&y=571.74&res=0.5"
  const AT_LAIR = "x=-375.86&y=542&res=0.5"          // the middle of the lair's picture, away from the pin
  const SIZES = [
    { name: "desktop", options: { viewport: { width: 1920, height: 1080 } } },
    { name: "phone", options: { viewport: { width: 390, height: 844 }, hasTouch: true } },
  ]
  ```

  One new page for each capture, so that no capture depends on the one before it. `localStorage` is empty on each new page, so the filters are the defaults. After `page.goto`, wait for `page.waitForLoadState("networkidle")`.

  | Image, `<size>-<name>.png` | URL after `/velen-novigrad` | Then, before the screenshot |
  |---|---|---|
  | `overview` | none | Nothing: the fitted view, pins clustered |
  | `filters` | none | Phone: click the button named `filters.heading`. Both: click the first checkbox of the group named `filters.categories`, and wait for the `filters.showing` text to change |
  | `search` | none | Fill the combobox named `search.label` with `downwaren`, one letter short, and wait for the list box named `search.results` |
  | `selected` | `?` + `AT_ENTRANCE` + `&sel=` + `LAIR_ENTRANCE` | Wait for the region named `feature.card` |
  | `dialog` | the same with `&floor=` + `LAIR_FLOOR` | Wait for the dialog and for its picture to load (`img.complete && img.naturalWidth === 992`), read the entrance mark's `data-u` and `data-v` |
  | `preview` | `?` + `AT_LAIR` | Desktop: `hover()` on the map. Phone: `page.touchscreen.tap` on the middle of the map's bounding box. Wait for the figure named `interior.preview` |

  Every screenshot is of the whole viewport: `page.screenshot({ path })`.

- [ ] **Step 1: Write `tools/review/capture-pins-interiors.ts`**

Run: `pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

- [ ] **Step 2: Build the app with real Velen data**

`data:fixtures` and `extract` both write `public/`, and each replaces the earlier output once the game has been checked; `public/data` carries the marker `.atlas-export`, so neither refuses the other's output.

Run:

```bash
pnpm run extract --game-root "F:/SteamLibrary/steamapps/common/The Witcher 3"
pnpm run build
```

Expected: both exit 0. The extract now also scans the layers and writes 413 floor pictures; allow it the time Task 4's real-game test took for one run. It prints no `warning:` line after its success line; a warning names a family whose count differs from the measured counts in `EXPECTED`, such as `interior-textures`, which this plan's stage now reports, and is a finding to report.

- [ ] **Step 3: Capture**

Start `pnpm run preview` as a background process, then run:

```bash
node tools/review/capture-pins-interiors.ts --base-url http://localhost:4173 --out reference/review/pins-interiors
```

Expected: exit code 0, twelve images in `reference/review/pins-interiors/`, and the line `entrance mark 397.9 171.2` twice. Stop the preview server afterwards.

If the phone `preview` capture times out because the tap opened the dialog, the tap did not arrive as a touch: report it, and do not change the click table of Task 8 to make the capture pass.

- [ ] **Step 4: Check the images against `docs/ui.md`**

View every image. Each line is a pass criterion; a line that fails is a finding to report with the image, not something to adjust the script around.

| Image | Must show |
|---|---|
| `desktop-overview` | The side panel 320 px wide on the left with the search field above the filter panel; the map filling the rest; clusters with numbers and no overlapping heap of single pins; no zoom buttons |
| `phone-overview` | The search field and the Filters button above the map; the filter panel closed; the map visible without scrolling |
| `desktop-filters`, `phone-filters` | The first category unticked; the shown count lower than the total; on the phone the panel open under the bar |
| `desktop-search`, `phone-search` | A result list under the field whose first entry is Downwarren, the signpost Plan 02's real-game test pins by name, found although the query misses a letter |
| `desktop-selected`, `phone-selected` | The card with the pin's label, an Open floor plan button and a Close button; the selected pin with its yellow ring in the middle of the map; on the phone the card across the bottom of the map |
| `desktop-dialog`, `phone-dialog` | The dialog centred, at most 720 px wide and within the phone's width; the lair's plan; one entrance mark on the north-west tip of the drawn cave, which is where the data sources document places it |
| `desktop-preview` | The lair's plan beside the pointer, with its caption and no button |
| `phone-preview` | The plan with an Open floor plan button |

Compare `desktop-dialog` with the owner's capture of an interior minimap under `reference/`, if one exists: the plan must be the same drawing, the same way up.

- [ ] **Step 5: Commit**

```bash
pnpm run data:fixtures
git add tools/review/capture-pins-interiors.ts
git commit -m "test: add the capture script for pins, search and interiors on Velen"
```

`reference/` is not committed. Put the outcome of Step 4, with each finding, in the commit message body.

- [ ] **Step 6: Owner step: sign off the slice against `docs/ui.md`**

The owner opens the local preview on real Velen at 1920 × 1080 and on a phone, looks through the twelve images next to their own captures under `reference/`, and either approves or lists what differs from `docs/ui.md`. The roadmap makes this sign-off the pass criterion of Task 3. Plan 05 does not wait for it; what the owner lists becomes a follow-up change to `docs/ui.md` and the components.

---

### Task 13: Keyboard shortcuts

The owner chose TanStack Hotkeys on 2026-12-08; the cross-plan ledger puts this task last in Plan 04, and Plan 05 adds its `quests` shortcut to the registry made here.

Prototype, 2026-12-08, in a scratch project with this repository's versions (React 19.3.1 with React Compiler, TypeScript 7.0.2, Vitest 5.1.2 Browser Mode with Playwright chromium, the shadcn components of Task 1, `effect` 4.2.1) and `@tanstack/react-hotkeys` 0.35.0:

- The registry, `MapShortcuts`, `useShortcutAria`, the preference atom, `ShortcutHelp`, the `SearchBox` with its two new props and the body of `ShortcutsProvider` below (as a component inside the scratch app's shell), on a small page standing in for the region page, passed 19 Browser Mode tests, the TypeScript type check with the project's compiler options, and oxlint with the project's React rules. The components used a stand-in for `t`. The shortcut test of Step 3 ran in this form, against these components, and passed.
- What the runs showed, and the steps rely on:
  - A single key or a Shift combination does not fire while a text field has focus; `Mod+K` and `Escape` do. A global `Escape` does not fire while the UI SDK `Dialog` is open, nor while the search field's result list is open (a combobox with `aria-expanded="true"`); the dialog or the field handles it.
  - The floor keys work while focus is inside the open interior dialog. The shortcuts fire while the map's `role="application"` element has focus.
  - `<HotkeysProvider suspendCharacterKeys>` turns off `/`, `L`, `F`, `[`, `]` and `?` and keeps `Mod+K` and `Escape`. `useFormatForAria` then gives no value for a suspended key, so `aria-keyshortcuts` names only the keys that work.
  - A test's outer `<HotkeysProvider defaultOptions={{ platform }}>` reaches the app's own provider: with `"mac"`, `Meta+K` fires and `Control+K` does not, and the help shows `⌘ K`.
  - A `keydown` listener on the document still receives an `Escape` that the `close` shortcut handled, so Task 8's Escape for the preview keeps working.
  - `useHotkeyRegistrations()` lists every registration with `options.meta.name` and `options.enabled`, also from outside the app's provider.
  - The atom reads a stored `false` on the first render and stores `false` when the switch is turned off.
  - pnpm refused 0.35.0 on 2026-12-08 as younger than a day, together with the core it pins, `@tanstack/hotkeys` 0.47.0 (both published on 2026-12-07 at 20:02 UTC). With both excluded, the install printed `Packages awaiting approval: @tanstack/react-hotkeys skills`.
- In Vitest 5 Browser Mode, `toHaveTextContent` with a string compares the whole text; `userEvent.keyboard("[[")` types `[` (a lone `[` opens a key descriptor), and `userEvent.keyboard("?")` types `?`.

Not prototyped: the wiring in `Region.tsx`, the region tests and the end-to-end test, which need Plan 03's code and the built fixture data.

The package is a beta with no breaking-change policy. If `node_modules/@tanstack/react-hotkeys/package.json` is not version 0.35.0, or its dependency `@tanstack/hotkeys` is not 0.47.0, stop and report instead of adapting the code below.

**Files:**
- Create: `src/shortcuts/registry.ts`, `src/shortcuts/MapShortcuts.tsx`, `src/shortcuts/useShortcutAria.ts`, `src/shortcuts/ShortcutHelp.tsx`, `src/shortcuts/ShortcutsProvider.tsx`
- Modify: `package.json`, `pnpm-lock.yaml`, `src/state/preferences.ts`, `src/App.tsx`, `src/ui/SearchBox.tsx`, `src/map/LayerSwitch.tsx`, `src/routes/Region.tsx`, `src/i18n/locales/en/ui.json`, `src/i18n/resources.d.ts`, `docs/ui.md`
- Modify, tests of earlier tasks: `tests/ui/search.browser.test.tsx`, `tests/routes/region-interiors.browser.test.tsx`, `e2e/interiors.spec.ts`
- Test: `tests/shortcuts/shortcuts.browser.test.tsx`

**Interfaces:**
- Consumes: `useHotkeys`, `HotkeysProvider`, `useFormatForDisplay`, `useFormatForAria`, `HotkeyChord` from `@tanstack/react-hotkeys`; `SearchBox` from Task 10; `LayerSwitch`, `availableLayers`, `effectiveLayer` from Plan 03; `findFloor` from Task 3; the preferences of Task 6; `Button`, `Checkbox`, `Dialog`, `DialogContent`, `DialogTitle`, `DialogDescription` from Task 1.
- Produces, exactly as Plan 05 expects it:

  ```ts
  // src/shortcuts/registry.ts
  import type { HotkeyChord } from "@tanstack/react-hotkeys"
  export const shortcuts = [
    { id: "search", hotkey: "/" },
    { id: "searchPalette", hotkey: "Mod+K" },
    { id: "close", hotkey: "Escape" },
    { id: "layer", hotkey: "L" },
    { id: "filters", hotkey: "F" },
    { id: "floorDown", hotkey: "[" },
    { id: "floorUp", hotkey: "]" },
    { id: "help", hotkey: "?" },
  ] as const satisfies ReadonlyArray<{ readonly id: string; readonly hotkey: HotkeyChord }>
  export type ShortcutId = (typeof shortcuts)[number]["id"]

  // src/shortcuts/MapShortcuts.tsx: registers every entry once; an entry whose handler is undefined is registered disabled.
  export function MapShortcuts(props: {
    readonly handlers: Readonly<Record<ShortcutId, (() => void) | undefined>>
  }): null
  ```

  - `Mod` is Command on macOS and Control elsewhere. TypeScript rejects a misspelt key in the string form, which is why the registry uses strings.
  - Plan 05 adds `{ id: "quests", hotkey: "Q" }` to `shortcuts`, the key `shortcuts.quests`, the `quests` handler where the region page renders `<MapShortcuts>`, and the label in `ShortcutHelp`, whose `Record<ShortcutId, string>` makes a missing label a type error.
- Produces, from `src/shortcuts/useShortcutAria.ts`: `export function useShortcutAria(): (ids: ReadonlyArray<ShortcutId>) => string | undefined`. The returned function gives the `aria-keyshortcuts` value of those entries, joined by spaces, and `undefined` when none of them is registered, enabled and not suspended.
- Produces, from `src/shortcuts/ShortcutHelp.tsx`: `export function ShortcutHelp(props: { readonly open: boolean; readonly onClose: () => void }): React.ReactNode`, a dialog that lists every registry entry with its label and key, and holds the switch for single-key shortcuts.
- Produces, in `src/state/preferences.ts`: `export const singleKeyShortcutsAtom = Atom.kvs({ runtime, key: "atlas.singleKeyShortcuts", schema: Schema.Boolean, defaultValue: () => true })`, beside the other preference atoms and with the same `runtime`.
- Modifies `src/ui/SearchBox.tsx` (Task 10): the document `keydown` effect for `/` is deleted; the shortcuts do its work. The props become:

  ```ts
  export function SearchBox(props: {
    readonly entries: ReadonlyArray<SearchEntry>
    readonly onChoose: (entry: SearchEntry) => void
    readonly ref?: Ref<HTMLInputElement> | undefined
    readonly keyShortcuts?: string | undefined
  }): React.ReactNode
  ```

  The `Input` gets `ref={props.ref}` and `aria-keyshortcuts={props.keyShortcuts}`. React 19 passes `ref` to a function component as a prop, and the shadcn `Input` hands it to the `<input>`.
- Modifies `src/map/LayerSwitch.tsx` (Plan 03): the props gain `readonly keyShortcuts?: string | undefined`, and the `<fieldset>` gets `aria-keyshortcuts={props.keyShortcuts}`.
- Produces, from `src/shortcuts/ShortcutsProvider.tsx`, the provider that the preference drives:

  ```tsx
  export function ShortcutsProvider(props: { readonly children: ReactNode }): React.ReactNode {
    const singleKeys = useAtomValue(singleKeyShortcutsAtom)
    return <HotkeysProvider suspendCharacterKeys={!singleKeys}>{props.children}</HotkeysProvider>
  }
  ```

- Modifies `src/App.tsx`: inside `<RegistryContext.Provider>`, the `Suspense` and the router are wrapped in `<ShortcutsProvider>`. The provider reads an atom, so it sits inside the registry's provider.

- Modifies `src/routes/Region.tsx`, in the loaded page:
  - `const searchField = useRef<HTMLInputElement>(null)`, `const ariaKeys = useShortcutAria()` and `const [helpOpen, setHelpOpen] = useState(false)`.
  - `<SearchBox ref={searchField} keyShortcuts={ariaKeys(["search", "searchPalette"])} …>`, the Filters button with `aria-keyshortcuts={ariaKeys(["filters"])}`, and `<LayerSwitch keyShortcuts={ariaKeys(["layer"])} …>`.
  - After the layer switch, a `Button variant="outline"` labelled `shortcuts.open`, with `aria-keyshortcuts={ariaKeys(["help"])}`, that calls `setHelpOpen(true)`; and `<ShortcutHelp open={helpOpen} onClose={() => setHelpOpen(false)} />`.
  - One `<MapShortcuts handlers={…}>`, with these handlers:

    | Id | Handler | `undefined` when |
    |---|---|---|
    | `search`, `searchPalette` | `() => searchField.current?.focus()` | never |
    | `close` | The first that applies: the card is shown, so `setSearch({ sel: undefined }, { replace: true })`; the filter panel is open, so close it; `search.sel` is set, so clear it in the same way | the preview is shown (Task 8's own Escape hides it), or none of the three applies |
    | `layer` | The page's layer change, the function `<LayerSwitch onChange>` gets, with the kind that follows the layer in effect in `availableLayers(manifest)`, wrapping round | fewer than two layers are available |
    | `filters` | Toggles the open state of the filter panel that the Filters button toggles | never |
    | `floorDown`, `floorUp` | `setSearch({ floor }, { replace: true })` with the ID of `open.interior.floors[open.number - 2]` or `[open.number]`, where `open` is the `findFloor` result the dialog shows | no floor is open, or there is no floor below or above |
    | `help` | `() => setHelpOpen(true)` | never |

  - Each Escape therefore closes one thing: an open dialog or result list handles it before any shortcut, then the preview, the card, the filter panel and the selection, in that order. Escape in the search field with its list closed empties the field (Task 10) and also runs `close`; this is deliberate, and the fourth test of Step 3 pins it. From 768 px the filter panel is always shown, so `F` changes nothing visible there.
- Catalog keys added: `shortcuts.heading` "Keyboard shortcuts", `shortcuts.open` "Show keyboard shortcuts", `shortcuts.description` "Single-key shortcuts do nothing while you type in a field.", `shortcuts.closeDialog` "Close", `shortcuts.singleKeys` "Single-key shortcuts", `shortcuts.search` "Go to the search field", `shortcuts.searchPalette` "Go to the search field, even from another field", `shortcuts.close` "Close the card or the filter panel, or clear the selection", `shortcuts.layer` "Switch to the next map layer", `shortcuts.filters` "Open or close the filter panel", `shortcuts.floorDown` "Floor below", `shortcuts.floorUp` "Floor above", `shortcuts.help` "Show this list".

- [ ] **Step 1: Install TanStack Hotkeys**

Run: `pnpm add @tanstack/react-hotkeys@0.35.0`
Expected: exits 0, and `package.json` has `"@tanstack/react-hotkeys": "0.35.0"` in `dependencies`. If pnpm refuses a version as younger than a day, add exactly the refused `<name>@<version>` entries (on 2026-12-08 they were `@tanstack/react-hotkeys@0.35.0` and `@tanstack/hotkeys@0.47.0`) to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`, stage that file with the commit, and say so in the report. pnpm prints `Packages awaiting approval: @tanstack/react-hotkeys skills`; the install has still succeeded. Name it in the report and leave the decision to the controller: do not run `pnpm approve` or `@tanstack/intent`, and do not edit `permissions`.

- [ ] **Step 2: Add the catalog keys**

Add the thirteen keys to `src/i18n/locales/en/ui.json`.

Run: `pnpm run i18n:types`
Expected: exits 0; of the two generated files only `src/i18n/resources.d.ts` is expected to change.

- [ ] **Step 3: Write the failing test `tests/shortcuts/shortcuts.browser.test.tsx`**

```tsx
import { RegistryContext } from "@effect/atom-react"
import { type HotkeyPlatform, HotkeyManager, HotkeysProvider, KeyStateTracker, useHotkeyRegistrations } from "@tanstack/react-hotkeys"
import { AtomRegistry } from "effect/reactivity"
import { type ReactNode, Suspense } from "react"
import { afterEach, beforeEach, expect, test } from "vitest"
import { page, userEvent } from "vitest/browser"
import { cleanup, render } from "vitest-browser-react"
import "../../src/index.css"
import "../../src/i18n/i18n.ts"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import type { SearchEntry } from "../../src/search/index.ts"
import { MapShortcuts } from "../../src/shortcuts/MapShortcuts.tsx"
import type { ShortcutId } from "../../src/shortcuts/registry.ts"
import { ShortcutHelp } from "../../src/shortcuts/ShortcutHelp.tsx"
import { SearchBox } from "../../src/ui/SearchBox.tsx"

const ENTRIES: ReadonlyArray<SearchEntry> = [{ id: "fixture-land/RoadSign/fixture_crossing", text: "Fixture Crossing", kind: "feature" }]
const calls: Array<ShortcutId> = []
const record = (id: ShortcutId) => (): void => {
  calls.push(id)
}
const ALL: Readonly<Record<ShortcutId, (() => void) | undefined>> = {
  search: record("search"),
  searchPalette: record("searchPalette"),
  close: record("close"),
  layer: record("layer"),
  filters: record("filters"),
  floorDown: record("floorDown"),
  floorUp: record("floorUp"),
  help: record("help"),
}
beforeEach(() => {
  localStorage.clear()
})
afterEach(async () => {
  await cleanup()
  HotkeyManager.resetInstance()
  KeyStateTracker.resetInstance()
  calls.length = 0
})
function Registrations() {
  const names = useHotkeyRegistrations().map((registration) => `${registration.options.meta?.name ?? "?"}:${registration.options.enabled === false ? "off" : "on"}`)
  return <p data-testid="registrations">{names.toSorted().join(",")}</p>
}
const withKeys = (node: ReactNode, platform: HotkeyPlatform = "windows") =>
  render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <HotkeysProvider defaultOptions={{ platform }}>
        <Suspense fallback={null}>{node}</Suspense>
        <Registrations />
      </HotkeysProvider>
    </RegistryContext.Provider>,
  )
const field = () => page.getByRole("combobox", { name: en.search.label })

test("MapShortcuts registers each entry once, and an entry without a handler as disabled", async () => {
  await withKeys(<MapShortcuts handlers={{ ...ALL, floorDown: undefined, floorUp: undefined }} />)
  await expect.element(page.getByTestId("registrations")).toHaveTextContent("close:on,filters:on,floorDown:off,floorUp:off,help:on,layer:on,search:on,searchPalette:on")
  await userEvent.keyboard("[[]")
  expect(calls).toEqual([])
})

test("each key calls its handler", async () => {
  await withKeys(<MapShortcuts handlers={ALL} />)
  await userEvent.keyboard("/{Control>}k{/Control}{Escape}lf[[]?")
  expect(calls).toEqual(["search", "searchPalette", "close", "layer", "filters", "floorDown", "floorUp", "help"])
})

test("the shortcuts fire while the map's element has focus", async () => {
  await withKeys(
    <>
      <div role="application" aria-label="map" tabIndex={0} style={{ width: 100, height: 100 }} />
      <MapShortcuts handlers={ALL} />
    </>,
  )
  const map = page.getByRole("application", { name: "map" })
  map.element().focus()
  await userEvent.keyboard("lf?{Escape}")
  expect(calls).toEqual(["layer", "filters", "help", "close"])
  await expect.element(map).toHaveFocus()
})

test("in the search field a single key is text, Mod+K and Escape still fire, and Escape yields to an open result list", async () => {
  await withKeys(
    <>
      <SearchBox entries={ENTRIES} onChoose={() => {}} />
      <MapShortcuts handlers={ALL} />
    </>,
  )
  await field().click()
  await userEvent.keyboard("l/f?[[]")
  await expect.element(field()).toHaveValue("l/f?[]")
  expect(calls).toEqual([])
  await userEvent.keyboard("{Control>}k{/Control}")
  expect(calls).toEqual(["searchPalette"])
  await userEvent.keyboard("{Escape}")
  expect(calls).toEqual(["searchPalette", "close"])
  await expect.element(field()).toHaveValue("")
  await field().fill("fixture")
  await expect.element(page.getByRole("listbox")).toBeVisible()
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument()
  expect(calls).toEqual(["searchPalette", "close"])
})

test("the help lists every shortcut with its key, and its checkbox stores the choice", async () => {
  await withKeys(<ShortcutHelp open={true} onClose={() => {}} />)
  const help = page.getByRole("dialog", { name: en.shortcuts.heading })
  await expect.element(help).toBeVisible()
  const rows = [...help.element().querySelectorAll("dt")].map((term) => [term.textContent, term.nextElementSibling?.textContent])
  expect(rows).toEqual([
    [en.shortcuts.search, "/"],
    [en.shortcuts.searchPalette, "Ctrl+K"],
    [en.shortcuts.close, "Esc"],
    [en.shortcuts.layer, "L"],
    [en.shortcuts.filters, "F"],
    [en.shortcuts.floorDown, "["],
    [en.shortcuts.floorUp, "]"],
    [en.shortcuts.help, "?"],
  ])
  const box = page.getByRole("checkbox", { name: en.shortcuts.singleKeys })
  await expect.element(box).toBeChecked()
  await box.click()
  await expect.element(box).not.toBeChecked()
  expect(localStorage.getItem("atlas.singleKeyShortcuts")).toBe("false")
})

test("on macOS Mod+K is Command+K, and the help shows it so", async () => {
  await withKeys(
    <>
      <ShortcutHelp open={true} onClose={() => {}} />
      <MapShortcuts handlers={ALL} />
    </>,
    "mac",
  )
  const help = page.getByRole("dialog", { name: en.shortcuts.heading })
  await expect.element(help).toBeVisible()
  expect([...help.element().querySelectorAll("kbd")].map((key) => key.textContent)[1]).toBe("⌘ K")
  await userEvent.keyboard("{Control>}k{/Control}")
  expect(calls).toEqual([])
  await userEvent.keyboard("{Meta>}k{/Meta}")
  expect(calls).toEqual(["searchPalette"])
})

test("the components were compiled by React Compiler", () => {
  expect(ShortcutHelp.toString()).toContain("$[")
  expect(MapShortcuts.toString()).toContain("$[")
})
```

Notes for the expectations:

- `cleanup` runs before the two resets: vitest-browser-react unmounts at the start of the next test, which is too late for a reset of the singletons.
- The fourth test still renders Task 10's `SearchBox`, whose `/` listener focuses the field; the test types inside the field, so the listener does not change its result. Step 7 removes the listener.

- [ ] **Step 4: Run the test to verify it fails**

Run: `pnpm test --project browser tests/shortcuts/shortcuts.browser.test.tsx`
Expected: FAIL, cannot find `../../src/shortcuts/MapShortcuts.tsx`.

- [ ] **Step 5: Write the registry, `MapShortcuts`, `useShortcutAria`, `ShortcutHelp` and the preference atom**

`src/shortcuts/registry.ts` is the block in the Interfaces above. The other three files, as they ran (with `useTranslation` in place of the stand-in):

```tsx
// src/shortcuts/MapShortcuts.tsx
import { useHotkeys } from "@tanstack/react-hotkeys"
import { type ShortcutId, shortcuts } from "./registry.ts"

export function MapShortcuts(props: { readonly handlers: Readonly<Record<ShortcutId, (() => void) | undefined>> }): null {
  useHotkeys(
    shortcuts.map((shortcut) => ({
      hotkey: shortcut.hotkey,
      callback: () => props.handlers[shortcut.id]?.(),
      options: { enabled: props.handlers[shortcut.id] !== undefined, meta: { name: shortcut.id } },
    })),
  )
  return null
}
```

```ts
// src/shortcuts/useShortcutAria.ts
import { useFormatForAria } from "@tanstack/react-hotkeys"
import { type ShortcutId, shortcuts } from "./registry.ts"

export function useShortcutAria(): (ids: ReadonlyArray<ShortcutId>) => string | undefined {
  const formatForAria = useFormatForAria()
  return (ids) => {
    const values = shortcuts
      .filter((shortcut) => ids.includes(shortcut.id))
      .flatMap((shortcut) => {
        const value = formatForAria(shortcut.hotkey)
        return value === undefined ? [] : [value]
      })
    return values.length === 0 ? undefined : values.join(" ")
  }
}
```

```tsx
// src/shortcuts/ShortcutHelp.tsx
import { useAtom } from "@effect/atom-react"
import { useFormatForDisplay } from "@tanstack/react-hotkeys"
import { useTranslation } from "react-i18next"
import { Button } from "../components/ui/button.tsx"
import { Checkbox } from "../components/ui/checkbox.tsx"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../components/ui/dialog.tsx"
import { singleKeyShortcutsAtom } from "../state/preferences.ts"
import { type ShortcutId, shortcuts } from "./registry.ts"

export function ShortcutHelp(props: { readonly open: boolean; readonly onClose: () => void }): React.ReactNode {
  const { t } = useTranslation()
  const formatForDisplay = useFormatForDisplay()
  const [singleKeys, setSingleKeys] = useAtom(singleKeyShortcutsAtom)
  const labels: Readonly<Record<ShortcutId, string>> = {
    search: t("shortcuts.search"),
    searchPalette: t("shortcuts.searchPalette"),
    close: t("shortcuts.close"),
    layer: t("shortcuts.layer"),
    filters: t("shortcuts.filters"),
    floorDown: t("shortcuts.floorDown"),
    floorUp: t("shortcuts.floorUp"),
    help: t("shortcuts.help"),
  }
  return (
    <Dialog
      open={props.open}
      onOpenChange={(next) => {
        if (!next) props.onClose()
      }}
    >
      {props.open ? (
        <DialogContent showCloseButton={false}>
          <DialogTitle>{t("shortcuts.heading")}</DialogTitle>
          <DialogDescription>{t("shortcuts.description")}</DialogDescription>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
            {shortcuts.map((shortcut) => (
              <div key={shortcut.id} className="contents">
                <dt>{labels[shortcut.id]}</dt>
                <dd>
                  <kbd dir="ltr">{formatForDisplay(shortcut.hotkey)}</kbd>
                </dd>
              </div>
            ))}
          </dl>
          <label className="flex items-center gap-2">
            <Checkbox checked={singleKeys} onCheckedChange={(checked) => setSingleKeys(checked === true)} />
            <span>{t("shortcuts.singleKeys")}</span>
          </label>
          <Button onClick={() => props.onClose()}>{t("shortcuts.closeDialog")}</Button>
        </DialogContent>
      ) : null}
    </Dialog>
  )
}
```

- The `Checkbox` reports `boolean | "indeterminate"`, hence `checked === true`.
- The dialog's root stays mounted and its content renders only while open, as in `InteriorDialog`, so that it returns focus when it closes.
- Add `singleKeyShortcutsAtom` to `src/state/preferences.ts` as given in the Interfaces.

- [ ] **Step 6: Run the test to verify it passes**

Run: `pnpm test --project browser tests/shortcuts/shortcuts.browser.test.tsx`
Expected: 7 tests pass.

- [ ] **Step 7: Move the slash key out of `SearchBox` and name the keys on the controls**

In `tests/ui/search.browser.test.tsx` (Task 10), delete `<button>elsewhere</button>` from `mount` and replace the test "the slash key focuses the field from elsewhere and is an ordinary character inside it" with:

```tsx
test("the slash key is an ordinary character in the field", async () => {
  await mount()
  await field().click()
  await userEvent.keyboard("a/b")
  await expect.element(field()).toHaveValue("a/b")
})
```

Then change `src/ui/SearchBox.tsx` and `src/map/LayerSwitch.tsx` as the Interfaces say.

Run: `pnpm test --project browser tests/ui/search.browser.test.tsx tests/shortcuts`
Expected: 7 tests pass in each file.

- [ ] **Step 8: Add the failing region tests to `tests/routes/region-interiors.browser.test.tsx`**

Import `HotkeyManager`, `HotkeysProvider`, `KeyStateTracker` and `useHotkeyRegistrations` from `@tanstack/react-hotkeys`, and `cleanup` beside `render` from `vitest-browser-react`. Make these the first three lines of `afterEach`:

```tsx
  await cleanup()
  HotkeyManager.resetInstance()
  KeyStateTracker.resetInstance()
```

Replace `open` with `mount` and `open` below, keeping the comment on `open`, and add the helpers and the tests:

```tsx
function Registrations() {
  const names = useHotkeyRegistrations().map((registration) => `${registration.options.meta?.name ?? "?"}:${registration.options.enabled === false ? "off" : "on"}`)
  return <p data-testid="registrations">{names.toSorted().join(",")}</p>
}
const mount = (url: string) => {
  history.replaceState(null, "", url)
  return render(
    <HotkeysProvider defaultOptions={{ platform: "windows" }}>
      <App router={createAppRouter()} registry={AtomRegistry.make()} />
      <Registrations />
    </HotkeysProvider>,
  )
}
const open = async (url: string): Promise<void> => {
  await mount(url)
  await expect.element(page.getByText(fill(en.filters.showing, { visible: 3, total: 3 }))).toBeVisible()
  await wait(300)
}
const registrations = () => page.getByTestId("registrations")
const searchField = () => page.getByRole("combobox", { name: en.search.label })
const layerSwitch = () => page.getByRole("group", { name: en.map.layerSwitch })
const blur = (): void => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}
const registered = (on: ReadonlyArray<string>): string =>
  ["close", "filters", "floorDown", "floorUp", "help", "layer", "search", "searchPalette"].map((id) => `${id}:${on.includes(id) ? "on" : "off"}`).join(",")
const UNLESS_FLOORS = ["filters", "help", "layer", "search", "searchPalette"]

test("/ and Ctrl+K go to the search field, and keys typed there stay text", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5")
  await userEvent.keyboard("/")
  await expect.element(searchField()).toHaveFocus()
  await expect.element(searchField()).toHaveValue("")
  await userEvent.keyboard("l?f")
  await expect.element(searchField()).toHaveValue("l?f")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  expect(param("layer")).toBeNull()
  blur()
  await userEvent.keyboard("{Control>}k{/Control}")
  await expect.element(searchField()).toHaveFocus()
})

test("L switches to the next layer and replaces the history entry", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5")
  const entries = history.length
  await userEvent.keyboard("l")
  await expect.poll(() => param("layer")).toBe("outdoor")
  await expect.element(page.getByRole("radio", { name: en.map.layer.outdoor })).toBeChecked()
  await userEvent.keyboard("l")
  await expect.poll(() => param("layer")).toBe("regional")
  expect(history.length).toBe(entries)
})

test("on a phone F opens and closes the filter panel, and Escape closes the card first, then the panel", async () => {
  await page.viewport(390, 844)
  await mount(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`)
  await expect.element(card()).toBeVisible()
  const button = page.getByRole("button", { name: en.filters.heading })
  await expect.element(button).toHaveAttribute("aria-keyshortcuts", "F")
  await userEvent.keyboard("f")
  await expect.element(button).toHaveAttribute("aria-expanded", "true")
  await userEvent.keyboard("f")
  await expect.element(button).toHaveAttribute("aria-expanded", "false")
  await userEvent.keyboard("f")
  await expect.element(button).toHaveAttribute("aria-expanded", "true")
  await userEvent.keyboard("{Escape}")
  await expect.element(card()).not.toBeInTheDocument()
  await expect.poll(() => param("sel")).toBeNull()
  await expect.element(button).toHaveAttribute("aria-expanded", "true")
  await userEvent.keyboard("{Escape}")
  await expect.element(button).toHaveAttribute("aria-expanded", "false")
  await expect.element(registrations()).toHaveTextContent(registered(UNLESS_FLOORS))
})

test("[ and ] change the floor of the open interior and stop at the ends; Escape closes only the dialog", async () => {
  await open(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}&floor=house.1`)
  await expect.element(dialog("Entrance")).toBeVisible()
  await expect.element(registrations()).toHaveTextContent(registered(["close", "floorUp", ...UNLESS_FLOORS]))
  const entries = history.length
  await userEvent.keyboard("]]")
  await expect.poll(() => param("floor")).toBe("house.2")
  await expect.element(floorButton(2)).toHaveAttribute("aria-pressed", "true")
  await expect.element(registrations()).toHaveTextContent(registered(["close", "floorDown", ...UNLESS_FLOORS]))
  await userEvent.keyboard("[[")
  await expect.poll(() => param("floor")).toBe("house.1")
  expect(history.length).toBe(entries)
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  expect(param("sel")).toBe(DOOR)
  await expect.element(card()).toBeVisible()
})

test("? lists every shortcut, and Escape closes only the list", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`)
  await userEvent.keyboard("?")
  const help = page.getByRole("dialog", { name: en.shortcuts.heading })
  await expect.element(help).toBeVisible()
  expect([...help.element().querySelectorAll("kbd")].map((key) => key.textContent)).toEqual(["/", "Ctrl+K", "Esc", "L", "F", "[", "]", "?"])
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  expect(param("sel")).toBe(MOUTH)
})

test("turning single-key shortcuts off keeps Ctrl+K and Escape, and the controls name only those", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`)
  await page.getByRole("button", { name: en.shortcuts.open }).click()
  const box = page.getByRole("checkbox", { name: en.shortcuts.singleKeys })
  await box.click()
  await expect.element(box).not.toBeChecked()
  expect(localStorage.getItem("atlas.singleKeyShortcuts")).toBe("false")
  await page.getByRole("dialog", { name: en.shortcuts.heading }).getByRole("button", { name: en.shortcuts.closeDialog }).click()
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  await expect.element(searchField()).toHaveAttribute("aria-keyshortcuts", "Control+K")
  expect(layerSwitch().element().hasAttribute("aria-keyshortcuts")).toBe(false)
  blur()
  await userEvent.keyboard("/l?")
  await expect.element(searchField()).not.toHaveFocus()
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  expect(param("layer")).toBeNull()
  await userEvent.keyboard("{Control>}k{/Control}")
  await expect.element(searchField()).toHaveFocus()
  blur()
  await userEvent.keyboard("{Escape}")
  await expect.poll(() => param("sel")).toBeNull()
})

test("a stored choice of off is read when the page opens", async () => {
  localStorage.setItem("atlas.singleKeyShortcuts", "false")
  await open("/fixture-land?x=-100&y=-150&res=0.5")
  await expect.element(searchField()).toHaveAttribute("aria-keyshortcuts", "Control+K")
  expect(layerSwitch().element().hasAttribute("aria-keyshortcuts")).toBe(false)
})

test("each shortcut is registered once, and the controls name their keys", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`)
  await expect.element(registrations()).toHaveTextContent(registered(["close", ...UNLESS_FLOORS]))
  await expect.element(searchField()).toHaveAttribute("aria-keyshortcuts", "/ Control+K")
  await expect.element(page.getByRole("button", { name: en.shortcuts.open })).toHaveAttribute("aria-keyshortcuts", "?")
  await expect.element(layerSwitch()).toHaveAttribute("aria-keyshortcuts", "L")
})
```

Notes for the expectations:

- The probe is a `<p>`, not an `<output>`, because an `<output>` has the role `status` and Task 10's tests look for the one status on the page.
- The phone test uses `mount`, because `open` waits for the filter panel's text, which a phone hides until the panel opens. The Filters button is not displayed from 768 px, so its `aria-keyshortcuts` is checked on the phone.
- A registration list is compared whole: `toHaveTextContent` with a string matches the element's whole text in Vitest 5.
- The house's two floors are `house.1` and `house.2`, so `]` at floor 2 and `[` at floor 1 have no handler, which the registration list shows.

Run: `pnpm test --project browser tests/routes/region-interiors.browser.test.tsx`
Expected: FAIL: the new tests find no shortcut registered (the probe is empty) and the search field has no `aria-keyshortcuts`.

- [ ] **Step 9: Wire the shortcuts into `App.tsx` and `Region.tsx`**

Write `src/shortcuts/ShortcutsProvider.tsx` as the Interfaces show it, with `useAtomValue` from `@effect/atom-react`, `HotkeysProvider` from `@tanstack/react-hotkeys`, `ReactNode` as a type from `react` and `singleKeyShortcutsAtom` from `../state/preferences.ts`. Then wrap the router in `src/App.tsx` and wire `Region.tsx` as the Interfaces say.

- [ ] **Step 10: Run the browser tests**

Run: `pnpm test --project browser tests/routes tests/interiors tests/ui tests/shortcuts`
Expected: 16 tests pass in `region-interiors.browser.test.tsx`, 11 in `region-pins.browser.test.tsx` and 9 in `region.browser.test.tsx`; 2 and 9 in `tests/interiors`; 7 in `search.browser.test.tsx`; 7 in `shortcuts.browser.test.tsx`; the other files in `tests/ui` as before. Run `region-interiors.browser.test.tsx` three times in a row; all three runs must pass.

- [ ] **Step 11: Add the end-to-end test**

Add to `e2e/interiors.spec.ts`:

```ts
test("the slash key focuses the search field once the page has loaded", async ({ page }) => {
  await page.goto("/fixture-land")
  const field = page.getByRole("combobox", { name: en.search.label })
  await expect(field).toBeVisible()
  await page.keyboard.press("/")
  await expect(field).toBeFocused()
  await expect(field).toHaveValue("")
})
```

Run: `pnpm run data:fixtures && pnpm run build && pnpm run test:e2e`
Expected: 7 tests pass: the five of Plans 01 to 03 and the two in `e2e/interiors.spec.ts`.

- [ ] **Step 12: Update `docs/ui.md`**

In the component inventory add the row `| Shortcut list | shadcn `Dialog`, `Checkbox`, `Button` | `src/shortcuts/ShortcutHelp.tsx` |`. In the key bindings, add the shortcuts button after the Filters button in the Tab row; replace the `/` row with the rows below; and change the Effect of the row "Escape | Search field" to "Close the list when it is open; otherwise empty the field, and Escape also acts as in the row below":

| Key | Where | Effect |
|---|---|---|
| `/`, Ctrl+K (⌘ K on macOS) | Anywhere but a text field; Ctrl+K in a text field too | Focus the search field |
| Escape | No dialog open and no result list open | Close the preview, else the feature card, else the filter panel, else clear the selection |
| `L` | Anywhere but a text field | Switch to the next map layer |
| `F` | Anywhere but a text field | Open or close the filter panel (below 768 px; wider, the panel is always shown) |
| `[`, `]` | A floor plan open | The floor below, the floor above |
| `?` | Anywhere but a text field | Show the list of shortcuts |

Add under the table: "The list of shortcuts has a switch for the single-key shortcuts (`/`, `L`, `F`, `[`, `]`, `?`), on by default and stored in the browser. Turned off, Ctrl+K and Escape still work (WCAG 2.1.4). Pan and zoom stay the map's own keys."

- [ ] **Step 13: Run the checks and commit**

Run: `pnpm check`
Expected: exits 0.

```bash
git add package.json pnpm-lock.yaml docs/ui.md src tests/shortcuts tests/ui/search.browser.test.tsx tests/routes/region-interiors.browser.test.tsx e2e/interiors.spec.ts
git commit -m "feat: add keyboard shortcuts with a help list and a switch for single keys"
```

---

## Out of scope

- Pin symbols, colours and a font taken from the game: they follow the owner's captures and the approval of `docs/ui.md`.
- Interiors of the regions other than Velen and Novigrad, and a correction for the 389 pictures drawn for another world's scale: roadmap Task 5.
- Grouping floors that the game stores as separate entities into one building.
- Search over quests, and a search index built ahead of time: Plan 05 and roadmap Task 5.
- Translated names and choosing the locale from the browser: roadmap Task 6.
- Discovered and undiscovered pins from a save: roadmap Task 7.
- Zoom buttons. `docs/ui.md` has none; if the owner's review asks for them, they are added with its approval.
