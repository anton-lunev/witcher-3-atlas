import { Suspense, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { AtlasEntry, BestiaryId, RegionId, StringsFile } from "../../data/schema.ts";
import { useCopyLink } from "../../state/useCopyLink.ts";
import { CardHeader } from "../../ui/CardHeader.tsx";
import { CloseButton } from "../../ui/CloseButton.tsx";
import { CopyLinkButton } from "../../ui/CopyLinkButton.tsx";
import { EntryDialogShell } from "../../ui/GameDialog.tsx";
import { entryName, type BestiaryIndex } from "../model.ts";
import type { MonsterEntry } from "./MonsterEntry.tsx";

export function MonsterDialog(props: {
  readonly Entry: typeof MonsterEntry;
  readonly entity: string;
  readonly id: BestiaryId | undefined;
  readonly region: RegionId;
  readonly regions: AtlasEntry["regions"];
  readonly index: BestiaryIndex | undefined;
  readonly failed: boolean;
  readonly strings: StringsFile | undefined;
  readonly opener: HTMLElement | undefined;
  readonly onMap: (id: BestiaryId) => void;
  readonly onClose: () => void;
  // Once the entry shows, in the commit that shows it: the server's copy of it may go.
  readonly onShown?: (() => void) | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const title = useRef<HTMLHeadingElement>(null);
  const { id, index, strings, onClose } = props;
  const entry = id === undefined ? undefined : index?.entries.get(id);
  const name =
    entry === undefined
      ? t("monster.entry")
      : entryName(entry, strings, t("monster.browse.unnamed"));
  const copy = useCopyLink(props.region);
  return (
    <EntryDialogShell
      label={t("monster.full.dialog", { name })}
      opener={props.opener}
      initialFocus={() => title.current}
      copy={copy}
      width="5xl"
      scroll="columns"
      onClose={onClose}
    >
      <div className="shrink-0 bg-w3-panel-solid pt-1">
        <CardHeader
          level={1}
          room={2}
          title={name}
          titleRef={title}
          controls={
            <>
              <CopyLinkButton
                name={t("monster.full.copy")}
                onCopy={(from) => copy.copy({ entity: props.entity }, from)}
              />
              <CloseButton label={t("monster.full.close", { name })} onClick={onClose} />
            </>
          }
        />
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-w3-inset w3-scroll">
        {entry === undefined || index === undefined ? (
          <p role="status" className="text-w3-body w3-type-body">
            {props.failed
              ? t("monster.browse.failed")
              : index === undefined
                ? t("monster.browse.loading")
                : t("monster.view.unknown")}
          </p>
        ) : (
          <Suspense
            fallback={
              <p className="w3-wait text-w3-body w3-type-body" role="status">
                {t("monster.browse.loading")}
              </p>
            }
          >
            <props.Entry
              onShown={props.onShown}
              entry={entry}
              index={index}
              strings={strings}
              regions={props.regions}
              onMap={() => props.onMap(entry.id)}
              titled
            />
          </Suspense>
        )}
      </div>
    </EntryDialogShell>
  );
}
