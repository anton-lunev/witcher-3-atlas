import { Button } from "@ui-sdk/react/button";
import type { ComponentProps, ReactNode } from "react";

const action = (align: string) => `flex w-full ${align} gap-2 w3-list-inset py-1`;

const BROWSE =
  "flex min-h-11 w-full min-w-0 items-center gap-2 py-0.5 text-start [contain-intrinsic-size:auto_3rem] [content-visibility:auto]";
const RESULT = "bg-w3-list-band px-2.5 w3-type-row";

const LINE = {
  browse: `${BROWSE} w3-list-inset`,
  action: action("items-center"),
  item: "flex min-w-0 grow flex-wrap items-center gap-x-2 w3-list-inset py-1",
  disclosure: "flex min-h-10 w-full items-center gap-2 py-0.5 pe-1 text-start text-w3-text",
  cluster:
    "relative flex h-8.75 min-w-0 flex-1 items-center pr-2.5 pl-10 text-start text-w3-text w3-type-row pointer-coarse:h-11",
  result: `${RESULT} py-1 text-w3-text`,
} as const;

const CHOOSE = "cursor-pointer hover:bg-w3-row-hover";
const EASE = "transition-colors ease-out";

const CHOICE = {
  browse: `w3-sel-map ${CHOOSE} ${EASE} aria-[current=true]:bg-w3-row-hover`,
  action: `${CHOOSE} ${EASE} text-start hover:text-w3-bright pointer-coarse:min-h-11`,
  item: `${CHOOSE} ${EASE} text-start pointer-coarse:min-h-11`,
  disclosure: `w3-sel-map ${CHOOSE} ${EASE} pointer-coarse:min-h-11`,
  cluster: `w3-sel-map ${CHOOSE} focus-visible:after:visible`,
  result: `w3-sel-map ${CHOOSE} ${EASE} min-h-8.75 wrap-anywhere hover:text-w3-bright data-[highlighted]:after:visible pointer-coarse:min-h-11`,
} as const satisfies Record<keyof typeof LINE, string>;

export type ListRowKind = keyof typeof LINE;
type ListRowOptions =
  | { readonly kind: "browse"; readonly band?: "odd" | "none"; readonly trailing?: "action" }
  | { readonly kind: "result"; readonly variant?: "more" }
  | { readonly kind: Exclude<ListRowKind, "browse" | "result"> };

export function listRow(options: ListRowOptions): string {
  if (options.kind === "browse") {
    const line = options.trailing === "action" ? `${BROWSE} ps-2 pe-11` : LINE.browse;
    const band = options.band === "none" ? "" : " odd:bg-w3-list-band";
    return `${line} ${CHOICE.browse}${band}`;
  }
  if (options.kind === "result" && options.variant === "more")
    return `${RESULT} flex items-center pt-1.5 pb-1 text-w3-title ${CHOICE.result}`;
  return `${LINE[options.kind]} ${CHOICE[options.kind]}`;
}

export function listLine(options: { readonly kind: "action" | "item" | "result" }): string {
  return LINE[options.kind];
}

const ACTION = {
  line: listRow({ kind: "action" }),
  stacked: `${action("flex-col items-start")} ${CHOICE.action}`,
} as const;

export function ListAction({
  layout = "line",
  ...props
}: Omit<ComponentProps<typeof Button>, "className" | "style"> & {
  readonly layout?: keyof typeof ACTION;
}): ReactNode {
  return <Button {...props} className={ACTION[layout]} />;
}
