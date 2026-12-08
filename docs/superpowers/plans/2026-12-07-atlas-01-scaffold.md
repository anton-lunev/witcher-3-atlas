# Atlas Scaffold and Data Contract Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A buildable, tested, linted app shell with the manifest schemas, so every later plan adds features to a project whose checks already run in CI.

**Architecture:** One package holds the app (`src/`), the offline tools (`tools/`) and the tests. Vite builds the app with React Compiler. Vitest runs logic tests in Node and component tests in headless Chromium; Playwright Test opens the built app. The Effect schemas in `src/data/schema.ts` are the contract between the tools and the app.

**Tech Stack:** React 19.3.1, TypeScript 7.0.2, Vite 8.4.1, TanStack Router 1.171.0, Effect 4.2.1, i18next 27.2.11, Vitest 5.1.2, Playwright 1.65.2, oxlint 1.97.0, oxfmt 0.82.0, pnpm 12.26.0, Node 26.

**Spec:** [Atlas roadmap](2026-12-07-atlas.md), Task 1 (scaffold half), with its Global constraints, Data contract and Decisions sections. Versions and evidence are in [stack decisions](../../stack.md). The notice text is in [distribution review](../../distribution.md).

This plan was executed with npm; its commands were rewritten to pnpm on 2026-12-08, after the switch to pnpm (Task 6 of its execution, recorded in [stack decisions](../../stack.md), under Package manager).

## Global Constraints

- Node 26. pnpm 12.26.0 with `saveExact: true` in `pnpm-workspace.yaml`. Every dependency pinned to the exact version listed in Task 1.
- TypeScript options: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `allowImportingTsExtensions`, `noEmit`.
- Every relative import is written with its `.ts` or `.tsx` extension. Node runs the files in `tools/` directly and needs it.
- oxlint and oxfmt only. No ESLint, no Prettier.
- No jsdom, happy-dom or Testing Library. No screenshot assertions.
- Every visible string and accessible name comes from the i18next catalog. No string literals in JSX.
- No `useMemo`, `useCallback` or `React.memo`.
- Test file patterns: `tests/**/*.test.ts` for the `unit` project, excluding `tests/**/*.browser.test.ts`; `tests/**/*.browser.test.{ts,tsx}` for the `browser` project; `e2e/**/*.spec.ts` for Playwright Test.
- Do not commit `node_modules/`, `dist/`, `public/atlas.json`, `public/data/`, `.fixture-game/`, `reference/` or `test-results/`.

## Review Focus

1. A stored or fetched value with a wrong field type must fail decoding with the field named, not flow into the app. Pinned by the schema tests in Task 2.
2. IDs from different spaces (region, feature, floor) and coordinates in different units (metres, pixels) must not be assignable to each other. Pinned by the type tests in Task 2, which the committed file writes as `expectTypeOf<…>().not.toExtend<…>()` in place of the `@ts-expect-error` lines of Step 1.
3. A deep link opened directly (`/about`, not via a click) must render the same page as navigation. Pinned by the Playwright test in Task 4.
4. A translation key that exists in the catalog but is missing from the generated types, or a hard-coded string in JSX, must fail the checks. Pinned by `i18n:check` and `lint` in Task 3.
5. The component the browser tests exercise must be the compiled one, since React Compiler is experimental. Pinned by the assertion in Task 3.

---

### Task 1: Toolchain and the hashing helper

The first TypeScript file proves that type checking, linting, formatting, unit tests and running a tool directly with Node all work.

**Files:**
- Create: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.gitignore`, `tsconfig.json`, `.oxlintrc.json`, `vitest.config.ts`, `AGENTS.md`
- Create: `tools/hash.ts`
- Test: `tests/tools/hash.test.ts`

**Interfaces:**
- Produces, from `tools/hash.ts`:
  - `contentHash(bytes: Uint8Array): string`: the first 16 hex digits of the SHA-256.
  - `directoryHash(members: ReadonlyArray<{ readonly path: string; readonly hash: string }>): string`: `contentHash` of the UTF-8 text made of one line `<path>\t<hash>\n` per member, sorted by `path`.
  - `writeHashed(dir: string, name: string, extension: string, bytes: Uint8Array): string`: writes `<dir>/<name>.<hash>.<extension>`, creating `dir`, and returns the file name without the directory.
- Produces the scripts `typecheck`, `lint`, `format:check` and `test`.

- [ ] **Step 1: Create `package.json`, `pnpm-workspace.yaml` and install**

`pnpm-workspace.yaml`:

```yaml
# pnpm settings for this project. The reason for each one is in docs/stack.md, under Package manager.
saveExact: true
engineStrict: true
strictPeerDependencies: true
minimumReleaseAge: 1440
minimumReleaseAgeStrict: true
permissions:
  "@swc/core":
    build: false
  fsevents:
    build: false
  "@tanstack/react-router":
    skills: false
```

`package.json` fields: `"name": "witcher-3-atlas"`, `"private": true`, `"type": "module"`, `"engines": { "node": "^26" }`, `"devEngines": { "packageManager": { "name": "pnpm", "version": "12.26.0", "onFail": "error" } }`.

Dependencies, exact:

| Package | Version |
|---|---|
| `react`, `react-dom` | 19.3.1 |
| `@tanstack/react-router` | 1.171.0 |
| `effect` | 4.2.1 |
| `i18next` | 27.2.11 |
| `react-i18next` | 18.0.3 |
| `i18next-resources-to-backend` | 1.3.0 |

Dev dependencies, exact:

| Package | Version |
|---|---|
| `typescript` | 7.0.2 |
| `vite` | 8.4.1 |
| `@vitejs/plugin-react` | 6.3.1 |
| `oxc-transform-react` | 0.156.0 |
| `vitest` | 5.1.2 |
| `@effect/vitest`, `@effect/platform-node` | 4.2.1 |
| `@vitest/browser-playwright` | 5.1.2 |
| `vitest-browser-react` | 2.3.0 |
| `playwright`, `@playwright/test` | 1.65.2 |
| `oxlint` | 1.97.0 |
| `oxlint-tsgolint` | 7.0.2009 |
| `oxfmt` | 0.82.0 |
| `i18next-cli` | 1.97.0 |
| `@effect/tsgo` | 0.74.2 |
| `@types/react` | 19.3.3 |
| `@types/react-dom` | 19.3.0 |
| `@types/node` | 26.6.11 |

Run: `pnpm install`
Expected: exits 0 with no `ERR_PNPM_PEER_DEP_ISSUES` error. `oxc-transform-react` must stay at 0.156.0; the plugin's peer range rejects newer versions.

- [ ] **Step 2: Create `.gitignore`**

```gitignore
node_modules/
dist/
public/atlas.json
public/data/
.fixture-game/
reference/
test-results/
playwright-report/
```

- [ ] **Step 3: Create `tsconfig.json`, then add the Effect diagnostics**

```json
{
  "compilerOptions": {
    "target": "ES2023",
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "verbatimModuleSyntax": true,
    "erasableSyntaxOnly": true,
    "allowImportingTsExtensions": true,
    "resolveJsonModule": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["node", "vite/client"]
  },
  "include": ["src", "tools", "tests", "e2e", "*.config.ts"]
}
```

Run: `pnpm exec effect-tsgo setup --project tsconfig.json --non-interactive --accept-defaults --apply --typescript`
Expected: `tsconfig.json` gains a `plugins` entry for the Effect language service. Keep every option above unchanged.

- [ ] **Step 4: Create `.oxlintrc.json`**

The committed `.oxlintrc.json` is the current form and differs from this first listing: `options` with `typeAware`, `denyWarnings` and `reportUnusedDisableDirectives`; `jsPlugins` loading `tools/lint/atlas-plugin.ts` and its rule `atlas/no-literal-user-text`, with `react/jsx-no-literals` at `ignoreProps: true`; the `import/extensions` rule with `checkTypeImports`; and `ignorePatterns` of `src/components/ui`, `src/i18n/*.d.ts` and `.claude/skills/`.

```json
{
  "plugins": ["react", "typescript"],
  "ignorePatterns": ["dist", "public", "src/components/ui", "src/i18n/*.d.ts"],
  "rules": {
    "react/jsx-no-literals": ["error", { "noStrings": true, "ignoreProps": false }],
    "react/rules-of-hooks": "error",
    "react/exhaustive-deps": "error",
    "react/purity": "error",
    "react/refs": "error",
    "react/immutability": "error",
    "react/set-state-in-render": "error",
    "react/set-state-in-effect": "error",
    "react/static-components": "error",
    "react/preserve-manual-memoization": "error",
    "react/memo-dependencies": "error",
    "react/no-deriving-state-in-effects": "error",
    "react/incompatible-library": "error",
    "typescript/no-floating-promises": "error"
  }
}
```

No oxfmt configuration file: the defaults are used.

- [ ] **Step 5: Create `vitest.config.ts` with the `unit` project**

```ts
import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          environment: "node",
          include: ["tests/**/*.test.ts"],
          exclude: ["tests/**/*.browser.test.ts"],
        },
      },
    ],
  },
})
```

- [ ] **Step 6: Add the scripts to `package.json`**

```json
{
  "typecheck": "effect-tsgo tsc -p tsconfig.json",
  "lint": "oxlint",
  "format": "oxfmt",
  "format:check": "oxfmt --check",
  "test": "vitest run",
  "check": "pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm test"
}
```

- [ ] **Step 7: Write the failing test `tests/tools/hash.test.ts`**

```ts
import { mkdtempSync, readFileSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test } from "vitest"
import { contentHash, directoryHash, writeHashed } from "../../tools/hash.ts"

const abc = new TextEncoder().encode("abc")

test("contentHash is the first 16 hex digits of SHA-256", () => {
  expect(contentHash(abc)).toBe("ba7816bf8f01cfea")
})

test("directoryHash does not depend on member order", () => {
  const a = { path: "0/0/0.webp", hash: "1111111111111111" }
  const b = { path: "0/0/1.webp", hash: "2222222222222222" }
  expect(directoryHash([a, b])).toBe(directoryHash([b, a]))
  expect(directoryHash([a, b])).not.toBe(directoryHash([a]))
  expect(directoryHash([a, b])).toMatch(/^[0-9a-f]{16}$/)
})

test("writeHashed puts the hash in the file name and creates the directory", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "atlas-")), "nested", "out")
  const name = writeHashed(dir, "features", "json", abc)
  expect(name).toBe("features.ba7816bf8f01cfea.json")
  expect(readdirSync(dir)).toEqual([name])
  expect(readFileSync(join(dir, name), "utf8")).toBe("abc")
})
```

- [ ] **Step 8: Run the test to verify it fails**

Run: `pnpm test`
Expected: FAIL, cannot find `../../tools/hash.ts`.

- [ ] **Step 9: Implement the three functions in `tools/hash.ts`**

Use `createHash("sha256")` from `node:crypto` and the synchronous `node:fs` calls.

- [ ] **Step 10: Run every check**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: 3 tests pass; the other three commands exit 0. If `format:check` lists files, run `pnpm run format` and rerun.

- [ ] **Step 11: Create `AGENTS.md`**

Add the pointer to `node_modules/effect/AGENTS.md` as the `effect-ts` skill in `.claude/skills/effect-ts/SKILL.md` describes, and one line each for: the four check scripts, the import-extension rule, and "read `docs/superpowers/plans/2026-12-07-atlas.md` before changing a schema".

- [ ] **Step 12: Commit**

```bash
git add package.json pnpm-lock.yaml pnpm-workspace.yaml .gitignore tsconfig.json .oxlintrc.json vitest.config.ts AGENTS.md tools/hash.ts tests/tools/hash.test.ts
git commit -m "chore: scaffold the toolchain and add content hashing"
```

---

### Task 2: The manifest schemas

**Files:**
- Create: `src/data/schema.ts`
- Test: `tests/data/schema.test.ts`

**Interfaces:**
- Produces, from `src/data/schema.ts`, each as an Effect schema with a type of the same name:
  - Brands on strings: `RegionId`, `FeatureId`, `FloorId`, `StringId`, `QuestId`, `ObjectiveId`, `LocaleTag`. A `StringId` holds the game's decimal text ID, such as `"1079710"`.
  - Brands on finite numbers: `WorldMetres`, `LayerPixels`. Brand on integers: `TileCoord`, of either sign, since a level without tiles has the empty box from 0 to −1 (Plan 03).
  - `Expansion`: literals `base`, `hearts-of-stone`, `blood-and-wine`.
  - `LayerKind`: literals `regional`, `outdoor`.
  - `SourceRef`: `bundle: string`, `depotPath: string`, `recordIndex: number` (a non-negative integer), `contentHash: string`.
  - `WorldPoint`: `x: WorldMetres`, `y: WorldMetres`. `WorldPosition`: `x`, `y`, `z`, all `WorldMetres`.
  - `Feature`: `id: FeatureId`, `sourceTag: string`, `kind: string`, `pinType: string`, `position: WorldPosition`, optional `teleportPosition: WorldPosition`, optional `nameStringId: StringId`, `expansion: Expansion`, `source: SourceRef`.
  - `FeaturesFile`: `region: RegionId`, `features: ReadonlyArray<Feature>`.
  - `TileLevel`: `z: number` (a non-negative integer, the index in `resolutions`), `minX`, `maxX`, `minY`, `maxY` as `TileCoord`, `absent: ReadonlyArray<{ x: TileCoord; y: TileCoord }>`.
  - `TileLayer`: tagged union. `Available`: `kind: LayerKind`, `urlTemplate: string`, `tileSize: number` (a positive integer), `origin: WorldPoint`, `resolutions: ReadonlyArray<number>` (each positive and finite), `levels: ReadonlyArray<TileLevel>`. `Unavailable`: `kind: LayerKind`, `reason` literal `not-in-build` or `not-extracted`.
  - `ControlPoint`: `name: string`, optional `featureId: FeatureId`, `world: WorldPoint`, `layer: LayerKind`, `pixel: { x: LayerPixels; y: LayerPixels }`, `heldOut: boolean`.
  - `RegionManifest`: `id: RegionId`, `gameWorld: string`, `bounds: { minX; minY; maxX; maxY }` in `WorldMetres`, `layers: ReadonlyArray<TileLayer>`, `controlPoints: ReadonlyArray<ControlPoint>`, `files: { features: string; interiors?: string; quests?: string }`.
  - `StringsFile`: `locale: LocaleTag`, `strings`: record from `StringId` to string. A key that is not a `StringId` fails decoding.
  - `CoverageSource`: `family: string`, optional `region: RegionId`, `found: number`, `emitted: number`, optional `expected: number`, `skipped: ReadonlyArray<{ reason: string; count: number }>`.
  - `CoverageReport`: `gameBuild: string`, `sources: ReadonlyArray<CoverageSource>`, `collisions: ReadonlyArray<{ region: RegionId; kind: string; sourceTag: string; ids: ReadonlyArray<FeatureId> }>` (one entry per group of records that share a region, kind and tag), `unresolved: ReadonlyArray<{ kind: string; reference: string; reason: string }>`, `encodings: ReadonlyArray<{ region: RegionId; layer: LayerKind; setting: string; bytes: number }>`.
  - `AtlasEntry`: `schemaVersion` literal `1`, `gameBuild: string`, `regions: ReadonlyArray<{ id: RegionId; manifest: string; nameStringIds: ReadonlyArray<StringId> }>` (a region can carry two of the game's area names, such as Novigrad and Velen), `locales: ReadonlyArray<{ tag: LocaleTag; table: string; strings: string }>`, `coverage: string`.
- Later plans add `InteriorIndex`, `QuestIndex`, `QuestLocation` and `SaveDecodeResult` to this file.

API forms checked in the prototype: `Schema.String.pipe(Schema.brand("RegionId"))`, `Schema.Finite`, `Schema.Literals([...])`, `Schema.Struct`, `Schema.Array`, `Schema.optionalKey`, `Schema.TaggedUnion({ Available: {...}, Unavailable: {...} })`, `Schema.decodeUnknownSync`, `Schema.encodeSync`, `Schema.Record(Schema.String, Schema.String)`. Examples of the current forms are under `node_modules/effect/ai-docs/src`.

- [ ] **Step 1: Write the failing test `tests/data/schema.test.ts`**

```ts
import { Schema } from "effect"
import { expect, test } from "vitest"
import { AtlasEntry, Feature, FeatureId, LayerPixels, RegionId, RegionManifest, TileLayer, WorldMetres } from "../../src/data/schema.ts"

const feature = {
  id: "velen-novigrad/RoadSign/downwarren",
  sourceTag: "downwarren",
  kind: "pin",
  pinType: "RoadSign",
  position: { x: 1446.26, y: -328.7, z: 9.93 },
  expansion: "base",
  source: { bundle: "startup.bundle", depotPath: "game/hub_pins/novigrad.w2em", recordIndex: 12, contentHash: "ba7816bf8f01cfea" },
}

const manifest = {
  id: "velen-novigrad",
  gameWorld: "novigrad",
  bounds: { minX: -2000, minY: -2000, maxX: 2000, maxY: 2000 },
  layers: [
    {
      _tag: "Available",
      kind: "outdoor",
      urlTemplate: "tiles/outdoor-0123456789abcdef/{z}/{x}/{y}.webp",
      tileSize: 512,
      origin: { x: -2000, y: 2000 },
      resolutions: [8, 4],
      levels: [{ z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] }, { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 1 }] }],
    },
    { _tag: "Unavailable", kind: "regional", reason: "not-in-build" },
  ],
  controlPoints: [],
  files: { features: "features.ba7816bf8f01cfea.json" },
}

test("a feature round-trips through decode and encode", () => {
  const decoded = Schema.decodeUnknownSync(Feature)(feature)
  expect(Schema.encodeSync(Feature)(decoded)).toEqual(feature)
  expect("teleportPosition" in decoded).toBe(false)
})

test("a region manifest round-trips, with both layer variants", () => {
  const decoded = Schema.decodeUnknownSync(RegionManifest)(manifest)
  expect(Schema.encodeSync(RegionManifest)(decoded)).toEqual(manifest)
  expect(decoded.layers.map((layer) => layer._tag)).toEqual(["Available", "Unavailable"])
})

test("a wrong field type fails and names the field", () => {
  const bad = { ...feature, position: { x: "1446.26", y: -328.7, z: 9.93 } }
  expect(() => Schema.decodeUnknownSync(Feature)(bad)).toThrow(/position/)
})

test("an unknown layer tag and an unknown schema version fail", () => {
  expect(() => Schema.decodeUnknownSync(TileLayer)({ _tag: "Pending", kind: "outdoor" })).toThrow()
  expect(() => Schema.decodeUnknownSync(AtlasEntry)({ schemaVersion: 2, gameBuild: "x", regions: [], locales: [], coverage: "c.json" })).toThrow(/schemaVersion/)
})

test("layers are matched exhaustively", () => {
  const describe = (layer: TileLayer): string =>
    TileLayer.match(layer, { Available: (a) => `tiles ${a.tileSize}`, Unavailable: (u) => `none: ${u.reason}` })
  const [first, second] = Schema.decodeUnknownSync(RegionManifest)(manifest).layers
  expect(describe(first!)).toBe("tiles 512")
  expect(describe(second!)).toBe("none: not-in-build")
})

test("brands do not mix", () => {
  const region: RegionId = Schema.decodeUnknownSync(RegionId)("velen-novigrad")
  const metres: WorldMetres = Schema.decodeUnknownSync(WorldMetres)(12.5)
  // @ts-expect-error a FeatureId is not a RegionId
  const wrongId: RegionId = Schema.decodeUnknownSync(FeatureId)("velen-novigrad/RoadSign/x")
  // @ts-expect-error pixels are not metres
  const wrongUnit: WorldMetres = Schema.decodeUnknownSync(LayerPixels)(12.5)
  // @ts-expect-error a plain string is not a RegionId
  const plain: RegionId = "velen-novigrad"
  expect([region, metres, wrongId, wrongUnit, plain]).toHaveLength(5)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test tests/data/schema.test.ts`
Expected: FAIL, cannot find `../../src/data/schema.ts`.

- [ ] **Step 3: Write `src/data/schema.ts` from the Interfaces block**

Export each schema as a `const` and its type with `export type X = typeof X.Type`. Optional fields use `Schema.optionalKey`, so an absent key stays absent.

- [ ] **Step 4: Run the checks**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: 9 tests pass in total; the other commands exit 0. `typecheck` passing is what proves the three `@ts-expect-error` lines: an unused one is a compile error.

- [ ] **Step 5: Commit**

```bash
git add src/data/schema.ts tests/data/schema.test.ts
git commit -m "feat: define the manifest schemas and branded types"
```

---

### Task 3: The app shell, translated, tested in a real browser

**Files:**
- Create: `index.html`, `vite.config.ts`, `src/main.tsx`, `src/App.tsx`, `src/router.tsx`
- Create: `src/routes/Root.tsx`, `src/routes/Home.tsx`, `src/routes/About.tsx`
- Create: `i18next.config.ts`, `src/i18n/i18n.ts`, `src/i18n/locales/en/ui.json`
- Generated, committed: `src/i18n/i18next.d.ts`, `src/i18n/resources.d.ts`
- Modify: `vitest.config.ts`, `package.json`
- Test: `tests/app/shell.browser.test.tsx`

**Interfaces:**
- Produces:
  - `src/i18n/i18n.ts`: default export the i18next instance; `export const i18nReady: Promise<unknown>`. Namespace `ui`, `lng: "en"`, `fallbackLng: "en"`, catalogs loaded per locale with a dynamic `import()` through `i18next-resources-to-backend`.
  - `src/router.tsx`: `export const rootRoute`, `export const routeTree`, `export const createAppRouter = () => createRouter({ routeTree })`, and the `Register` module declaration for the router type. Routes: `/` (`Home`) and `/about` (`About`). Later plans add children to `rootRoute`.
  - `src/App.tsx`: `export function App({ router }: { router: ReturnType<typeof createAppRouter> })`, rendering `RouterProvider` inside a `Suspense` boundary.
  - Catalog keys in `ui.json`: `app.title`, `nav.home`, `nav.about`, `home.intro`, `about.heading`, `about.notice`, `about.credits`, `loading`.
- Produces the scripts `dev`, `i18n:types`, `i18n:check`.

Copy: `app.title` is `The Witcher 3 Atlas`. `about.notice` is the quoted sentence under "Required notice" in `docs/distribution.md`, copied exactly; it is shown in the footer of every page. `about.credits` is the credits line described there. The other strings are plain English labels.

- [ ] **Step 1: Create `vite.config.ts`**

```ts
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [react({ compiler: true })],
})
```

- [ ] **Step 2: Add the `browser` project to `vitest.config.ts`**

Add a second entry to `projects`. A project does not inherit the root Vite config, so it repeats the plugin:

```ts
{
  plugins: [react({ compiler: true })],
  test: {
    name: "browser",
    include: ["tests/**/*.browser.test.{ts,tsx}"],
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      instances: [{ browser: "chromium" }],
      screenshotFailures: false,
    },
  },
}
```

with `import react from "@vitejs/plugin-react"` and `import { playwright } from "@vitest/browser-playwright"`.

Run: `pnpm exec playwright install chromium`
Expected: the browser is present; a second run reports nothing to download.

- [ ] **Step 3: Create `i18next.config.ts` and the English catalog**

```ts
import { defineConfig } from "i18next-cli"

export default defineConfig({
  locales: ["en"],
  extract: {
    input: ["src/**/*.{ts,tsx}"],
    output: "src/i18n/locales/{{language}}/{{namespace}}.json",
    defaultNS: "ui",
    primaryLanguage: "en",
  },
  types: {
    input: ["src/i18n/locales/en/*.json"],
    output: "src/i18n/i18next.d.ts",
    resourcesFile: "src/i18n/resources.d.ts",
  },
  lint: { checkTranslationPlaceholders: "error" },
})
```

Write `src/i18n/locales/en/ui.json` with the eight keys from the Interfaces block as nested objects.

Add the scripts:

```json
{
  "dev": "vite",
  "i18n:types": "i18next-cli types",
  "i18n:check": "i18next-cli types --ci && i18next-cli status && i18next-cli status --unused && i18next-cli lint"
}
```

Run: `pnpm run i18n:types`
Expected: `src/i18n/i18next.d.ts` and `src/i18n/resources.d.ts` exist, and `resources.d.ts` lists the eight keys.

- [ ] **Step 4: Write the failing test `tests/app/shell.browser.test.tsx`**

```tsx
import { afterEach, beforeEach, expect, test } from "vitest"
import { page } from "vitest/browser"
import { render } from "vitest-browser-react"
import { App } from "../../src/App.tsx"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import { createAppRouter } from "../../src/router.tsx"
import { About } from "../../src/routes/About.tsx"

let start = ""
beforeEach(() => {
  start = location.href
})
afterEach(() => {
  history.replaceState(null, "", start)
})

test("the home route shows the translated title and the fan-work notice", async () => {
  history.replaceState(null, "", "/")
  await render(<App router={createAppRouter()} />)
  await expect.element(page.getByRole("heading", { level: 1, name: en.app.title })).toBeVisible()
  await expect.element(page.getByRole("contentinfo")).toHaveTextContent(en.about.notice)
})

test("the about link navigates and shows the credits", async () => {
  history.replaceState(null, "", "/")
  await render(<App router={createAppRouter()} />)
  await page.getByRole("link", { name: en.nav.about }).click()
  await expect.element(page.getByText(en.about.credits)).toBeVisible()
  await expect.element(page.getByRole("contentinfo")).toHaveTextContent(en.about.notice)
  expect(location.pathname).toBe("/about")
})

test("opening /about directly renders the about page", async () => {
  history.replaceState(null, "", "/about")
  await render(<App router={createAppRouter()} />)
  await expect.element(page.getByRole("heading", { name: en.about.heading })).toBeVisible()
})

test("an unknown path shows the not-found text and a way home", async () => {
  history.replaceState(null, "", "/no/such/page")
  await render(<App router={createAppRouter()} />)
  await expect.element(page.getByRole("link", { name: en.nav.home })).toBeVisible()
})

test("the component under test was compiled by React Compiler", () => {
  expect(About.toString()).toContain("$[")
})
```

- [ ] **Step 5: Run the test to verify it fails**

Run: `pnpm test --project browser`
Expected: FAIL, cannot find `../../src/App.tsx`.

- [ ] **Step 6: Write the app shell**

- `src/i18n/i18n.ts`: `i18next.use(initReactI18next).use(resourcesToBackend((lng: string, ns: string) => import(`./locales/${lng}/${ns}.json`))).init({ lng: "en", fallbackLng: "en", ns: ["ui"], defaultNS: "ui", interpolation: { escapeValue: false } })`; export the promise as `i18nReady`.
- `src/routes/Root.tsx`: `export function Root()`: a `header` with an `h1` holding `app.title`, a `nav` with links to `/` and `/about`, then `<Outlet />`, then a `footer` holding `about.notice`. `export function NotFound()`: a short message and a link home, used as the root route's `notFoundComponent`.
- `src/routes/Home.tsx`: `export function Home()`: a paragraph with `home.intro`.
- `src/routes/About.tsx`: `export function About()`: an `h2` with `about.heading`, then `about.credits` as a paragraph.
- `src/router.tsx`: `createRootRoute({ component: Root, notFoundComponent: NotFound })`, two `createRoute` children, as in the Interfaces block.
- `src/App.tsx`: imports `./i18n/i18n.ts` for its side effect and renders `<Suspense fallback={null}><RouterProvider router={router} /></Suspense>`.
- `src/main.tsx`: `createRoot(document.getElementById("root")!).render(<StrictMode><App router={createAppRouter()} /></StrictMode>)`.
- `index.html`: `<html lang="en">`, a `<div id="root">`, and `<script type="module" src="/src/main.tsx">`. The `<title>` is the one string outside the catalog: `The Witcher 3 Atlas`.

Add the not-found message as catalog key `notFound.message`, then run `pnpm run i18n:types`.

- [ ] **Step 7: Run the checks**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run i18n:check`
Expected: 5 browser tests and 9 unit tests pass; every other command exits 0.

- [ ] **Step 8: Verify the guards bite**

Temporarily add `<p>Hello</p>` to `src/routes/Home.tsx`.
Run: `pnpm run lint`
Expected: FAIL with `react/jsx-no-literals` on that line. Remove the line.

Temporarily add `"unused": { "key": "x" }` to `ui.json`.
Run: `pnpm run i18n:check`
Expected: FAIL: the types are stale, and after `pnpm run i18n:types` the unused key is reported. Remove the key and run `pnpm run i18n:types` again.

- [ ] **Step 9: Commit**

```bash
git add index.html vite.config.ts vitest.config.ts package.json i18next.config.ts src tests/app
git commit -m "feat: add the translated app shell with browser tests"
```

---

### Task 4: Build the app and open it with Playwright Test

**Files:**
- Create: `playwright.config.ts`, `e2e/smoke.spec.ts`
- Modify: `package.json`

**Interfaces:**
- Produces the scripts `build`, `preview`, `test:e2e`.
- Produces: `e2e/smoke.spec.ts`, which later plans extend, and the `ATLAS_BASE_URL` convention: when set, tests run against that origin and no local server is started.

- [ ] **Step 1: Add the scripts**

```json
{
  "build": "vite build",
  "preview": "vite preview --port 4173 --strictPort",
  "test:e2e": "playwright test"
}
```

- [ ] **Step 2: Create `playwright.config.ts`**

```ts
import { defineConfig, devices } from "@playwright/test";

/** When set, the tests run against this origin (no path) and no local server is started. */
const external = process.env["ATLAS_BASE_URL"];
/** The origin of `pnpm run preview`. */
const local = "http://localhost:4173";
/**
 * Set by a caller that has just built `dist/`, as the CI workflow does. Otherwise the server
 * command builds first, so a run never tests a stale build.
 */
const prebuilt = process.env["ATLAS_PREBUILT"] !== undefined;

export default defineConfig({
  testDir: "e2e",
  forbidOnly: process.env["CI"] !== undefined,
  use: { baseURL: external ?? local, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer:
    external === undefined
      ? {
          command: prebuilt ? "pnpm run preview" : "pnpm run build && pnpm run preview",
          url: local,
          reuseExistingServer: false,
        }
      : [],
});
```

- [ ] **Step 3: Write `e2e/smoke.spec.ts`**

```ts
import { expect, test } from "@playwright/test"

test("the built app opens on the home page", async ({ page }) => {
  await page.goto("/")
  await expect(page.getByRole("heading", { level: 1, name: "The Witcher 3 Atlas" })).toBeVisible()
  await expect(page).toHaveTitle("The Witcher 3 Atlas")
})

test("a deep link to /about survives a reload and Back returns home", async ({ page }) => {
  await page.goto("/")
  await page.getByRole("link", { name: "About" }).click()
  await expect(page).toHaveURL(/\/about$/)
  await page.reload()
  await expect(page.getByRole("heading", { level: 2 })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
})

test("no console errors on load", async ({ page }) => {
  const errors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("/")
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  expect(errors).toEqual([])
})
```

- [ ] **Step 4: Run it**

Run: `pnpm run build && pnpm run test:e2e`
Expected: the build writes `dist/`; 3 tests pass.

- [ ] **Step 5: Commit**

```bash
git add playwright.config.ts e2e/smoke.spec.ts package.json
git commit -m "test: open the built app with Playwright Test"
```

---

### Task 5: Continuous integration

**Files:**
- Create: `.github/workflows/ci.yml`

**Interfaces:**
- Produces: one job, `check`, that later plans extend with `pnpm run data:fixtures` before the build step.

- [ ] **Step 1: Create the workflow**

```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:
# A newer push to a pull request cancels the older run. A run on main gets a group of its own,
# because runs that share a group replace each other while they wait.
concurrency:
  group: ${{ github.workflow }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}
  cancel-in-progress: true
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v7
      # Installs the pnpm version named in devEngines.packageManager in package.json. It comes
      # before setup-node, whose pnpm cache runs `pnpm store path`.
      - uses: pnpm/action-setup@v6
      - uses: actions/setup-node@v7
        with:
          node-version-file: package.json
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      # From here to the tests: the `check` script of package.json, one step each so a failure
      # names its step. A check added there is added here.
      - run: pnpm run typecheck
      - run: pnpm run lint
      - run: pnpm run format:check
      - run: pnpm run i18n:check
      # Every test runs headless, so the headed Chromium build is not downloaded.
      - run: pnpm exec playwright install --with-deps --only-shell chromium
      - run: pnpm test
      - run: pnpm run build
      - run: pnpm run test:e2e
        env:
          # The step above built dist/, so the test server only previews it.
          ATLAS_PREBUILT: "1"
      - if: failure()
        uses: actions/upload-artifact@v7
        with:
          name: test-results
          path: test-results/
          if-no-files-found: ignore
```

- [ ] **Step 2: Run the same sequence locally**

Run: `pnpm install --frozen-lockfile && pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run i18n:check && pnpm test && pnpm run build && ATLAS_PREBUILT=1 pnpm run test:e2e`
Expected: every command exits 0.

- [ ] **Step 3: Commit and watch the first run**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: run the checks, tests and build on every push"
```

Push the branch and open the run. This is the first time Browser Mode runs on Linux, which the stack decisions list as not verified. If the `browser` project fails there and passes locally, fix it in this task before starting the next plan, and record the cause in `docs/stack.md` under Testing.
