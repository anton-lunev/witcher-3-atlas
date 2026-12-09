import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { PANEL, TEXT_BUTTON } from "./classes.ts";
import { GameSymbol } from "./gameUi.tsx";

/**
 * The feature card of docs/ui.md section 6.8: the game's map tooltip (worldmap 656) with the
 * atlas's buttons under it. The panel is 618.28 px wide from 64 rem and the parent's width below.
 * `TooltipMap` sizes the panel from its texts: (title textHeight + 7) + (description textHeight
 * + 7) + 35, and the atlas adds 64 for the buttons. The card has no description yet, so it is the
 * title's lines (29.23 px each, the game face's line of 24.96 px plus the field's leading of 2,
 * less 2 once) + 111.
 */
export function FeatureCard(props: {
  readonly title: string;
  /** `undefined`: the feature has no floor plan. */
  readonly onOpen: (() => void) | undefined;
  readonly onClose: () => void;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <section aria-label={t("feature.card")} className={`${PANEL} w-full lg:w-[618.28px]`}>
      <div className="relative">
        {/* The title band (`delimiterLine`, Task 8's tooltipDelimiter): 615.25 x 42.9 at (1.98,
            4.45) of the panel under a one-line title, and pushed down by each further line, so
            it keeps its place under the title's last line. Below 64 rem the panel is narrower and
            the band stretches along its length, keeping the 1.98 and 1.05 px margins. */}
        <div className="pointer-events-none absolute inset-x-0 -bottom-[9.22px] h-[42.9px]">
          <div className="ml-[1.98px] w-[615.25px] max-lg:w-[calc(100%-3.03px)]">
            <GameSymbol name="tooltipDelimiter" className="h-[42.9px] w-full" />
          </div>
        </div>
        {/* The title field: 592.99 px wide at x 11.46 of the panel with Flash's 2 px gutter, its
            first line 8.9 px down; 24.96 px #ffffff, centred, upper case, wrapping. */}
        <h3 className="relative px-[13.46px] pt-[8.9px] text-center text-[calc(24.96px*var(--w3-type-scale))] leading-[calc(29.23px*var(--w3-type-scale))] text-w3-title uppercase">
          {props.title}
        </h3>
      </div>
      {/* Section 6.8: the atlas's buttons, centred under the tooltip's texts. */}
      <div className="mt-[38.1px] mb-[16px] flex min-h-[48px] flex-wrap items-start justify-center gap-[12px] px-[10px]">
        {props.onOpen === undefined ? null : (
          <Button className={TEXT_BUTTON} onClick={props.onOpen}>
            {t("feature.open")}
          </Button>
        )}
        <Button className={TEXT_BUTTON} onClick={props.onClose}>
          {t("feature.close")}
        </Button>
      </div>
    </section>
  );
}
