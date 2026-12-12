import { Input } from "@ui-sdk/react/input";
import type { ComponentProps, ReactNode } from "react";
import { isDismissKey } from "../shortcuts/escape.ts";
import { FIELD_FRAME } from "./classes.ts";

export const FIELD_INPUT =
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
