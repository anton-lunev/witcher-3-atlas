import { useAtomValue } from "@effect/atom-react";
import { use, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import {
  activeLocaleAtom,
  questsAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { plainGameText, questLevelText, textOf } from "../data/names.ts";
import type { Quest, QuestId, QuestIndex, QuestType, StringsFile } from "../data/schema.ts";
import { MapTip } from "../map/PinTooltip.tsx";
import { questProgressKey } from "../state/progress-model.ts";
import { useRegionParam } from "../state/url.ts";
import { CARD_ACTIONS, CARD_PANEL, TEXT_BUTTON } from "../ui/classes.ts";
import { CloseButton } from "../ui/CloseButton.tsx";
import { CopyLinkButton } from "../ui/CopyLinkButton.tsx";
import { FoundToggle } from "../ui/FoundToggle.tsx";
import { GameSymbol, GameUiContext } from "../ui/gameUi.tsx";
import { GuideLinks } from "../ui/GuideLinks.tsx";

const TYPE_KEYS = {
  main: "quests.type.main",
  secondary: "quests.type.secondary",
  contract: "quests.type.contract",
  "treasure-hunt": "quests.type.treasureHunt",
} as const satisfies Record<QuestType, string>;

const titleOf = (strings: StringsFile | undefined, quest: Quest): string | undefined => {
  const raw = textOf(strings, quest.titleStringId);
  return raw === undefined ? undefined : plainGameText(raw);
};

// A hovered start pin's quest and type, as a hovered pin shows its name.
export function QuestStartTip(props: {
  readonly quest: QuestId;
  readonly x: number;
  readonly y: number;
}): ReactNode {
  const { t } = useTranslation();
  const quests = successOf(useDataAtom(questsAtom(useRegionParam())));
  const strings = successOf(useDataAtom(stringsAtom(useAtomValue(activeLocaleAtom))));
  const quest = quests?.quests.find(({ id }) => id === props.quest);
  const title = quest === undefined ? undefined : titleOf(strings, quest);
  if (quest === undefined || title === undefined) return null;
  return <MapTip name={title} lines={[t(TYPE_KEYS[quest.type])]} x={props.x} y={props.y} />;
}

// The card of a quest-start pin, in the place card's look and slot (docs/ui.md §6.8).
export function QuestStartCard(props: {
  readonly quest: Quest;
  readonly index: QuestIndex;
  readonly strings: StringsFile | undefined;
  readonly progressShortcut?: string | undefined;
  readonly onOpen: () => void;
  readonly onClose: () => void;
  readonly onCopyLink?: ((opener: HTMLElement) => void) | undefined;
  readonly ref?: Ref<HTMLElement>;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const band = use(GameUiContext)?.symbols.get("tooltipDelimiter");
  const title = titleOf(props.strings, props.quest);
  if (title === undefined) return null;
  const level = questLevelText(props.quest, props.index, props.strings, i18n.language);
  return (
    <section ref={props.ref} aria-label={t("quests.startCard")} className={CARD_PANEL}>
      <div className="relative">
        {band === undefined ? null : (
          <div
            className="pointer-events-none absolute right-px -bottom-2.25 left-0.5"
            style={{ height: band.height }}
          >
            <GameSymbol name="tooltipDelimiter" className="h-full w-full" />
          </div>
        )}
        <h3 className="relative px-11 pt-2.25 text-center leading-w3-card! text-w3-title w3-type-title">
          {title}
        </h3>
        {/* The place card's ×, on the band's right end (docs/ui.md §6.8). */}
        <CloseButton
          label={t("feature.close")}
          onClick={props.onClose}
          className="absolute right-1 -bottom-2.25 h-10.75 pointer-coarse:h-11"
        />
      </div>
      <div data-details className="mt-3.25 flex flex-col items-center px-3.5 text-center">
        <p className="text-w3-body w3-type-body">{t(TYPE_KEYS[props.quest.type])}</p>
        {level === undefined ? null : <p className="text-w3-title w3-type-counter">{level}</p>}
      </div>
      <div className={CARD_ACTIONS}>
        <Button className={TEXT_BUTTON} onClick={props.onOpen}>
          {t("quests.openInJournal")}
        </Button>
        <FoundToggle
          progressKey={questProgressKey(props.quest.id)}
          label={t("progress.markStart", { name: title })}
          name={title}
          text={t("progress.markDone")}
          checkedText={t("progress.done")}
          keyShortcut={props.progressShortcut}
        />
        <GuideLinks title={title} />
        {props.onCopyLink === undefined ? null : (
          <CopyLinkButton name={t("share.place")} onCopy={props.onCopyLink} />
        )}
      </div>
    </section>
  );
}
