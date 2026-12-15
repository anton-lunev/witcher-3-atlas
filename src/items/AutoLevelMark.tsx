import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../i18n/numbers.ts";
import { SUB_TEXT } from "../ui/classes.ts";
import type { ItemFacts } from "../data/schema.ts";

function ScaleIcon(): ReactNode {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 shrink-0" fill="none">
      <path d="M6 9V2.5M3 5.5l3-3 3 3M2 10.5h8" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

// docs/ui.md 6.25.2, Measured.
export const MARKED_NAME = "max-w-[calc(100%-(--spacing(7.5)))]";

const CHIP =
  "inline-flex h-4.5 items-center gap-1 overflow-hidden border border-w3-accent bg-w3-row px-1 text-sm/none whitespace-nowrap text-w3-title";

export function AutoLevelMark(props: {
  readonly id?: string;
  readonly squeeze?: boolean;
}): ReactNode {
  const { t } = useTranslation();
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

export function AutoLevelCard(props: {
  readonly detail: ItemFacts;
  readonly stock: boolean;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { scaling, level, levelMax } = props.detail;
  const number = (value: number) => formatNumber(value, i18n.language);
  if (!scaling) return null;
  let sentence: string;
  if (!props.stock && scaling.where === "everywhere")
    sentence = t("items.autoLevel.explainEverywhere");
  else if (props.stock || level === undefined) sentence = t("items.autoLevel.explainBought");
  else if (levelMax === undefined || levelMax === level)
    sentence = t("items.autoLevel.explainSingle", { level: number(level) });
  else sentence = t("items.autoLevel.explainRange", { from: number(level), to: number(levelMax) });
  return <p className={SUB_TEXT}>{sentence}</p>;
}
