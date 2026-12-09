import { Button } from "@ui-sdk/react/button";
import { CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { cn } from "cn";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { buttonVariants } from "../components/ui/button.tsx";
import { textOf } from "../data/names.ts";
import type { ObjectiveId, Quest, StringsFile } from "../data/schema.ts";
import { PANEL } from "../ui/classes.ts";
import { GameSymbol } from "../ui/gameUi.tsx";
import { focusOf, visibleObjectives, type FloorOwner, type Focus } from "./model.ts";

export function TrackerTitle(props: {
  readonly title: string;
  readonly toggle?: {
    readonly keys: string | undefined;
  };
}): ReactNode {
  const titleClass = `${PANEL} relative block h-w3-tracker-title w-max min-w-0 shrink-0 rounded-none pt-2.5 pr-13 pl-6 text-right text-2xl/[1.1] font-normal text-w3-title`;
  const content = (
    <>
      {props.title}
      <GameSymbol name="trackerPinQuest" className="absolute top-1.5 right-2.5" />
    </>
  );
  if (props.toggle === undefined) return <p className={titleClass}>{content}</p>;
  const className = `${titleClass} flex items-start justify-end border-0 bg-clip-border transition-none hover:bg-w3-panel hover:text-w3-title dark:hover:bg-w3-panel active:not-aria-[haspopup]:translate-y-0 max-lg:w-full`;
  // Composing two UI SDK parts would register the disclosure twice with the agent bridge.
  return (
    <CollapsibleTrigger
      render={<button className={cn(buttonVariants({ variant: "ghost", className }))} />}
      aria-keyshortcuts={props.toggle.keys}
    >
      {content}
    </CollapsibleTrigger>
  );
}

export function TrackerRow(props: {
  readonly text: string;
  readonly highlighted: boolean;
  readonly onFocusObjective?: (() => void) | undefined;
}): ReactNode {
  const row =
    "w3-sel-tracker block w-w3-tracker text-right text-w3-tracker-objective/[1.1] max-lg:max-w-full";
  const content = (
    <span
      className={`relative block min-h-8.5 bg-w3-row pt-1.25 pr-12.75 pb-0.75 pl-9 ${props.highlighted ? "text-w3-active" : "text-w3-text opacity-50"}`}
    >
      <span className="block break-words">{props.text}</span>
      {props.highlighted ? (
        <>
          <GameSymbol name="trackerPinGeneric" className="absolute top-0.75 right-1" />
          <GameSymbol name="trackIndicator" className="absolute top-1 left-1.5" />
        </>
      ) : (
        <GameSymbol name="trackerPinObjective" className="absolute top-0.5 right-1" />
      )}
    </span>
  );
  return (
    <li>
      {props.onFocusObjective === undefined ? (
        <p className={row}>{content}</p>
      ) : (
        <Button
          className={row}
          aria-current={props.highlighted ? "true" : undefined}
          onClick={props.onFocusObjective}
        >
          {content}
        </Button>
      )}
    </li>
  );
}

export function QuestTracker(props: {
  readonly quest: Quest;
  readonly strings: StringsFile | undefined;
  readonly interiors: ReadonlyArray<FloorOwner>;
  readonly revealed: boolean;
  readonly onFocus: (focus: Focus) => void;
  readonly className?: string;
}): ReactNode {
  const { t } = useTranslation();
  const [highlighted, setHighlighted] = useState<ObjectiveId>();
  const { quest, strings, interiors, revealed, onFocus } = props;
  return (
    <section
      aria-label={t("quests.tracker")}
      className={`min-h-0 w-full max-lg:overflow-auto [scrollbar-width:thin] ${props.className ?? ""}`}
    >
      <div
        data-part="tracker-body"
        className="flex w-w3-tracker flex-col items-end gap-2.5 max-lg:w-full"
      >
        <div
          data-part="tracker-title"
          className="pointer-events-auto max-w-full min-w-0 [&>p]:max-w-full [&>p]:truncate"
        >
          <TrackerTitle title={textOf(strings, quest.titleStringId) ?? quest.id} />
        </div>
        <ol
          data-part="tracker-objectives"
          className="pointer-events-auto space-y-0.5 [scrollbar-width:none] max-lg:w-full"
        >
          {visibleObjectives(quest, revealed).map((objective) => {
            const text = textOf(strings, objective.textStringId);
            if (text === undefined) return null;
            const focus = focusOf(objective, quest.id, interiors);
            return (
              <TrackerRow
                key={objective.id}
                text={text}
                highlighted={highlighted === objective.id}
                onFocusObjective={
                  focus === undefined
                    ? undefined
                    : () => {
                        onFocus(focus);
                        setHighlighted(objective.id);
                      }
                }
              />
            );
          })}
        </ol>
      </div>
    </section>
  );
}
