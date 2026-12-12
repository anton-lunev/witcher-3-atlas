import { SelectValue } from "@ui-sdk/react/select";
import type { ReactNode } from "react";
import { SelectField, type SelectOption } from "./SelectField.tsx";

export function BrowseChoice(props: {
  readonly label: string;
  readonly value: string;
  readonly options: ReadonlyArray<SelectOption>;
  readonly group?:
    | { readonly label: string; readonly options: ReadonlyArray<SelectOption> }
    | undefined;
  readonly onChange: (value: string) => void;
}): ReactNode {
  return (
    <SelectField
      label={props.label}
      value={props.value}
      options={props.options}
      groups={
        props.group === undefined
          ? undefined
          : [{ key: "group", label: props.group.label, options: props.group.options }]
      }
      onValueChange={props.onChange}
      className="self-stretch"
      popupClassName="max-w-(--available-width) wrap-anywhere"
    >
      {/* A longer label wraps and the pair beside it grows with it, so no choice is cut off; 2 px
          more above than below puts the caps on the middle (docs/ui.md §9.6, Control labels). */}
      <span className="min-w-0 pt-0.5 text-pretty wrap-anywhere">
        <SelectValue />
      </span>
    </SelectField>
  );
}
