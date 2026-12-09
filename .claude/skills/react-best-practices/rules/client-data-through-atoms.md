---
title: Load Data Through the Data Service and Its Atoms
impact: HIGH
impactDescription: one request and one cached value per file, shared by every reader
tags: client, data-fetching, atoms, effect, deduplication
---

## Load Data Through the Data Service and Its Atoms

Every file the atlas loads (the entry manifest, region manifests, features, game strings; later
the legend, interiors and quests) comes from one Effect service that calls `fetch` and decodes with
the schemas in `src/data/schema.ts`. React reads it through `@effect/atom-react` atom families,
with `useDataAtom` from `src/data/atlas-data.ts`: `useAtomValue`, plus one retry when the
component mounts while the atom holds a failure, so a failed load is not kept for the session.
Components that read the same atom share one request and one value (checked: two components
reading one region caused one request, `docs/stack.md`, Loading and storing data).

Do not `fetch` in a component or in `useEffect`, do not call the service from a component, and do
not add TanStack Query, SWR or another HTTP client (roadmap, Global constraints).

**Incorrect (each instance fetches, nothing is decoded, races on unmount):**

```tsx
function FeatureCount({ url }: { readonly url: string }) {
  const [count, setCount] = useState<number | undefined>(undefined);
  useEffect(() => {
    void fetch(url)
      .then((response) => response.json())
      .then((file) => setCount(file.features.length));
  }, [url]);
  return <p>{count}</p>;
}
```

**Correct (the atom; its value is shared and typed):**

```tsx
import { AsyncResult } from "effect/reactivity";
import { useTranslation } from "react-i18next";
import { featuresAtom, useDataAtom } from "../data/atlas-data.ts";
import type { RegionId } from "../data/schema.ts";

function FeatureCount({ regionId }: { readonly regionId: RegionId }) {
  const { t } = useTranslation();
  const result = useDataAtom(featuresAtom(regionId));
  if (!AsyncResult.isSuccess(result)) return null;
  return <p>{t("feature.count", { count: result.value.features.length })}</p>;
}
```

These are the forms Plan 03 specifies and tests in `src/data/atlas-data.ts`: the `AtlasData`
service, `entryAtom`, `regionAtom(id)`, `featuresAtom(id)`, `stringsAtom(locale)`, `successOf(result)`
for the loaded value, and `failureOf(result)` for the typed error (`ManifestError`:
`ManifestRequestError`, `ManifestDecodeError`, and `ManifestNotListedError` for a region or locale
the entry does not list). A listed file that answers 404 is a `ManifestRequestError`. A failure
without a typed error (a defect) has no `failureOf`; treat it as a failed load. Tell the errors apart by
`_tag`, not by a status or a URL. Branch on the result as in `structure-early-return-one-wrapper`.

- **A new kind of file:** add a method to the service and an atom family beside the others, in the
  form the file uses (`Atom.family((key) => dataAtom((data) => data.method(key)))`; `dataAtom` wraps
  `atlasRuntime.atom(...)` with `Atom.setIdleTTL(MANIFEST_IDLE)`),
  and read it with `useDataAtom`, not `useAtomValue`. Read `node_modules/effect/AGENTS.md` before
  writing the Effect code.
- **Not loaded by the service:** map tiles and floor images (OpenLayers and `<img>`) and the UI
  translations (i18next). They need no application fetch code.
- **Caching** is the browser's HTTP cache over content-hashed files; an atom releases its value
  after 5 minutes without readers (roadmap constants).
- **Not verified in this project:** Suspense-based reads (`useAtomSuspense`) and preloading atoms
  from router loaders (`docs/stack.md`). Read the `AsyncResult` with `useDataAtom`.
- **Preferences** are atoms too, over `localStorage` (`client-localstorage-schema`).

This rule replaces Vercel's `client-swr-dedup` and the archive's `client-query-dedup`: both teach
the same idea (one shared, deduplicated request per resource) with libraries this project does not
use.
