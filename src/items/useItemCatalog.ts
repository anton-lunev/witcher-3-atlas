import { useAtomValue } from "@effect/atom-react";
import {
  activeLocaleAtom,
  catalogStringsAtom,
  isSettledFailure,
  itemCatalogAtom,
  successOf,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import type { ItemCatalogFile, StringsFile } from "../data/schema.ts";

// "absent": the atlas lists no catalogue (an extract before 2026-12-11), so nothing is added.
export type ItemCatalogState =
  | { readonly _tag: "off" }
  | { readonly _tag: "loading" }
  | { readonly _tag: "failed" }
  | { readonly _tag: "absent" }
  | { readonly _tag: "ready"; readonly catalog: ItemCatalogFile; readonly strings: StringsFile };

// The item catalogue and its texts (docs/data-sources.md, Item catalogue), asked for only once
// `enabled` is first true: about 120 KB gzipped together, never at page load.
export function useItemCatalog(enabled: boolean): ItemCatalogState {
  const catalogResult = useOptionalDataAtom(enabled, itemCatalogAtom);
  const stringsResult = useOptionalDataAtom(
    enabled,
    catalogStringsAtom(useAtomValue(activeLocaleAtom)),
  );
  if (!enabled) return { _tag: "off" };
  if (isSettledFailure(catalogResult) || isSettledFailure(stringsResult)) return { _tag: "failed" };
  const catalog = successOf(catalogResult);
  const strings = successOf(stringsResult);
  if (catalogResult._tag === "Success" && catalog === undefined) return { _tag: "absent" };
  if (catalog === undefined || strings === undefined) return { _tag: "loading" };
  return { _tag: "ready", catalog, strings };
}
