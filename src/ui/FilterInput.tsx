import { isDismissKey } from "../shortcuts/escape.ts";
import { Input } from "@ui-sdk/react/input";
import type { ComponentProps, ReactNode } from "react";

export function FilterInput({
  onValueChange,
  ...props
}: Omit<ComponentProps<typeof Input>, "onValueChange" | "type" | "onKeyDown"> & {
  readonly onValueChange: (value: string) => void;
}): ReactNode {
  return (
    <Input
      {...props}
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
