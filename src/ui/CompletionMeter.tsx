import { Meter, MeterIndicator, MeterTrack, MeterValue } from "@ui-sdk/react/meter";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { completionShare } from "../data/completion.ts";
import { formatNumber, formatPercent } from "../i18n/numbers.ts";

// "312 / 1,204 · 25 %" over a thin bar: the game's track-indicator orange on a row band
// (docs/ui.md section 6.21). The figure is the meter's value, so a screen reader hears it once.
export function CompletionMeter(props: {
  readonly label: string;
  readonly caption?: string;
  // Undefined when the marks could not be counted: the total alone, with no bar to fill.
  readonly found: number | undefined;
  readonly total: number;
  readonly className?: string;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const total = formatNumber(props.total, i18n.language);
  if (props.found === undefined) {
    return (
      <p className={`flex items-baseline gap-2 w3-type-counter ${props.className ?? ""}`}>
        <span className="sr-only">{props.label}</span>
        {props.caption === undefined ? null : (
          <span aria-hidden="true" className="text-w3-body">
            {props.caption}
          </span>
        )}
        <span className="ms-auto text-w3-title tabular-nums">
          {t("completion.totalOnly", { count: props.total, total })}
        </span>
      </p>
    );
  }
  const found = formatNumber(props.found, i18n.language);
  const percent = formatPercent(completionShare(props.found, props.total), i18n.language);
  return (
    <Meter
      aria-label={props.label}
      value={props.found}
      max={Math.max(props.total, 1)}
      getValueLabel={() => t("completion.value", { count: props.total, found, total, percent })}
      className={`grid gap-1 ${props.className ?? ""}`}
    >
      <span className="flex items-baseline gap-2 w3-type-counter">
        {props.caption === undefined ? null : (
          <span aria-hidden="true" className="text-w3-body">
            {props.caption}
          </span>
        )}
        <MeterValue className="ms-auto text-w3-title tabular-nums">
          {t("completion.figure", { found, total, percent })}
        </MeterValue>
      </span>
      <MeterTrack className="h-1.5 w-full overflow-hidden rounded-xs border border-w3-frame bg-w3-row">
        <MeterIndicator className="h-full bg-w3-accent" />
      </MeterTrack>
    </Meter>
  );
}
