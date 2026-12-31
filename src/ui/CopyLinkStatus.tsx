import { lazy, Suspense, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CopyLinkState } from "../state/useCopyLink.ts";
import { PANEL_GLASS } from "./classes.ts";

const LazyManualLink = lazy(() =>
  import("./ManualLink.tsx").then((mod) => ({ default: mod.ManualLink })),
);

// At the top, which the place card, the hint bar and the phone's sheet leave open (docs/ui.md 6.27).
const PLACE =
  "pointer-events-none fixed inset-x-0 top-2.5 z-40 flex flex-col items-center gap-2.5 px-2.5";

// Off under reduced motion through the global rule in src/index.css; motion-reduce says so here too.
const FADE_IN =
  "transition-opacity duration-200 ease-out starting:opacity-0 motion-reduce:transition-none";

export function CopyLinkStatus(props: {
  readonly state: CopyLinkState;
  readonly onDismiss: () => void;
}): ReactNode {
  const { t } = useTranslation();
  const { state } = props;
  return (
    <>
      {/* Never hidden and never boxed: a live region that enters the tree with its words is
          often not read. A new node per copy, so a second copy is read again. */}
      <p role="status" className="sr-only">
        {state._tag === "copied" ? <span key={state.count}>{t("share.copied")}</span> : null}
      </p>
      <div className={PLACE}>
        {state._tag === "copied" ? (
          <p
            key={state.count}
            aria-hidden="true"
            className={`${PANEL_GLASS} px-4 py-2 text-w3-bright w3-type-counter ${FADE_IN}`}
          >
            {t("share.copied")}
          </p>
        ) : null}
        {state._tag === "manual" ? (
          <Suspense fallback={null}>
            <LazyManualLink url={state.url} onDismiss={props.onDismiss} />
          </Suspense>
        ) : null}
      </div>
    </>
  );
}
