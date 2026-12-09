import { useLayoutEffect, useRef, type ReactNode } from "react";
import {
  DEFAULT_LOCALE,
  legendAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { featureLabel } from "../data/names.ts";
import type { Feature } from "../data/schema.ts";
import { PANEL } from "../ui/classes.ts";

// docs/ui.md section 12: beside the pin's symbol, as the cluster card sits beside its badge.
const TIP_OFFSET = 20;

// The name a hovered pin's card would show, beside the pin and kept inside the map's box.
export function PinTooltip(props: {
  readonly feature: Feature;
  readonly x: number;
  readonly y: number;
}): ReactNode {
  const box = useRef<HTMLDivElement>(null);
  const strings = successOf(useDataAtom(stringsAtom(DEFAULT_LOCALE)));
  const legend = successOf(useDataAtom(legendAtom));
  const name = featureLabel(props.feature, strings, legend);
  const { x, y } = props;
  useLayoutEffect(() => {
    const tip = box.current;
    const area = tip?.offsetParent;
    if (tip === null || !(area instanceof HTMLElement)) return;
    const { offsetWidth: width, offsetHeight: height } = tip;
    const right = x + TIP_OFFSET;
    const left = right + width > area.clientWidth ? x - TIP_OFFSET - width : right;
    const top = Math.min(y - height / 2, area.clientHeight - height);
    tip.style.left = `${Math.round(Math.max(left, 0))}px`;
    tip.style.top = `${Math.round(Math.max(top, 0))}px`;
  }, [x, y, name]);
  return (
    <div
      ref={box}
      role="tooltip"
      className={`${PANEL} pointer-events-none absolute z-20 px-2.5 py-1 whitespace-nowrap w3-pin-label`}
    >
      {name}
    </div>
  );
}
