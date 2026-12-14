import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { StatRange } from "../data/gear.ts";
import { rounded } from "../data/item-details.ts";
import { formatNumber } from "../i18n/numbers.ts";

export function StatDifference(props: {
  readonly value: StatRange;
  readonly beside?: boolean;
  readonly percent?: boolean | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const unit = (n: number) => (props.percent ? Math.round(n * 100) : rounded(n));
  const signed = (n: number) => {
    const number = formatNumber(Math.abs(n), i18n.language);
    return n > 0
      ? t("items.gear.gain", { number })
      : n < 0
        ? t("items.gear.loss", { number })
        : number;
  };
  const min = unit(props.value.min);
  const max = unit(props.value.max);
  const text =
    min === max ? signed(min) : t("items.gear.difference", { min: signed(min), max: signed(max) });
  const gap = props.beside ? " " : "";
  return (
    <>
      {gap}
      <span
        dir="ltr"
        className={
          min >= 0 && max > 0
            ? "text-w3-quality-set"
            : max <= 0 && min < 0
              ? "text-w3-loss"
              : "text-w3-body"
        }
      >
        {props.percent ? t("items.gear.percent", { value: text }) : text}
      </span>
    </>
  );
}
