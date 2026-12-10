import { useAtom } from "@effect/atom-react";
import { Toggle } from "@ui-sdk/react/toggle";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { progressAtom } from "../state/preferences.ts";
import { found, toggleFound } from "../state/progress-model.ts";
import { FILTER_CONTROL } from "./FilterRow.tsx";

export function FoundToggle(props: {
  readonly progressKey: string;
  readonly label: string;
  readonly compact?: boolean;
  readonly className?: string;
  readonly keyShortcut?: string | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const [progress, setProgress] = useAtom(progressAtom);
  const pressed = found(progress, props.progressKey);
  return (
    <Toggle
      aria-label={props.label}
      aria-keyshortcuts={props.keyShortcut}
      title={props.compact ? props.label : undefined}
      pressed={pressed}
      onPressedChange={(next) =>
        setProgress((current) =>
          found(current, props.progressKey) === next
            ? current
            : toggleFound(current, props.progressKey),
        )
      }
      className={`${FILTER_CONTROL} w3-sel-map relative inline-flex min-h-8.75 shrink-0 items-center gap-1.5 border border-w3-frame px-2 text-w3-muted w3-type-counter aria-pressed:text-w3-bright ${props.className ?? ""}`}
    >
      <span
        aria-hidden="true"
        className="grid size-4 shrink-0 place-items-center border border-w3-frame"
      >
        {pressed ? <Check className="size-4 text-w3-accent" /> : null}
      </span>
      {props.compact ? null : t("progress.mark")}
    </Toggle>
  );
}
