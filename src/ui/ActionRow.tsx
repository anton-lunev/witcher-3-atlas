import type { ReactNode } from "react";
import { ActionDensityContext, type ActionDensity } from "./action-density.ts";

const PLACEMENT = {
  // A bottom margin would collapse past the quest-start card's frame (docs/ui.md §6.8, Actions).
  card: "shrink-0 justify-center gap-1 px-1 py-4 lg:gap-2.5 lg:px-2.5",
  view: "gap-w3-block",
  // Before the dialog's Close, which ends the footer (docs/ui.md §6.10).
  dialog: "me-auto gap-w3-block",
} as const;

// One wrapping row of actions; each control stretches to the tallest, so the row's edges line up.
export function ActionRow(props: {
  readonly placement: keyof typeof PLACEMENT;
  readonly density?: ActionDensity;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <ActionDensityContext value={props.density ?? "default"}>
      <div
        {...(props.placement === "card" ? { "data-card-actions": "" } : {})}
        className={`flex flex-wrap items-stretch ${PLACEMENT[props.placement]}`}
      >
        {props.children}
      </div>
    </ActionDensityContext>
  );
}
