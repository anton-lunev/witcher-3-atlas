import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CardPlace, PlaceKind } from "./checklist.ts";

// How the selected place gives the card chosen in the Gwent cards panel (docs/ui.md §6.21).
export function ChosenCardNote(props: {
  readonly place: CardPlace;
  readonly card: string;
}): ReactNode {
  const { t } = useTranslation();
  const line = (kind: PlaceKind): string => {
    switch (kind) {
      case "won":
        return t("gwent.checklist.note.won", { card: props.card });
      case "sold":
        return t("gwent.checklist.note.sold", { card: props.card });
      case "found":
        return t("gwent.checklist.note.found", { card: props.card });
      case "random":
        return t("gwent.checklist.note.random", { card: props.card });
    }
  };
  return (
    <div data-details className="mt-3.25 grid gap-1 px-3.5 text-w3-quest w3-type-counter">
      {props.place.kinds.map((kind) => (
        <p key={kind}>{line(kind)}</p>
      ))}
    </div>
  );
}
