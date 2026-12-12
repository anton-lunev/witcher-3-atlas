import { NumberInput, NumberInputControl, NumberInputGroup } from "@ui-sdk/react/number-input";
import type { ReactNode } from "react";
import { FIELD_FRAME } from "./classes.ts";
import { FIELD_INPUT } from "./FilterField.tsx";

// Keeping NumberInput out of FilterField lets the map load it only with the item or bestiary tab.
export function NumberField(props: {
  readonly label: string;
  readonly placeholder: string;
  readonly value: number | null;
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  readonly className?: string | undefined;
  readonly onValueChange: (value: number | null) => void;
}): ReactNode {
  return (
    <NumberInput
      value={props.value}
      {...(props.min === undefined ? {} : { min: props.min })}
      {...(props.max === undefined ? {} : { max: props.max })}
      {...(props.className === undefined ? {} : { className: props.className })}
      onValueChange={(value) => props.onValueChange(value)}
    >
      <NumberInputGroup className={FIELD_FRAME}>
        <NumberInputControl
          aria-label={props.label}
          placeholder={props.placeholder}
          className={FIELD_INPUT}
        />
      </NumberInputGroup>
    </NumberInput>
  );
}
