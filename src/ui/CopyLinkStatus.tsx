import { isDismissKey } from "../shortcuts/escape.ts";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import type { CopyLinkState } from "../state/useCopyLink.ts";
import { FIELD_FRAME, FILTER_INPUT, PANEL_GLASS, TEXT_BUTTON } from "./classes.ts";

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
          <ManualLink url={state.url} onDismiss={props.onDismiss} />
        ) : null}
      </div>
    </>
  );
}

// The clipboard refused or is missing: the link waits, selected, for the player's own copy.
function ManualLink(props: { readonly url: string; readonly onDismiss: () => void }): ReactNode {
  const { t } = useTranslation();
  const field = useRef<HTMLInputElement>(null);
  // Once, on arrival: a later render must not take the focus back from Hide link.
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  return (
    <Field
      onKeyDown={(event) => {
        if (!isDismissKey(event.nativeEvent)) return;
        // The page's Escape would close the card the link names.
        event.stopPropagation();
        props.onDismiss();
      }}
      className={`${PANEL_GLASS} pointer-events-auto grid w-120 max-w-full gap-2 p-2.5 ${FADE_IN}`}
    >
      <FieldLabel className="text-w3-title w3-type-counter">{t("share.manual")}</FieldLabel>
      <div className="flex items-stretch gap-2.5">
        <div className={`${FIELD_FRAME} min-w-0 flex-1`}>
          <Input
            ref={field}
            readOnly
            value={props.url}
            onFocus={(event) => event.currentTarget.select()}
            className={FILTER_INPUT}
          />
        </div>
        <Button className={`${TEXT_BUTTON} shrink-0`} onClick={props.onDismiss}>
          {t("share.hide")}
        </Button>
      </div>
    </Field>
  );
}
