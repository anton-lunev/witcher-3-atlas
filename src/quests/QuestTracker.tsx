import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { textOf } from "../data/names.ts";
import type { ObjectiveId, Quest, StringsFile } from "../data/schema.ts";
import { PANEL } from "../ui/classes.ts";
import { GameSymbol } from "../ui/gameUi.tsx";
import { focusOf, visibleObjectives, type FloorOwner, type Focus } from "./model.ts";

export function TrackerTitle(props: {
  readonly title: string;
  readonly toggle?: {
    readonly open: boolean;
    readonly keys: string | undefined;
    readonly onToggle: () => void;
  };
}): ReactNode {
  const titleClass = `${PANEL} relative block h-[46.01px] w-max min-w-0 shrink-0 rounded-none pt-[10.55px] pr-[51.2px] pl-[23.8px] text-right text-[24px]/[1.1] font-normal text-w3-title`;
  const content = (
    <>
      {props.title}
      <GameSymbol name="trackerPinQuest" className="absolute top-[5.75px] right-[10.2px]" />
    </>
  );
  if (props.toggle === undefined) return <p className={titleClass}>{content}</p>;
  return (
    <Button
      variant="ghost"
      className={`${titleClass} flex items-start justify-end border-0 bg-clip-border transition-none hover:bg-w3-panel hover:text-w3-title dark:hover:bg-w3-panel active:not-aria-[haspopup]:translate-y-0 max-lg:w-full`}
      aria-expanded={props.toggle.open}
      aria-keyshortcuts={props.toggle.keys}
      onClick={props.toggle.onToggle}
    >
      {content}
    </Button>
  );
}

export function TrackerRow(props: {
  readonly text: string;
  readonly highlighted: boolean;
  readonly onFocusObjective?: (() => void) | undefined;
}): ReactNode {
  const row = "w3-sel-tracker block w-[665.85px] text-right text-[23px]/[1.1] max-lg:max-w-full";
  const content = (
    <span
      className={`relative block min-h-[34px] bg-w3-row pt-[5.25px] pr-[50.9px] pb-[3.45px] pl-[35px] ${props.highlighted ? "text-w3-active" : "text-w3-text opacity-50"}`}
    >
      <span className="block break-words">{props.text}</span>
      {props.highlighted ? (
        <>
          {/* The drawing's right edge 5.05 px from the row's: its 27.4 px sit at the left of the
              28 px image (`symbolImages`), so the image stands 0.6 px further right. */}
          <GameSymbol name="trackerPinGeneric" className="absolute top-[3.15px] right-[4.45px]" />
          <GameSymbol name="trackIndicator" className="absolute top-[3.8px] left-[6.45px]" />
        </>
      ) : (
        <GameSymbol name="trackerPinObjective" className="absolute top-[1.95px] right-[3.65px]" />
      )}
    </span>
  );
  return (
    <li>
      {props.onFocusObjective === undefined ? (
        <p className={row}>{content}</p>
      ) : (
        <button
          type="button"
          className={row}
          aria-current={props.highlighted ? "true" : undefined}
          onClick={props.onFocusObjective}
        >
          {content}
        </button>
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
        className="flex w-[665.85px] flex-col items-end gap-[9.74px] max-lg:w-full"
      >
        <div
          data-part="tracker-title"
          className="pointer-events-auto max-w-full min-w-0 [&>p]:max-w-full [&>p]:truncate"
        >
          <TrackerTitle title={textOf(strings, quest.titleStringId) ?? quest.id} />
        </div>
        <ol
          data-part="tracker-objectives"
          className="pointer-events-auto space-y-[2px] [scrollbar-width:none] max-lg:w-full"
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
