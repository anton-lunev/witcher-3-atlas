import type { ReactNode } from "react";
import { pinSymbolsAtom, successOf, useOptionalDataAtom } from "../data/atlas-data.ts";
import type { BestiaryArtFile } from "../data/schema.ts";
import { LegendIcon } from "../ui/FilterRow.tsx";
import { MONSTER_SYMBOL } from "./symbol.ts";

export function MonsterIcon(props: {
  readonly file: BestiaryArtFile | undefined;
  readonly size?: "size-8" | "size-10" | "size-12";
}): ReactNode {
  const symbol = successOf(
    useOptionalDataAtom(props.file === undefined, pinSymbolsAtom),
  )?.symbols.find(({ id }) => id === MONSTER_SYMBOL);
  const slot = `${props.size ?? "size-10"} shrink-0 rounded-full border border-w3-frame`;
  if (props.file !== undefined) {
    return (
      <img
        src={`${import.meta.env.BASE_URL}${props.file}`}
        alt=""
        width={64}
        height={64}
        decoding="async"
        loading="lazy"
        className={slot}
      />
    );
  }
  return (
    <span aria-hidden="true" className={`${slot} grid place-items-center overflow-hidden`}>
      {symbol === undefined ? null : <LegendIcon symbol={symbol} />}
    </span>
  );
}
