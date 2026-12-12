import { Button } from "@ui-sdk/react/button";
import { Button as TextButton } from "../components/ui/button.tsx";
import { type ReactNode, type Ref, useId } from "react";
import { useTranslation } from "react-i18next";
import { namedItemText, regionName } from "../data/names.ts";
import type { AtlasEntry, RegionId, SearchFile, StringId, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { LIST_ACTION, PANEL_GLASS } from "../ui/classes.ts";
import { CloseButton } from "../ui/CloseButton.tsx";
import { CopyLinkButton } from "../ui/CopyLinkButton.tsx";
import { ItemIcon, LINE_TEXT, QUALITY } from "../ui/ItemList.tsx";
import type { GivenThing, SetSources } from "./browse.ts";
import { sourceSummary } from "./ItemSourcesPanel.tsx";
import { findSources, regionTotals } from "./sources.ts";

const SUB = "w3-type-counter text-w3-sub";
const HEADING = "w3-type-counter text-w3-title";

export type ItemSetState =
  | { readonly _tag: "loading" }
  | { readonly _tag: "failed" }
  | { readonly _tag: "ready"; readonly file: SearchFile; readonly found: SetSources };

// docs/ui.md section 6.25: the item view for several items. It sums up the region's places,
// lists the other regions and the items; the places are the pins.
export function ItemSetPanel(props: {
  readonly ref?: Ref<HTMLElement>;
  readonly names: ReadonlyArray<StringId>;
  readonly state: ItemSetState;
  readonly region: RegionId;
  readonly regions: AtlasEntry["regions"];
  readonly strings: StringsFile | undefined;
  readonly onFit: (() => void) | undefined;
  readonly onOpenItem: (name: StringId) => void;
  readonly onRegion: (region: RegionId) => void;
  readonly onClose: () => void;
  readonly onCopyLink?: ((opener: HTMLElement) => void) | undefined;
  readonly embedded?: boolean;
  readonly className?: string;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const { state, strings } = props;
  const heading = t("items.set.heading", {
    count: props.names.length,
    formatted: formatNumber(props.names.length, i18n.language),
  });
  const file = state._tag === "ready" ? state.file : undefined;
  const totals = state._tag === "ready" ? regionTotals(state.found) : [];
  const here = file === undefined ? -1 : file.regions.indexOf(props.region);
  const hereTotal = totals.find((total) => total.region === here);
  const others = totals.flatMap((total) => {
    const id = file?.regions[total.region];
    const listed = props.regions.find((each) => each.id === id);
    return id === undefined || total.region === here
      ? []
      : [{ id, name: listed === undefined ? id : regionName(listed, strings), total }];
  });
  const items = props.names.flatMap((name) => {
    const text = namedItemText(strings, name);
    const found = file === undefined ? undefined : findSources(file, name);
    return text === undefined ? [] : [{ name, text, found }];
  });
  return (
    <section
      ref={props.ref}
      tabIndex={-1}
      aria-labelledby={headingId}
      className={`${props.embedded ? "" : PANEL_GLASS} grid gap-w3-block p-w3-inset text-w3-body w3-type-counter ${props.className ?? ""}`}
    >
      <div className="flex items-start gap-2.5">
        <div className="grid min-w-0 flex-1">
          <h2 id={headingId} className="w3-type-row text-w3-title">
            {heading}
          </h2>
          {state._tag === "ready" ? (
            <p className={SUB}>
              {hereTotal === undefined
                ? t("items.noneHere")
                : t("items.here", { summary: sourceSummary(hereTotal, t, i18n.language) })}
            </p>
          ) : (
            <p role="status" className={SUB}>
              {state._tag === "loading" ? t("items.loading") : t("items.failed")}
            </p>
          )}
        </div>
        {/* 4 px out, so the × sits 4 px inside the frame. */}
        <div className="-me-1 -mt-1 flex">
          {props.onCopyLink === undefined ? null : (
            <CopyLinkButton name={t("share.items")} onCopy={props.onCopyLink} />
          )}
          <CloseButton label={t("items.closeLabel", { heading })} onClick={props.onClose} />
        </div>
      </div>
      {props.onFit === undefined ? null : (
        <div className="flex flex-wrap items-stretch gap-2.5">
          <TextButton onClick={props.onFit}>{t("items.fit")}</TextButton>
        </div>
      )}
      {others.length === 0 ? null : (
        <div className="grid gap-w3-heading">
          <h3 className={HEADING}>{t("items.otherRegions")}</h3>
          <ul>
            {others.map((other) => {
              const summary = sourceSummary(other.total, t, i18n.language);
              return (
                <li key={other.id} className="odd:bg-w3-list-band">
                  <Button
                    onClick={() => props.onRegion(other.id)}
                    aria-label={t("items.regionLabel", { region: other.name, summary })}
                    className={`${LIST_ACTION} flex-col items-start gap-0`}
                  >
                    <span className="w3-type-row text-w3-text">{other.name}</span>
                    <span className={SUB}>{summary}</span>
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {items.length === 0 ? null : (
        <div className="grid gap-w3-heading">
          <h3 className={HEADING}>{t("items.set.shown")}</h3>
          <ul>
            {items.map(({ name, text, found }) => (
              <li key={name} className="odd:bg-w3-list-band">
                <Button
                  onClick={() => props.onOpenItem(name)}
                  aria-label={t("items.browse.choose", { name: text })}
                  className={LIST_ACTION}
                >
                  <ItemIcon icon={found?.icon} />
                  <span className={`${LINE_TEXT} ${QUALITY.get(found?.quality ?? 1) ?? ""}`}>
                    {text}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// What the selected place gives of the shown items (docs/ui.md section 6.25).
export function SetItemsNote(props: {
  readonly given: ReadonlyArray<GivenThing>;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const line = ({ name, how }: GivenThing): string => {
    const item = namedItemText(props.strings, name) ?? t("items.unnamed");
    switch (how) {
      case "sold":
        return t("items.set.note.sold", { item });
      case "picked":
        return t("items.set.note.picked", { item });
      case "may":
        return t("items.set.note.may", { item });
      case "found":
      case "won":
      case "random":
        return t("items.set.note.found", { item });
    }
  };
  return (
    <div data-details className="mt-3.25 grid gap-1 px-3.5 text-w3-quest w3-type-counter">
      {props.given.map((thing) => (
        <p key={`${thing.name} ${thing.how}`}>{line(thing)}</p>
      ))}
    </div>
  );
}
