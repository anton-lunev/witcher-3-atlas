import { useAtom, useAtomValue } from "@effect/atom-react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { Toggle } from "@ui-sdk/react/toggle";
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import { EyeIcon, EyeOffIcon, MinusIcon } from "lucide-react";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../i18n/numbers.ts";
import { collapsedFilterGroupsAtom, hideLegendCountsAtom } from "../state/preferences.ts";
import { DisclosureArrow } from "./Disclosure.tsx";
import { FILTER_CONTROL, FilterCount, STATE_COLUMN } from "./FilterRow.tsx";

export type GroupShown = boolean | "mixed";

export const groupShown = (states: ReadonlyArray<boolean>): GroupShown =>
  states.every(Boolean) ? true : states.some(Boolean) ? "mixed" : false;

const HEADER_BUTTON = `${FILTER_CONTROL} w3-sel-map relative bg-transparent`;

// One legend group (docs/ui.md section 6.5): a header that folds the group, with its found / total
// and an eye that shows or hides the whole group, over its rows. Header and rows are one UI SDK
// toolbar, so the group is one Tab stop.
export function FilterSection(props: {
  readonly id: string;
  readonly name: string;
  readonly count?:
    | { readonly found?: number | null | undefined; readonly total: number }
    | undefined;
  readonly shown: GroupShown;
  readonly onShownChange: (shown: boolean) => void;
  readonly disabled?: boolean;
  readonly children: ReactNode;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const [collapsed, setCollapsed] = useAtom(collapsedFilterGroupsAtom);
  const hideCounts = useAtomValue(hideLegendCountsAtom);
  const nameId = useId();
  const { id, name, count } = props;
  const open = !collapsed.includes(id);
  const total = count === undefined ? undefined : formatNumber(count.total, i18n.language);
  const found = count?.found == null ? undefined : formatNumber(count.found, i18n.language);
  const figure =
    hideCounts || total === undefined
      ? undefined
      : count?.found === null
        ? t("save.unknownProgress")
        : found === undefined
          ? total
          : t("progress.foundCount", { found, total });
  return (
    <Collapsible
      open={open}
      onOpenChange={(next) =>
        setCollapsed((current) =>
          next ? current.filter((other) => other !== id) : [...current, id],
        )
      }
    >
      <Toolbar orientation="vertical" aria-label={name} data-group={id}>
        <h3 aria-labelledby={nameId} className="flex border-b border-w3-frame">
          <ToolbarButton
            render={<CollapsibleTrigger />}
            aria-label={t("filters.groupRows", { name })}
            aria-description={
              figure === undefined || found === undefined || total === undefined
                ? count?.found === null
                  ? figure
                  : undefined
                : t("progress.foundDescription", { found, total })
            }
            className={`${HEADER_BUTTON} flex min-h-8.75 min-w-0 grow items-center gap-1 ps-2 pe-1 text-start text-w3-label lg:min-h-7.5 lg:gap-0.5 lg:pe-0.5`}
          >
            <DisclosureArrow className="h-8.75 w-7 lg:h-7.5" />
            <span
              id={nameId}
              className="min-w-0 grow pt-1.5 pb-1 text-base/4.5 tracking-wide wrap-break-word uppercase"
            >
              {name}
            </span>
            {figure === undefined ? null : <FilterCount text={figure} />}
          </ToolbarButton>
          <Toggle
            aria-label={t("filters.groupToggle", { name, id })}
            pressed={props.shown}
            disabled={props.disabled === true}
            className={`${HEADER_BUTTON} ${STATE_COLUMN} text-w3-label data-disabled:cursor-default data-disabled:text-w3-disabled data-disabled:*:text-inherit`}
            onPressedChange={props.onShownChange}
          >
            {props.shown === true ? (
              <EyeIcon aria-hidden="true" className="size-4.5 text-w3-hint" />
            ) : props.shown === "mixed" ? (
              <MinusIcon aria-hidden="true" className="size-4.5" />
            ) : (
              <EyeOffIcon aria-hidden="true" className="size-4.5" />
            )}
          </Toggle>
        </h3>
        <CollapsiblePanel className="pt-1">{props.children}</CollapsiblePanel>
      </Toolbar>
    </Collapsible>
  );
}
