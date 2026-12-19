import { useLayoutEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  isSettledFailure,
  lootAtom,
  searchAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { namedItemText } from "../data/names.ts";
import type { AtlasEntry, RegionId, StringId, StringsFile } from "../data/schema.ts";
import { useCopyLink } from "../state/useCopyLink.ts";
import { EntryDialogShell } from "../ui/GameDialog.tsx";
import { ItemSourcesPanel, type ItemSourcesState } from "./ItemSourcesPanel.tsx";
import { findSources } from "./sources.ts";
import { useItemCatalog } from "./useItemCatalog.ts";

// An item's entry at its own address (`/items/aerondight`): the item view, in a dialog over the map
// as a bestiary entry is (SEO plan section 5). Inside the app the same view opens in the panel.
export function ItemDialog(props: {
  readonly entity: string;
  readonly name: StringId | undefined;
  // The address's entry is not known yet: the slugs are still loading.
  readonly loading: boolean;
  readonly region: RegionId;
  readonly regions: AtlasEntry["regions"];
  readonly strings: StringsFile | undefined;
  readonly opener: HTMLElement | undefined;
  readonly onFit: (name: StringId) => void;
  readonly onOpenItem: (name: StringId) => void;
  readonly onRegion: (region: RegionId, name: StringId) => void;
  readonly onClose: () => void;
  readonly onShown?: (() => void) | undefined;
  // Under the item: its trail and links (src/seo/EntryDialog.tsx).
  readonly children?: ReactNode;
}): ReactNode {
  const { t } = useTranslation();
  const { name, strings, onClose } = props;
  const searchResult = useDataAtom(searchAtom);
  const file = successOf(searchResult);
  const found = file === undefined || name === undefined ? undefined : findSources(file, name);
  const catalog = useItemCatalog(file !== undefined && name !== undefined && found === undefined);
  const loot = successOf(useDataAtom(lootAtom));
  const state: ItemSourcesState =
    file !== undefined && name !== undefined
      ? { _tag: "ready", file, found }
      : isSettledFailure(searchResult) || file !== undefined
        ? { _tag: "failed" }
        : { _tag: "loading" };
  const copy = useCopyLink(props.region);
  const label = t("items.dialog", {
    name: (name === undefined ? undefined : namedItemText(strings, name)) ?? t("items.unnamed"),
  });
  const shown =
    state._tag === "ready" &&
    loot !== undefined &&
    (found !== undefined || catalog._tag === "ready" || catalog._tag === "failed");
  const { onShown } = props;
  useLayoutEffect(() => {
    if (shown) onShown?.();
  }, [shown, onShown]);
  return (
    <EntryDialogShell
      label={label}
      opener={props.opener}
      initialFocus="content"
      copy={copy}
      width="xl"
      scroll="content"
      onClose={onClose}
    >
      {name === undefined ? (
        <p role="status" className="p-w3-inset text-w3-body w3-type-body">
          {props.loading ? t("items.loading") : t("items.unknown")}
        </p>
      ) : (
        <ItemSourcesPanel
          embedded
          headingLevel={1}
          name={name}
          state={state}
          region={props.region}
          regions={props.regions}
          strings={strings}
          catalog={catalog}
          loot={loot}
          onFit={() => props.onFit(name)}
          onOpenItem={props.onOpenItem}
          onRegion={(region) => props.onRegion(region, name)}
          onClose={onClose}
          onCopyLink={(opener) => copy.copy({ entity: props.entity }, opener)}
        />
      )}
      {props.children === undefined || props.children === null ? null : (
        <div className="px-w3-inset pb-w3-inset">{props.children}</div>
      )}
    </EntryDialogShell>
  );
}
