import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../i18n/numbers.ts";
import { SUB_TEXT } from "../ui/classes.ts";
import type { AutoLevel } from "./auto-level.ts";

const GEAR = new Set(["steelsword", "silversword", "armor", "gloves", "pants", "boots"]);

// Only weapons and armour pieces carry `Autogen`, so other lines never ask for the search file.
export const mayAutoLevel = (category: string | undefined): boolean =>
  category !== undefined && GEAR.has(category);

// An arrow rising off a base line: the level grows with the player's.
function ScaleIcon(): ReactNode {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 shrink-0" fill="none">
      <path d="M6 9V2.5M3 5.5l3-3 3 3M2 10.5h8" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

// One word for both kinds: the row's level line already gives a range's numbers.
export function AutoLevelMark(props: {
  readonly level: AutoLevel | undefined;
  readonly id?: string;
}): ReactNode {
  const { t } = useTranslation();
  if (!props.level) return null;
  return (
    <span
      id={props.id}
      className="inline-flex h-4.5 shrink-0 items-center gap-1 border border-w3-accent bg-w3-row px-1 text-sm/none whitespace-nowrap text-w3-title"
    >
      <ScaleIcon />
      {t("items.autoLevel.word")}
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
