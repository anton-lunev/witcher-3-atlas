import type { HotkeyChord } from "@tanstack/react-hotkeys";
import { Link } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { KeyHint } from "../shortcuts/ShortcutHelp.tsx";
import { cn } from "../lib/utils.ts";
import { HINT_LABEL, PANEL } from "./classes.ts";

// The map menu's World Map button (worldmap mcWorldMapButton, docs/ui.md section 6.16): the frame
// panel, 58 px tall, 20 px round the key hint. Show the key only where a shortcut is bound to it.
export function WorldViewLink(props: {
  readonly hotkey?: HotkeyChord;
  readonly className?: string;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <Button
      render={<Link to="/" />}
      className={cn(
        PANEL,
        "inline-flex h-14.5 items-center px-5 whitespace-nowrap hover:[&_span]:text-w3-bright",
        props.className,
      )}
    >
      {props.hotkey === undefined ? (
        <span className={HINT_LABEL}>{t("nav.worldMap")}</span>
      ) : (
        <KeyHint hotkey={props.hotkey} label={t("nav.worldMap")} />
      )}
    </Button>
  );
}
