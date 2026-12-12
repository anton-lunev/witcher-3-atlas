import { Option, Schema } from "effect";
import type { ReactNode } from "react";
import {
  bestiaryAtom,
  isSettledFailure,
  successOf,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import {
  BestiaryId,
  StringId,
  type AtlasEntry,
  type RegionId,
  type StringsFile,
} from "../data/schema.ts";
import type { ItemDialog } from "../items/ItemDialog.tsx";
import type { MonsterEntry } from "../monsters/full/MonsterEntry.tsx";
import { MonsterDialog } from "../monsters/full/MonsterDialog.tsx";
import { bestiaryIndex } from "../monsters/model.ts";
import { useEntityKeys } from "./entity-keys.ts";
import { parseEntityKey } from "./site.ts";

export interface EntryActions {
  readonly opener: HTMLElement | undefined;
  readonly onMonsterMap: (id: BestiaryId) => void;
  readonly onItemFit: (name: StringId) => void;
  readonly onOpenItem: (name: StringId) => void;
  readonly onRegion: (region: RegionId, name: StringId) => void;
  readonly onClose: () => void;
}

// The entry an address names (`entity=bestiary/griffins`), in the map's own entry dialog. The
// prerender renders the same component for the entry's page (src/seo/entry-server.tsx).
export function EntryDialog(props: {
  readonly Item: typeof ItemDialog;
  readonly Entry: typeof MonsterEntry;
  readonly entity: string;
  readonly region: RegionId;
  readonly regions: AtlasEntry["regions"];
  readonly strings: StringsFile | undefined;
  readonly actions: EntryActions;
  readonly onShown?: (() => void) | undefined;
}): ReactNode {
  const address = parseEntityKey(props.entity);
  const type = address?.type ?? "bestiary";
  const keys = useEntityKeys(type, address !== undefined);
  const bestiaryResult = useOptionalDataAtom(type === "bestiary", bestiaryAtom);
  const bestiary = successOf(bestiaryResult);
  const id = keys?.byKey.get(props.entity);
  const { actions } = props;
  if (type === "items")
    return (
      <props.Item
        entity={props.entity}
        name={Option.getOrUndefined(Schema.decodeUnknownOption(StringId)(id))}
        loading={keys === undefined}
        region={props.region}
        regions={props.regions}
        strings={props.strings}
        opener={actions.opener}
        onFit={actions.onItemFit}
        onOpenItem={actions.onOpenItem}
        onRegion={actions.onRegion}
        onClose={actions.onClose}
        onShown={props.onShown}
      />
    );
  return (
    <MonsterDialog
      Entry={props.Entry}
      entity={props.entity}
      id={Option.getOrUndefined(Schema.decodeUnknownOption(BestiaryId)(id))}
      region={props.region}
      regions={props.regions}
      index={keys === undefined || bestiary === undefined ? undefined : bestiaryIndex(bestiary)}
      failed={isSettledFailure(bestiaryResult)}
      strings={props.strings}
      opener={actions.opener}
      onMap={actions.onMonsterMap}
      onClose={actions.onClose}
      onShown={props.onShown}
    />
  );
}
