import type { ReactNode } from "react";
import { pinSymbolsAtom, successOf, useOptionalDataAtom } from "../data/atlas-data.ts";
import type { BestiaryArtFile } from "../data/schema.ts";
import { artFile, usePixelRatio } from "../ui/gameUi.tsx";
import { MONSTER_SYMBOL } from "./model.ts";

export function MonsterIcon(props: {
  readonly file: BestiaryArtFile | undefined;
  readonly large?: boolean;
}): ReactNode {
  const ratio = usePixelRatio();
  const symbol = successOf(
    useOptionalDataAtom(props.file === undefined, pinSymbolsAtom),
  )?.symbols.find(({ id }) => id === MONSTER_SYMBOL)?.legend;
  const slot = `${props.large === true ? "size-12" : "size-10"} shrink-0 rounded-full border border-w3-frame`;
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
  // At the legend's size, as the legend draws it: the picture's padding is clipped by the circle.
  return (
    <span aria-hidden="true" className={`${slot} relative overflow-hidden`}>
      {symbol === undefined ? null : (
        <img
          src={`${import.meta.env.BASE_URL}${artFile(symbol.files, ratio)}`}
          alt=""
          width={symbol.width}
          height={symbol.height}
          decoding="async"
          className="absolute top-1/2 left-1/2 max-w-none -translate-1/2"
        />
      )}
    </span>
  );
}
