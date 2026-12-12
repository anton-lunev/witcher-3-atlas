import { useAtomValue } from "@effect/atom-react";
import type { ReactNode, Ref } from "react";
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
import { ActionRow } from "../ui/ActionRow.tsx";
import { cardPanel } from "../ui/classes.ts";
import { CardHeader } from "../ui/CardHeader.tsx";
import { FoundHeaderCheck, FoundToggle, useFooterToggle } from "../ui/FoundToggle.tsx";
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
  readonly embedded?: boolean;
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
  const footerToggle = useFooterToggle(questProgressKey(props.quest.id));
  const title = titleOf(props.strings, props.quest);
  if (title === undefined) return null;
  const level = questLevelText(props.quest, props.index, props.strings, i18n.language);
  return (
    <section
      ref={props.ref}
      aria-label={t("quests.startCard")}
      className={cardPanel(props.embedded === true)}
    >
      <CardHeader
        title={title}
        {...(props.onCopyLink === undefined
          ? {}
          : { copy: { name: t("share.place"), onCopy: props.onCopyLink } })}
        close={{ label: t("feature.close"), onClose: props.onClose }}
        check={
          <FoundHeaderCheck
            progressKey={questProgressKey(props.quest.id)}
            label={t("progress.markStart", { name: title })}
            name={title}
            done
            keyShortcut={props.progressShortcut}
          />
        }
      />
      <div data-details className="mt-1 flex flex-col items-center px-3.5 text-center">
        <p className="text-w3-body w3-type-body">{t(TYPE_KEYS[props.quest.type])}</p>
        {level === undefined ? null : <p className="text-w3-title w3-type-counter">{level}</p>}
      </div>
      <ActionRow placement="card">
        <Button onClick={props.onOpen}>{t("quests.openInJournal")}</Button>
        {footerToggle ? (
          <FoundToggle
            progressKey={questProgressKey(props.quest.id)}
            label={t("progress.markStart", { name: title })}
            name={title}
            text={t("progress.markDone")}
            checkedText={t("progress.done")}
            keyShortcut={props.progressShortcut}
          />
        ) : null}
        <GuideLinks title={title} />
      </ActionRow>
    </section>
  );
}
