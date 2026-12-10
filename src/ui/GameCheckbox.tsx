import { CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { use, type ReactNode } from "react";
import { Checkbox } from "../components/ui/checkbox.tsx";
import { cn } from "../lib/utils.ts";
import { GameSymbol, GameUiContext } from "./gameUi.tsx";

export function GameCheckbox(props: {
  readonly label?: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}): ReactNode {
  const symbols = use(GameUiContext)?.symbols;
  const hasArt = symbols?.has("checkOn") && symbols.has("checkOff");
  return (
    <span className="relative inline-grid size-7 shrink-0 place-items-center">
      <Checkbox
        aria-label={props.label}
        checked={props.checked}
        onCheckedChange={(checked) => props.onChange(checked === true)}
        className={cn(
          "cursor-pointer transition-[filter] ease-out group-hover/shortcut-check:brightness-125",
          hasArt &&
            "group/game-check border-transparent! bg-transparent! focus-visible:ring-0! focus-visible:outline-none! forced-colors:focus-visible:outline-solid!",
        )}
        render={(buttonProps) => (
          <button {...buttonProps}>
            {hasArt ? (
              <>
                <GameSymbol
                  name="checkOff"
                  className="pointer-events-none absolute top-1/2 left-1/2 -translate-1/2 group-data-checked/game-check:hidden"
                />
                <CheckboxIndicator className="pointer-events-none absolute top-1/2 left-1/2 -translate-1/2">
                  <GameSymbol name="checkOn" />
                </CheckboxIndicator>
              </>
            ) : (
              buttonProps.children
            )}
          </button>
        )}
      />
    </span>
  );
}
