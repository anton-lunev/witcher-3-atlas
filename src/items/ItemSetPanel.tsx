import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { namedItemText } from "../data/names.ts";
import type { SearchFile, StringId, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { PANEL_GLASS, SECTION_HEADING, SUB_COUNTER } from "../ui/classes.ts";
import { ListAction } from "../ui/ListRow.tsx";
import { ItemIcon, LINE_TEXT, QUALITY } from "../ui/ItemList.tsx";
import { ViewHeader } from "../ui/ViewHeader.tsx";
import type { GivenThing, SetSources } from "./browse.ts";
import {
  FitSources,
  OtherRegions,
  type SourcePanelProps,
  sourceRegions,
  sourceStatus,
} from "./SourceRegions.tsx";
import { chooseLabel, distinctionLine, localizedNames } from "./row-label.ts";
import { rowNames } from "./row-names.ts";
import { findSources, regionTotals } from "./sources.ts";

export type ItemSetState =
  | { readonly _tag: "loading" }
  | { readonly _tag: "failed" }
  | { readonly _tag: "ready"; readonly file: SearchFile; readonly found: SetSources };

// docs/ui.md section 6.25: the item view for several items. It sums up the region's places,
// lists the other regions and the items; the places are the pins.
export function ItemSetPanel(
  props: SourcePanelProps & {
    readonly besideTabs: boolean;
    readonly names: ReadonlyArray<StringId>;
    readonly state: ItemSetState;
  },
): ReactNode {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const { state, strings } = props;
  const heading = t("items.set.heading", {
    count: props.names.length,
    formatted: formatNumber(props.names.length, i18n.language),
  });
  const file = state._tag === "ready" ? state.file : undefined;
  const totals = state._tag === "ready" ? regionTotals(state.found) : [];
  const { current, others } = sourceRegions(file, totals, props.region, props.regions, strings);
  const status =
    state._tag === "ready"
      ? undefined
      : t(state._tag === "loading" ? "items.loading" : "items.failed");
  const words =
    file === undefined
      ? undefined
      : { t, language: i18n.language, file, strings, regions: props.regions };
  const named =
    words === undefined
      ? undefined
      : localizedNames(rowNames(words.file, undefined, undefined, strings), words);
  const items = props.names.flatMap((name) => {
    const text = namedItemText(strings, name);
    const found = file === undefined ? undefined : findSources(file, name);
    if (text === undefined || words === undefined || named === undefined) return [];
    const row = named.of(name);
    const label = chooseLabel(props.besideTabs ? "set" : "map", text, row, words);
    const distinction = distinctionLine(row.distinction, words, true);
    return [{ name, text, found, label, distinction }];
  });
  return (
    <section
      ref={props.ref}
      tabIndex={-1}
      aria-labelledby={headingId}
      className={`${props.embedded ? "" : PANEL_GLASS} grid gap-w3-block p-w3-inset text-w3-body w3-type-counter ${props.className ?? ""}`}
    >
      <ViewHeader
        headingId={headingId}
        heading={heading}
        {...sourceStatus(status, current, t, i18n.language)}
        {...(props.onCopyLink === undefined
          ? {}
          : { copy: { name: t("share.items"), onCopy: props.onCopyLink } })}
        close={{ label: t("items.closeLabel", { heading }), onClose: props.onClose }}
      />
      <FitSources onFit={props.onFit} />
      <OtherRegions others={others} onRegion={props.onRegion} />
      {items.length === 0 ? null : (
        <div className="grid gap-w3-heading">
          <h3 className={SECTION_HEADING}>{t("items.set.shown")}</h3>
          <ul>
            {items.map(({ name, text, found, label, distinction }) => (
              <li key={name} className="odd:bg-w3-list-band">
                <ListAction onClick={() => props.onOpenItem(name)} aria-label={label}>
                  <ItemIcon icon={found?.icon} />
                  <span className={`${LINE_TEXT} ${QUALITY.get(found?.quality ?? 1) ?? ""}`}>
                    {text}
                    {distinction === "" ? null : (
                      <span className={`block ${SUB_COUNTER}`}>{distinction}</span>
                    )}
                  </span>
                </ListAction>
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
