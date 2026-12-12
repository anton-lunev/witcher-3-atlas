import { CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { CheckIcon } from "lucide-react";
import { use, type ReactNode } from "react";
import { Checkbox } from "../components/ui/checkbox.tsx";
import { cn } from "../lib/utils.ts";
import { GameSymbol, GameUiContext } from "./gameUi.tsx";

export function GameCheckbox(props: {
  readonly label?: string | undefined;
  readonly checked: boolean;
  readonly disabled?: boolean | undefined;
  readonly readOnly?: boolean | undefined;
  readonly toggleOnEnter?: boolean;
  readonly keyShortcut?: string | undefined;
  readonly description?: string | undefined;
  readonly describedBy?: string | undefined;
  readonly onChange: (checked: boolean) => void;
}): ReactNode {
  const symbols = use(GameUiContext)?.symbols;
  const hasArt = symbols?.has("checkOn") && symbols.has("checkOff");
  return (
    // The box's art draws 1 px above its file's middle at both ratios, so it is set 1 px lower.
    <span className="relative inline-grid size-7 shrink-0 place-items-center">
      <Checkbox
        aria-label={props.label}
        aria-keyshortcuts={props.keyShortcut}
        aria-description={props.description}
        aria-describedby={props.describedBy}
        checked={props.checked}
        disabled={props.disabled === true}
        readOnly={props.readOnly === true}
        onKeyDown={(event) => {
          if (props.toggleOnEnter && event.key === "Enter" && !event.repeat) {
            event.preventDefault();
            event.currentTarget.click();
          }
        }}
        onCheckedChange={(checked) => props.onChange(checked === true)}
        className={cn(
          "cursor-pointer transition-[filter] ease-out group-hover/shortcut-check:brightness-125 disabled:cursor-default aria-readonly:cursor-default",
          hasArt &&
            "group/game-check border-transparent! bg-transparent! focus-visible:ring-0! focus-visible:outline-none! forced-colors:focus-visible:outline-solid!",
        )}
        render={(buttonProps) => (
          <button {...buttonProps}>
            {hasArt ? (
              <>
                <GameSymbol
                  name="checkOff"
                  className="pointer-events-none absolute top-1/2 left-1/2 mt-px -translate-1/2 group-data-checked/game-check:hidden"
                />
                <CheckboxIndicator className="pointer-events-none absolute top-1/2 left-1/2 mt-px -translate-1/2">
                  <GameSymbol name="checkOn" />
                  {/* The game's checked box is a light square, which reads as an empty box on the web;
                  an atlas tick on the square says checked (docs/ui.md, 5.1). */}
                  <CheckIcon
                    aria-hidden="true"
                    strokeWidth={4}
                    className="absolute top-1/2 left-1/2 -mt-0.5 size-2.5 -translate-1/2 text-w3-screen"
                  />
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
