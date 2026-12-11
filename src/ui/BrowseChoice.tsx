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

export const BROWSE_FIELD =
  "flex min-w-0 w3-frame-input items-center w3-sel-map bg-w3-input-fill transition-colors ease-out hover:bg-w3-row-hover";
// A longer label wraps and the pair beside it grows with it, so no choice is cut off.
const TRIGGER = `${BROWSE_FIELD} min-h-10 self-stretch w-full py-1 cursor-pointer justify-between gap-2 px-2.25 text-start text-xl text-w3-input hover:text-w3-bright data-open:after:visible`;
const POPUP =
  "z-40 max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto overscroll-y-contain w3-frame bg-w3-panel p-1";
const OPTION =
  "w3-sel-map flex min-h-10 cursor-pointer items-center gap-2 px-2.5 py-1 text-w3-text w3-type-row transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright data-highlighted:bg-w3-row-hover data-highlighted:text-w3-bright data-selected:text-w3-bright pointer-coarse:min-h-11";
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
    <SelectItem key={each.value} value={each.value} className={OPTION}>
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
        <span className="min-w-0 text-pretty">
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
