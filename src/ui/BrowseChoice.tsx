import {
  Select,
  SelectContent,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";
import { FIELD_FRAME, SELECT_OPTION, CONTROL_FRAME, CONTROL_SIZE } from "./classes.ts";

// A longer label wraps and the pair beside it grows with it, so no choice is cut off; 2 px more
// above than below puts the caps on the middle (docs/ui.md §9.6, Control labels).
const TRIGGER = `${FIELD_FRAME} ${CONTROL_SIZE} self-stretch w-full py-1 cursor-pointer justify-between gap-2 px-w3-inset text-start w3-type-control data-open:after:visible`;
const POPUP = `${CONTROL_FRAME} max-h-(--available-height) min-w-(--anchor-width) max-w-(--available-width) overflow-y-auto wrap-anywhere overscroll-y-contain p-1`;
interface Option {
  readonly value: string;
  readonly label: string;
}

export function BrowseChoice(props: {
  readonly label: string;
  readonly value: string;
  readonly options: ReadonlyArray<Option>;
  readonly group?: { readonly label: string; readonly options: ReadonlyArray<Option> } | undefined;
  readonly onChange: (value: string) => void;
}): ReactNode {
  const items = [
    ...props.options,
    ...(props.group === undefined
      ? []
      : [{ type: "group" as const, label: props.group.label, items: [...props.group.options] }]),
  ];
  const option = (each: Option) => (
    <SelectItem key={each.value} value={each.value} className={SELECT_OPTION}>
      <span className="flex-1">{each.label}</span>
      <CheckIcon aria-hidden="true" className="size-4 shrink-0 not-data-selected:invisible" />
    </SelectItem>
  );
  return (
    <Select
      items={items}
      value={props.value}
      onValueChange={(value) => {
        if (typeof value === "string") props.onChange(value);
      }}
    >
      {/* Named on the trigger: a hidden <Activity> stops a SelectLabel's link (docs/ui.md 9.2). */}
      <SelectTrigger aria-label={props.label} className={TRIGGER}>
        <span className="min-w-0 pt-0.5 text-pretty wrap-anywhere">
          <SelectValue />
        </span>
        <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
      </SelectTrigger>
      <SelectContent align="start" sideOffset={4} className={POPUP}>
        {props.options.map(option)}
        {props.group === undefined ? null : (
          <SelectGroup>
            <SelectGroupLabel className="px-2.5 pt-2 pb-1 text-w3-title uppercase w3-type-counter">
              {props.group.label}
            </SelectGroupLabel>
            {props.group.options.map(option)}
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  );
}
