import { Button } from "@ui-sdk/react/button";
import { type ReactNode, use } from "react";
import { useTranslation } from "react-i18next";
import { plainGameText } from "../data/names.ts";
import type { QuestId } from "../data/schema.ts";
import { OpenQuest } from "./open-quest.ts";

// A quest a card names: a button that opens it in the journal, or its title as text when this
// region's journal does not list it.
export function QuestLink(props: {
  readonly quest: QuestId;
  readonly title: string | undefined;
  // Under a "Quest" label the title stands alone.
  readonly bare?: boolean;
  // What names the quest here, so its name differs from the journal's row and from other links.
  readonly owner?: string;
}): ReactNode {
  const { t } = useTranslation();
  const open = use(OpenQuest)(props.quest);
  const name = props.title === undefined ? t("gwent.unnamedQuest") : plainGameText(props.title);
  const label = props.bare === true ? name : t("catalog.questLink", { name });
  if (open === undefined) return <span className="text-w3-quest">{label}</span>;
  return (
    <Button
      onClick={open}
      aria-label={
        props.owner === undefined
          ? undefined
          : t("catalog.questLinkOf", { label, owner: props.owner })
      }
      className="justify-self-start text-start text-w3-quest underline underline-offset-2 hover:text-w3-bright pointer-coarse:min-h-11"
    >
      {label}
    </Button>
  );
}
