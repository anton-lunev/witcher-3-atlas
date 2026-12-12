import { useAtomValue } from "@effect/atom-react";
import { Button } from "@ui-sdk/react/button";
import { use, useLayoutEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  activeLocaleAtom,
  interiorsAtom,
  legendAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { featureLabel, pinTypeLabel } from "../data/names.ts";
import type { Feature, FeatureId, FloorId, LegendFile, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { levelWords } from "../interiors/level-words.ts";
import { indoorAt } from "../interiors/plans.ts";
import { useRegionParam } from "../state/url.ts";
import { FeatureProgressAliases, progressKeyOf } from "../state/feature-progress.ts";
import { filtersAtom } from "../state/preferences.ts";
import { found } from "../state/progress-model.ts";
import { progressAtom } from "../state/progress-storage.ts";
import { PANEL_GLASS } from "../ui/classes.ts";
import { CutLine } from "../ui/CutLine.tsx";
import { LegendIcon } from "../ui/FilterRow.tsx";
import { FoundToggle } from "../ui/FoundToggle.tsx";
import { usePixelRatio } from "../ui/gameUi.tsx";
import { useMap } from "./MapContext.ts";
import { usePinArt } from "./pin-art.ts";

// docs/ui.md section 12.
export const CLUSTER_CARD_ROWS = 8;
// docs/ui.md section 12: beside the badge's 15 px radius.
const CARD_OFFSET = 20;

const ROW = [
  "w3-sel-map relative flex h-8.75 pointer-coarse:h-11 min-w-0 flex-1 items-center pr-2.5 pl-10 text-start",
  "text-w3-text w3-type-row hover:bg-w3-row-hover focus-visible:after:visible",
].join(" ");

interface Row {
  readonly id: FeatureId;
  readonly pinType: string;
  readonly floorId: FloorId | undefined;
  readonly label: string;
}

// Sorted by type, then name; a name that repeats is numbered, so each row has its own name.
function rowsOf(
  members: ReadonlyArray<Feature>,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
  numbered: (name: string, number: number) => string,
): ReadonlyArray<Row> {
  const sorted = members
    .map((member) => ({
      id: member.id,
      pinType: member.pinType,
      floorId: member.floorId,
      type: pinTypeLabel(member.pinType, strings, legend),
      name: featureLabel(member, strings, legend),
    }))
    .toSorted(
      (one, other) => one.type.localeCompare(other.type) || one.name.localeCompare(other.name),
    );
  const totals = new Map<string, number>();
  for (const { name } of sorted) totals.set(name, (totals.get(name) ?? 0) + 1);
  const seen = new Map<string, number>();
  return sorted.map(({ id, pinType, floorId, name }) => {
    const number = (seen.get(name) ?? 0) + 1;
    seen.set(name, number);
    const label = (totals.get(name) ?? 0) > 1 ? numbered(name, number) : name;
    return { id, pinType, floorId, label };
  });
}

// Beside the point, flipped to its left or shifted up and in to stay inside the area.
export function cardPosition(
  point: { readonly x: number; readonly y: number },
  card: { readonly width: number; readonly height: number },
  area: { readonly width: number; readonly height: number },
): { readonly left: number; readonly top: number } {
  const right = point.x + CARD_OFFSET;
  const left = right + card.width > area.width ? point.x - CARD_OFFSET - card.width : right;
  const top = Math.min(point.y - CARD_OFFSET, area.height - card.height);
  return { left: Math.round(Math.max(left, 0)), top: Math.round(Math.max(top, 0)) };
}

export function ClusterCard(props: {
  readonly members: ReadonlyArray<Feature>;
  readonly x: number;
  readonly y: number;
  readonly onChoose: (feature: FeatureId) => void;
  readonly onPointerEnter: () => void;
  readonly onPointerLeave: () => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const map = useMap();
  const box = useRef<HTMLElement>(null);
  const strings = successOf(useDataAtom(stringsAtom(useAtomValue(activeLocaleAtom))));
  const legend = successOf(useDataAtom(legendAtom));
  const region = useRegionParam();
  const index = successOf(useDataAtom(interiorsAtom(region)));
  const art = usePinArt(region, usePixelRatio());
  const aliases = use(FeatureProgressAliases);
  const progress = useAtomValue(progressAtom);
  const hideFound = useAtomValue(filtersAtom).hideFound === true;
  const members = hideFound
    ? props.members.filter(({ id }) => !found(progress, progressKeyOf(aliases, id)))
    : props.members;
  const rows = rowsOf(members, strings, legend, (name, number) =>
    t("map.cluster.numbered", { name, number: formatNumber(number, i18n.language) }),
  );
  const shown = rows.slice(0, CLUSTER_CARD_ROWS);
  const more = rows.length - shown.length;
  const { x, y } = props;
  // Placed again whenever the card's size changes, as when its names arrive or a long one widens it.
  useLayoutEffect(() => {
    const card = box.current;
    const area = card?.offsetParent;
    if (card === null || !(area instanceof HTMLElement)) return;
    const place = (): void => {
      const { left, top } = cardPosition(
        { x, y },
        { width: card.offsetWidth, height: card.offsetHeight },
        { width: area.clientWidth, height: area.clientHeight },
      );
      card.style.left = `${left}px`;
      card.style.top = `${top}px`;
    };
    place();
    const resized = new ResizeObserver(place);
    resized.observe(card);
    return () => resized.disconnect();
  }, [x, y]);
  const backToMap = (): void => {
    if (box.current?.contains(document.activeElement)) {
      map.getTargetElement()?.focus({ preventScroll: true });
    }
  };
  if (rows.length === 0) return null;
  return (
    <section
      ref={box}
      aria-label={t("map.cluster.label", {
        count: rows.length,
        formatted: formatNumber(rows.length, i18n.language),
      })}
      className={`${PANEL_GLASS} absolute z-20 flex w-max max-w-80 min-w-60 flex-col p-1.5`}
      data-cluster-card=""
      onPointerEnter={props.onPointerEnter}
      onPointerLeave={props.onPointerLeave}
    >
      <ul className="flex flex-col">
        {shown.map((row) => {
          const symbol = art?.symbols.get(row.pinType);
          const at = indoorAt(index, row.floorId);
          const name =
            at === undefined
              ? row.label
              : t("map.pinWithLevel", {
                  name: row.label,
                  level: levelWords(t, at, i18n.resolvedLanguage),
                });
          return (
            <li key={row.id} className="flex">
              <Button
                className={ROW}
                aria-label={t("map.cluster.row", { name })}
                onClick={() => {
                  backToMap();
                  props.onChoose(row.id);
                }}
              >
                {symbol === undefined ? null : <LegendIcon symbol={symbol} />}
                <CutLine text={row.label} />
              </Button>
              <FoundToggle
                compact
                progressKey={progressKeyOf(aliases, row.id)}
                label={t("progress.markCluster", { name: row.label })}
              />
            </li>
          );
        })}
      </ul>
      {more > 0 ? (
        <p className="px-2.5 pt-1 text-w3-sub w3-type-row">
          {t("map.cluster.more", { count: more, formatted: formatNumber(more, i18n.language) })}
        </p>
      ) : null}
    </section>
  );
}
