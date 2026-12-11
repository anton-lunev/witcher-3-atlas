import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import type { CopyLinkState } from "../state/useCopyLink.ts";
import { FIELD_FRAME, FILTER_INPUT, PANEL_GLASS, TEXT_BUTTON } from "./classes.ts";

// At the top, which the place card, the hint bar and the phone's sheet leave open (docs/ui.md 6.27).
const PLACE =
  "pointer-events-none fixed inset-x-0 top-2.5 z-40 flex flex-col items-center gap-2.5 px-2.5";

export function CopyLinkStatus(props: {
  readonly state: CopyLinkState;
  readonly onDismiss: () => void;
}): ReactNode {
  const { t } = useTranslation();
  const { state } = props;
  return (
    <div className={PLACE}>
      {/* Always in the page, so a screen reader hears the words it gains. */}
      <p role="status" className="empty:hidden">
        {state._tag === "copied" ? (
          <span
            key={state.count}
            className={`${PANEL_GLASS} block px-4 py-2 text-w3-bright w3-type-counter transition-opacity duration-200 ease-out starting:opacity-0`}
          >
            {t("share.copied")}
          </span>
        ) : null}
      </p>
      {state._tag === "manual" ? <ManualLink url={state.url} onDismiss={props.onDismiss} /> : null}
    </div>
  );
}

// The clipboard refused or is missing: the link waits, selected, for the player's own copy.
function ManualLink(props: { readonly url: string; readonly onDismiss: () => void }): ReactNode {
  const { t } = useTranslation();
  return (
    <Field
      className={`${PANEL_GLASS} pointer-events-auto grid w-120 max-w-full gap-2 p-2.5 transition-opacity duration-200 ease-out starting:opacity-0`}
    >
      <FieldLabel className="text-w3-title w3-type-counter">{t("share.manual")}</FieldLabel>
      <div className="flex items-stretch gap-2.5">
        <div className={`${FIELD_FRAME} min-w-0 flex-1`}>
          <Input
            ref={(field) => {
              field?.focus();
              field?.select();
            }}
            readOnly
            value={props.url}
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              // The page's Escape would close the card the link names.
              event.stopPropagation();
              props.onDismiss();
            }}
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
