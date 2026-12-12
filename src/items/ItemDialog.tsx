import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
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
import { DIALOG_FILL } from "../ui/classes.ts";
import { CopyLinkStatus } from "../ui/CopyLinkStatus.tsx";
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
    <Dialog
      defaultOpen
      onOpenChange={(next, details) => {
        if (next) return;
        if (copy.state._tag === "manual" && details.reason === "escape-key") {
          details.cancel();
          copy.dismiss();
        } else onClose();
      }}
    >
      <DialogBackdrop className="fixed inset-0" />
      <DialogContent
        aria-label={label}
        initialFocus="content"
        {...(props.opener === undefined ? {} : { finalFocus: props.opener })}
        className={`${DIALOG_FILL} fixed inset-0 z-50 m-auto flex h-dvh w-full w3-frame-dialog flex-col overflow-y-auto overscroll-contain outline-none w3-scroll lg:h-fit lg:max-h-w3-dialog-height lg:max-w-xl`}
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
        <CopyLinkStatus state={copy.state} onDismiss={copy.dismiss} />
      </DialogContent>
    </Dialog>
  );
}
