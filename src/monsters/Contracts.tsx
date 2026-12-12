import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { textOf } from "../data/names.ts";
import type { BestiaryEntry, StringsFile } from "../data/schema.ts";
import { QuestLink } from "../quests/QuestLink.tsx";
import type { BestiaryIndex } from "./model.ts";

export function Contracts(props: {
  readonly Heading: "h2" | "h3" | "h4" | "h5";
  readonly entry: BestiaryEntry;
  readonly index: BestiaryIndex;
  readonly strings: StringsFile | undefined;
  readonly name: string;
}): ReactNode {
  const { t } = useTranslation();
  const { entry, index, strings, name: controlName } = props;
  if (entry.quests.length === 0) return null;
  const titles = new Map(index.file.quests.map((quest) => [quest.id, quest.titleStringId]));
  return (
    <section
      aria-label={t("monster.contractsOf", { name: controlName })}
      className="grid gap-w3-heading"
    >
      <props.Heading className="text-w3-title w3-type-counter">
        {t("monster.contracts")}
      </props.Heading>
      {entry.quests.map((quest) => (
        <QuestLink
          key={quest}
          quest={quest}
          title={textOf(strings, titles.get(quest))}
          bare
          owner={controlName}
        />
      ))}
    </section>
  );
}
