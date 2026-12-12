import type { ReactNode } from "react";
import { plainGameText, textOf } from "../data/names.ts";
import type { StringsFile } from "../data/schema.ts";
import { QuestLink } from "../quests/QuestLink.tsx";
import { SECTION_HEADING } from "../ui/classes.ts";
import type { QuestRef } from "./catalog-browse.ts";

export function QuestSources(props: {
  readonly heading: string;
  readonly quests: ReadonlyArray<QuestRef>;
  readonly strings: StringsFile | undefined;
  readonly reward?: boolean;
  readonly className?: string;
}): ReactNode {
  if (props.quests.length === 0) return null;
  // Reward links keep their own name. Other groups add the heading to distinguish the same quest.
  const owner = props.reward ? {} : { owner: props.heading };
  return (
    <div className={props.className ?? "grid gap-1"}>
      <h3 className={SECTION_HEADING}>{props.heading}</h3>
      <div className="grid gap-0.5 px-2 w3-type-row">
        {props.quests.map((quest) => {
          const title = textOf(props.strings, quest.titleStringId);
          return (
            <QuestLink
              key={quest.id}
              quest={quest.id}
              title={title === undefined ? undefined : plainGameText(title)}
              {...owner}
            />
          );
        })}
      </div>
    </div>
  );
}
