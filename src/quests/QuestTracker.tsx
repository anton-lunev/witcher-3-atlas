import { useAtomValue } from "@effect/atom-react";
import { Button } from "@ui-sdk/react/button";
import { CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { cn } from "cn";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button as TextButton, buttonVariants } from "../components/ui/button.tsx";
import { textOf } from "../data/names.ts";
import type { ObjectiveId, Quest, StringsFile } from "../data/schema.ts";
import { found, objectiveProgressKey } from "../state/progress-model.ts";
import { progressAtom } from "../state/progress-storage.ts";
import { PANEL_GLASS, TEXT_BUTTON } from "../ui/classes.ts";
import { GameSymbol } from "../ui/gameUi.tsx";
import { SHOWN_AHEAD, focusOf, objectiveRows, type FloorOwner, type Focus } from "./model.ts";

export function TrackerTitle(props: {
  readonly title: string;
  readonly toggle?: {
    readonly keys: string | undefined;
  };
}): ReactNode {
  const titleClass = `${PANEL_GLASS} relative block h-w3-tracker-title w-max min-w-0 shrink-0 rounded-none pt-2.5 pr-13 pl-6 text-right text-2xl/[1.1] font-normal text-w3-title`;
  const content = (
    <>
      {props.title}
      <GameSymbol name="trackerPinQuest" className="absolute top-1.5 right-2.5" />
    </>
  );
  if (props.toggle === undefined) return <p className={titleClass}>{content}</p>;
  const className = `${titleClass} flex cursor-pointer items-start justify-end border-0 bg-clip-border transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright aria-expanded:bg-w3-panel aria-expanded:text-w3-title aria-expanded:hover:bg-w3-row-hover aria-expanded:hover:text-w3-bright active:not-aria-[haspopup]:translate-y-0 dark:hover:bg-w3-row-hover max-lg:w-full`;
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
  const row = "w3-sel-tracker block w-full text-right text-w3-tracker-objective/[1.1]";
  const content = (
    <span
      className={`relative block min-h-8.5 pointer-coarse:min-h-11 bg-w3-list-band pt-1.25 pr-12.75 pb-0.75 pl-9 ${props.highlighted ? "text-w3-active" : "text-w3-text"}`}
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
          className={`${row} cursor-pointer transition-colors ease-out hover:bg-w3-row-hover`}
          aria-current={props.highlighted ? "true" : undefined}
          onClick={props.onFocusObjective}
        >
          {content}
        </Button>
      )}
    </li>
  );
}

// docs/ui.md §6.13, Tracker: a solid panel with the quest's next objectives not yet done, never
// text straight over the map; Show all opens the quest in the journal.
export function QuestTracker(props: {
  readonly quest: Quest;
  readonly strings: StringsFile | undefined;
  readonly interiors: ReadonlyArray<FloorOwner>;
  readonly revealed: boolean;
  readonly highlighted: ObjectiveId | undefined;
  readonly onFocus: (focus: Focus, objective: ObjectiveId) => void;
  readonly onShowAll: () => void;
  readonly className?: string;
}): ReactNode {
  const { t } = useTranslation();
  const progress = useAtomValue(progressAtom);
  const { quest, strings, interiors, revealed, highlighted, onFocus } = props;
  const title = textOf(strings, quest.titleStringId);
  if (title === undefined) return null;
  const done = (id: ObjectiveId) => found(progress, objectiveProgressKey(id));
  const next = objectiveRows(quest, revealed, strings, done)
    .filter((row) => !row.ids.every(done))
    .slice(0, SHOWN_AHEAD);
  return (
    <section
      aria-label={t("quests.tracker")}
      className={`${PANEL_GLASS} pointer-events-auto flex w-w3-tracker max-w-full min-h-0 min-w-0 flex-col ${props.className ?? ""}`}
    >
      <div className="flex flex-col gap-w3-tools overflow-y-auto overscroll-y-contain p-w3-block w3-scroll *:shrink-0">
        <p className="relative min-h-9 pt-1 pr-11 pl-2 text-right text-2xl/[1.1] break-words text-w3-title">
          {title}
          <GameSymbol name="trackerPinQuest" className="absolute top-0 right-1" />
        </p>
        {next.length === 0 ? (
          <p className="px-2 text-right text-w3-body w3-type-body">{t("quests.allDone")}</p>
        ) : (
          <ol className="space-y-0.5">
            {next.map((row) => {
              const focus = focusOf(row, quest.id, interiors);
              return (
                <TrackerRow
                  key={row.id}
                  text={row.text}
                  highlighted={highlighted !== undefined && row.ids.includes(highlighted)}
                  onFocusObjective={focus === undefined ? undefined : () => onFocus(focus, row.id)}
                />
              );
            })}
          </ol>
        )}
        <TextButton className={`${TEXT_BUTTON} self-end`} onClick={props.onShowAll}>
          {t("quests.showAll")}
        </TextButton>
      </div>
    </section>
  );
}
