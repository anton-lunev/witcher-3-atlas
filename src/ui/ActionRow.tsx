import type { ReactNode } from "react";
import { ActionDensityContext, type ActionDensity } from "./action-density.ts";

const PLACEMENT = {
  // A card's footer, 16 px above and below; below 64 rem its gap and inset are 4 px (docs/ui.md
  // §6.8, Actions). Margins keep the quest-start card's look: its bottom one collapses past the frame.
  card: "my-4 shrink-0 justify-center gap-1 px-1 lg:gap-2.5 lg:px-2.5",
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
