import { Field, FieldLabel } from "@ui-sdk/react/field";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { isDismissKey } from "../shortcuts/escape.ts";
import { PANEL_GLASS } from "./classes.ts";
import { TextField } from "./FilterField.tsx";

// Off under reduced motion through the global rule in src/index.css; motion-reduce says so here too.
const FADE_IN =
  "transition-opacity duration-200 ease-out starting:opacity-0 motion-reduce:transition-none";

// The clipboard refused or is missing: the link waits, selected, for the player's own copy.
export function ManualLink(props: {
  readonly url: string;
  readonly onDismiss: () => void;
}): ReactNode {
  const { t } = useTranslation();
  const field = useRef<HTMLInputElement>(null);
  // Once, on arrival: a later render must not take the focus back from Hide link.
  useLayoutEffect(() => {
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
        <TextField
          ref={field}
          readOnly
          value={props.url}
          onFocus={(event) => event.currentTarget.select()}
          className="min-w-0 flex-1"
        />
        <Button onClick={props.onDismiss}>{t("share.hide")}</Button>
      </div>
    </Field>
  );
}
