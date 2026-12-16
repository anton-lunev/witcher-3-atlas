import { useAtomValue } from "@effect/atom-react";
import type { ReactNode } from "react";
import type { InteriorId } from "../data/schema.ts";
import { shownLevelsAtom } from "./indoor-state.ts";

// A landing that changes the levels drawn re-renders only what reads them here, not the page.
export function WithShownLevels(props: {
  readonly children: (shown: ReadonlyMap<InteriorId, number>) => ReactNode;
}) {
  const shown = useAtomValue(shownLevelsAtom);
  return props.children(shown);
}
