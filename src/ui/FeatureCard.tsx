import { use, type MouseEventHandler, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { PANEL, TEXT_BUTTON } from "./classes.ts";
import { GameSymbol, GameUiContext } from "./gameUi.tsx";

export function FeatureCard({
  ref,
  ...props
}: {
  readonly title: string;
  readonly onOpen: MouseEventHandler<HTMLElement> | undefined;
  readonly onClose: () => void;
  readonly ref?: Ref<HTMLElement>;
}): ReactNode {
  const { t } = useTranslation();
  const band = use(GameUiContext)?.symbols.get("tooltipDelimiter");
  return (
    <section
      ref={ref}
      aria-label={t("feature.card")}
      className={`${PANEL} w-full max-w-full lg:w-155`}
    >
      <div className="relative">
        {/* The band follows the last line when the title wraps (docs/ui.md §6.8). */}
        {band === undefined ? null : (
          <div
            className="pointer-events-none absolute right-px -bottom-2.25 left-0.5"
            style={{ height: band.height }}
          >
            <GameSymbol name="tooltipDelimiter" className="h-full w-full" />
          </div>
        )}
        <h3 className="relative px-3.5 pt-2.25 text-center leading-w3-card! text-w3-title w3-type-title">
          {props.title}
        </h3>
      </div>
      <div className="mt-9.5 mb-4 flex min-h-12 flex-wrap items-start justify-center gap-3 px-2.5">
        {props.onOpen === undefined ? null : (
          <Button className={TEXT_BUTTON} aria-haspopup="dialog" onClick={props.onOpen}>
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
