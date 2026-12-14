import { NumberInput, NumberInputControl, NumberInputGroup } from "@ui-sdk/react/number-input";
import type { ReactNode } from "react";
import { FIELD_FRAME, SUB_COUNTER } from "./classes.ts";
import { FIELD_INPUT } from "./FilterField.tsx";

// Keeping NumberInput out of FilterField lets the map load it only with the item or bestiary tab.
// A caption stays above the field, so a filled pair still says which end is which; the
// `aria-label` names the field, so the caption is hidden from the accessibility tree.
export function NumberField(props: {
  readonly label: string;
  readonly placeholder?: string | undefined;
  readonly caption?: string | undefined;
  readonly value: number | null;
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  readonly className?: string | undefined;
  readonly onValueChange: (value: number | null) => void;
}): ReactNode {
  const field = (
    <NumberInput
      value={props.value}
      {...(props.min === undefined ? {} : { min: props.min })}
      {...(props.max === undefined ? {} : { max: props.max })}
      {...(props.caption !== undefined
        ? { className: "min-w-0" }
        : props.className === undefined
          ? {}
          : { className: props.className })}
      onValueChange={(value) => props.onValueChange(value)}
    >
      <NumberInputGroup className={FIELD_FRAME}>
        <NumberInputControl
          aria-label={props.label}
          {...(props.placeholder === undefined ? {} : { placeholder: props.placeholder })}
          className={FIELD_INPUT}
        />
      </NumberInputGroup>
    </NumberInput>
  );
  if (props.caption === undefined) return field;
  return (
    <div className={`grid min-w-0 gap-w3-heading ${props.className ?? ""}`}>
      <span aria-hidden="true" className={SUB_COUNTER}>
        {props.caption}
      </span>
      {field}
    </div>
  );
}
