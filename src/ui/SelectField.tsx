import {
  Select,
  SelectContent,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectTrigger,
} from "@ui-sdk/react/select";
import { cva } from "class-variance-authority";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";
import { CONTROL_SIZE, FIELD_FRAME } from "./classes.ts";
import { menuItem, popupSurface } from "./menu-classes.ts";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly note?: string | undefined;
  readonly disabled?: boolean;
}
export interface SelectOptionGroup {
  readonly key: string;
  readonly label: string;
  readonly options: ReadonlyArray<SelectOption>;
}

const trigger = cva("cursor-pointer justify-between gap-2 text-start data-open:after:visible", {
  variants: {
    size: {
      default: `${FIELD_FRAME} ${CONTROL_SIZE} w-full px-w3-inset py-1 w3-type-control`,
      // The status chip, beside the save status in the Filters tab (docs/ui.md 6.24): the chip's
      // own frame is the only one, so the select inside it has none.
      chip: "flex h-8.75 max-w-full min-w-0 items-center rounded-sm px-1.5 text-w3-control-text transition-colors ease-out w3-type-counter pointer-coarse:h-w3-control-coarse hover:bg-w3-row-hover hover:text-w3-bright",
    },
  },
});
const OPTION = menuItem({ kind: "option", size: "control" });

export function SelectField(props: {
  readonly label: string;
  readonly value: string;
  readonly options: ReadonlyArray<SelectOption>;
  readonly groups?: ReadonlyArray<SelectOptionGroup> | undefined;
  readonly onValueChange: (value: string) => void;
  readonly size?: "default" | "chip" | undefined;
  readonly className?: string | undefined;
  readonly popupClassName?: string | undefined;
  readonly children: ReactNode;
}): ReactNode {
  const groups = props.groups ?? [];
  const items = [
    ...props.options,
    ...groups.map((group) => ({
      type: "group" as const,
      label: group.label,
      items: [...group.options],
    })),
  ];
  const option = (each: SelectOption) => (
    <SelectItem
      key={each.value}
      value={each.value}
      disabled={each.disabled === true}
      aria-description={each.note}
      className={OPTION}
    >
      <span className="flex-1">
        {each.label}
        {each.note && (
          <span aria-hidden="true" className="block text-w3-quest">
            {each.note}
          </span>
        )}
      </span>
      <CheckIcon aria-hidden="true" className="size-4 shrink-0 not-data-selected:invisible" />
    </SelectItem>
  );
  return (
    <Select
      items={items}
      value={props.value}
      onValueChange={(value) => {
        if (typeof value === "string") props.onValueChange(value);
      }}
    >
      {/* Named on the trigger: a SelectLabel first mounted in a hidden <Activity> never links, as
          its effects wait for the tab (docs/ui.md 9.2). */}
      <SelectTrigger
        aria-label={props.label}
        className={trigger({ size: props.size ?? "default", className: props.className })}
      >
        {props.children}
        <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
      </SelectTrigger>
      <SelectContent
        align="start"
        sideOffset={4}
        className={popupSurface({ className: props.popupClassName })}
      >
        {props.options.map(option)}
        {groups.map((group) => (
          <SelectGroup key={group.key}>
            <SelectGroupLabel className="px-2.5 pt-2 pb-1 text-w3-title uppercase w3-type-counter">
              {group.label}
            </SelectGroupLabel>
            {group.options.map(option)}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
