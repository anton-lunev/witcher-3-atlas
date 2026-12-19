import { Option, Schema } from "effect";
import { useAtomValue } from "@effect/atom-react";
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
import { activeLocaleAtom } from "../data/atlas-data.ts";
import { isLocale } from "../i18n/locales.ts";
import { defaultLocale } from "../i18n/settings.ts";
import { bestiaryIndex } from "../monsters/model.ts";
import { useEntityKeys } from "./entity-keys.ts";
import { siteAtom, usePage } from "./page-atoms.ts";
import type { PageBody } from "./page-data.ts";
import { SeoArticle } from "./SeoArticle.tsx";
import { entityPath, parseEntityKey } from "./site.ts";

export interface EntryActions {
  readonly opener: HTMLElement | undefined;
  readonly onMonsterMap: (id: BestiaryId) => void;
  readonly onItemFit: (name: StringId) => void;
  readonly onOpenItem: (name: StringId) => void;
  readonly onRegion: (region: RegionId, name: StringId) => void;
  // A link under the entry: another entry opens in its place, any other page replaces the map.
  readonly onFollow: (href: string) => void;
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
  // The entry page's trail and links; the app reads them from the entry's published page.
  readonly body?: PageBody | undefined;
}): ReactNode {
  const address = parseEntityKey(props.entity);
  const type = address?.type ?? "bestiary";
  const site = useAtomValue(siteAtom);
  const locale = useAtomValue(activeLocaleAtom);
  const lang = isLocale(locale) ? locale : defaultLocale;
  const page = usePage(
    address === undefined ? "" : entityPath({ lang, ...address }, site),
    props.body === undefined,
  );
  const body = props.body ?? (page?.body?.kind === "entry" ? page.body : undefined);
  const links =
    body === undefined ? null : (
      <div className="mt-w3-block">
        <SeoArticle
          body={body}
          headingLevel={2}
          plain
          trail
          dense
          onFollow={(href) => {
            props.actions.onFollow(href);
            return true;
          }}
        />
      </div>
    );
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
      >
        {links}
      </props.Item>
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
    >
      {links}
    </MonsterDialog>
  );
}
