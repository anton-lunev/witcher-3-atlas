import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../i18n/numbers.ts";
import { SUB_TEXT } from "../ui/classes.ts";
import type { AutoLevel } from "./auto-level.ts";

// An arrow rising off a base line: the level grows with the player's.
function ScaleIcon(): ReactNode {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 shrink-0" fill="none">
      <path d="M6 9V2.5M3 5.5l3-3 3 3M2 10.5h8" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

// Room for the framed icon beside a name that wraps: its margin and its narrowest frame.
export const MARKED_NAME = "max-w-[calc(100%-(--spacing(7.5)))]";

const CHIP =
  "inline-flex h-4.5 items-center gap-1 overflow-hidden border border-w3-accent bg-w3-row px-1 text-sm/none whitespace-nowrap text-w3-title";

// One word for both kinds: the row's level line already gives a range's numbers. With `squeeze`
// the chip takes only the room the name leaves, shortening its word rather than taking a line of
// its own (docs/ui.md 6.25.2).
export function AutoLevelMark(props: {
  readonly level: AutoLevel | undefined;
  readonly id?: string;
  readonly squeeze?: boolean;
}): ReactNode {
  const { t } = useTranslation();
  if (!props.level) return null;
  const chip = (
    <>
      <ScaleIcon />
      <span className="min-w-0 truncate">{t("items.autoLevel.word")}</span>
    </>
  );
  if (!props.squeeze)
    return (
      <span id={props.id} className={`${CHIP} shrink-0`}>
        {chip}
      </span>
    );
  return (
    <span id={props.id} className="flex min-w-0 grow basis-0">
      <span className={`${CHIP} ms-2 min-w-5.5`}>{chip}</span>
    </span>
  );
}

export function AutoLevelCard(props: { readonly level: AutoLevel | undefined }): ReactNode {
  const { t, i18n } = useTranslation();
  const { level } = props;
  if (!level) return null;
  const sentence =
    level._tag === "range"
      ? t("items.autoLevel.explainRange", {
          from: formatNumber(level.min, i18n.language),
          to: formatNumber(level.max, i18n.language),
        })
      : level._tag === "bought"
        ? t("items.autoLevel.explainBought")
        : t("items.autoLevel.explainEverywhere");
  return <p className={SUB_TEXT}>{sentence}</p>;
}
