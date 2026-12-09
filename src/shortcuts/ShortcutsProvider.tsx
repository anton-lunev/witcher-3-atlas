import { useAtomValue } from "@effect/atom-react";
import { HotkeysProvider } from "@tanstack/react-hotkeys";
import type { ReactNode } from "react";
import { singleKeyShortcutsAtom } from "../state/preferences.ts";

export function ShortcutsProvider(props: { readonly children: ReactNode }): ReactNode {
  const singleKeys = useAtomValue(singleKeyShortcutsAtom);
  return <HotkeysProvider suspendCharacterKeys={!singleKeys}>{props.children}</HotkeysProvider>;
}
