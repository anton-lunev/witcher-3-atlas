import { useAtomValue } from "@effect/atom-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  activeLocaleAtom,
  interiorsAtom,
  legendAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { featureLabel } from "../data/names.ts";
import type { Feature } from "../data/schema.ts";
import { levelWords } from "../interiors/level-words.ts";
import { indoorAt } from "../interiors/plans.ts";
import { useRegionParam } from "../state/url.ts";
import { PANEL_GLASS } from "../ui/classes.ts";

// docs/ui.md section 12: beside the pin's symbol, as the cluster card sits beside its badge.
const TIP_OFFSET = 20;

// The name a hovered pin's card would show, and an indoor pin's floor, beside the pin and kept
// inside the map's box.
export function PinTooltip(props: {
  readonly feature: Feature;
  readonly x: number;
  readonly y: number;
}): ReactNode {
  const strings = successOf(useDataAtom(stringsAtom(useAtomValue(activeLocaleAtom))));
  const legend = successOf(useDataAtom(legendAtom));
  const index = successOf(useDataAtom(interiorsAtom(useRegionParam())));
  const { t, i18n } = useTranslation();
  const name = featureLabel(props.feature, strings, legend);
  const at = indoorAt(index, props.feature.floorId);
  const level = at === undefined ? undefined : levelWords(t, at, i18n.resolvedLanguage);
  const note = at?.unpictured === true ? t("interior.unpictured") : undefined;
  return <MapTip name={name} lines={[level, note]} x={props.x} y={props.y} />;
}

// A name and its lines beside a point on the map, kept inside the map's box.
export function MapTip(props: {
  readonly name: string;
  readonly lines: ReadonlyArray<string | undefined>;
  readonly x: number;
  readonly y: number;
}): ReactNode {
  const box = useRef<HTMLDivElement>(null);
  const { name, x, y } = props;
  const lines = props.lines.filter((line) => line !== undefined);
  const text = lines.join("\n");
  useLayoutEffect(() => {
    const tip = box.current;
    const area = tip?.offsetParent;
    if (tip === null || !(area instanceof HTMLElement)) return;
    const place = () => {
      const { width, height } = tip.getBoundingClientRect();
      const right = x + TIP_OFFSET;
      const left = right + width > area.clientWidth ? x - TIP_OFFSET - width : right;
      const top = Math.min(y - height / 2, area.clientHeight - height);
      tip.style.left = `${Math.round(Math.max(left, 0))}px`;
      tip.style.top = `${Math.round(Math.max(top, 0))}px`;
    };
    place();
    const resized = new ResizeObserver(place);
    resized.observe(tip);
    resized.observe(area);
    return () => resized.disconnect();
  }, [x, y, name, text]);
  return (
    <div
      ref={box}
      role="tooltip"
      className={`${PANEL_GLASS} pointer-events-none absolute z-20 w-max max-w-full px-2.5 py-1 wrap-anywhere w3-pin-label`}
    >
      {name}
      {lines.map((line) => (
        <span key={line} className="block text-w3-sub">
          {line}
        </span>
      ))}
    </div>
  );
}
