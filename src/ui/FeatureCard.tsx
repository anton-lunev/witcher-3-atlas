import type { ReactNode, Ref } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { PANEL, TEXT_BUTTON } from "./classes.ts";
import { GameSymbol } from "./gameUi.tsx";

/**
 * The feature card of docs/ui.md section 6.8: the game's map tooltip (worldmap 656) with the
 * atlas's buttons under it. The panel is up to 618.28 px wide from 64 rem and the parent's width below.
 * `TooltipMap` sizes the panel from its texts: (title textHeight + 7) + (description textHeight
 * + 7) + 35, and the atlas adds 64 for the buttons. The card has no description yet, so it is the
 * title's lines (29.23 px each, the game face's line of 24.96 px plus the field's leading of 2,
 * less 2 once) + 111.
 */
export function FeatureCard({
  ref,
  ...props
}: {
  readonly title: string;
  /** `undefined`: the feature has no floor plan. */
  readonly onOpen: (() => void) | undefined;
  readonly onClose: () => void;
  readonly ref?: Ref<HTMLElement>;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <section
      ref={ref}
      aria-label={t("feature.card")}
      className={`${PANEL} w-full max-w-full lg:w-[618.28px]`}
    >
      <div className="relative">
        {/* The title band (`delimiterLine`, Task 8's tooltipDelimiter): 615.25 x 42.9 at (1.98,
            4.45) of the panel under a one-line title, and pushed down by each further line, so
            it keeps its place under the title's last line. It keeps the 1.98 and 1.05 px margins,
            so in a narrower panel it stretches along its length. Its image is 616 x 43, the band
            rounded up to whole pixels (`symbolImages`), so the box is 0.75 px wider and 0.1 px
            taller than the band. */}
        <GameSymbol
          name="tooltipDelimiter"
          className="pointer-events-none absolute -bottom-[9.22px] left-[1.98px] h-[43px] w-[calc(100%-2.28px)]"
        />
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
