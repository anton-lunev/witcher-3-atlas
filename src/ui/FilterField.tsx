import { Input } from "@ui-sdk/react/input";
import { NumberInput, NumberInputControl, NumberInputGroup } from "@ui-sdk/react/number-input";
import type { ComponentProps, ReactNode } from "react";
import { isDismissKey } from "../shortcuts/escape.ts";
import { FIELD_FRAME } from "./classes.ts";

const FIELD_INPUT =
  "h-w3-control pointer-coarse:h-w3-control-coarse min-w-0 flex-1 cursor-text px-w3-inset w3-type-control placeholder:text-w3-muted";

type InputProps = Omit<ComponentProps<typeof Input>, "className">;

// The game's text input frame (§6.4); `className` places the frame.
export function TextField({
  className,
  ...props
}: InputProps & { readonly className?: string | undefined }): ReactNode {
  return (
    <div className={className === undefined ? FIELD_FRAME : `${FIELD_FRAME} ${className}`}>
      <Input {...props} className={FIELD_INPUT} />
    </div>
  );
}

// A search field that Escape clears before the page's own Escape closes anything.
export function FilterField({
  label,
  onValueChange,
  ...props
}: Omit<InputProps, "onValueChange" | "type" | "onKeyDown" | "aria-label"> & {
  readonly label: string;
  readonly onValueChange: (value: string) => void;
  readonly className?: string | undefined;
}): ReactNode {
  return (
    <TextField
      {...props}
      aria-label={label}
      type="search"
      onValueChange={onValueChange}
      onKeyDown={(event) => {
        if (!isDismissKey(event.nativeEvent) || event.currentTarget.value === "") return;
        event.stopPropagation();
        event.preventDefault();
        onValueChange("");
      }}
    />
  );
}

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
