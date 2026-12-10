import type { HotkeyChord } from "@tanstack/react-hotkeys";
import { Link } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ShortcutKey } from "../shortcuts/ShortcutHelp.tsx";
import { cn } from "../lib/utils.ts";
import { PANEL } from "./classes.ts";

// The map menu's World Map button (worldmap mcWorldMapButton, docs/ui.md section 6.16): the frame
// panel, 58 px tall, 20 px round the label. The key cap shows only where a shortcut is bound to it,
// hidden from the name, which `keyShortcuts` carries instead.
export function WorldViewLink(props: {
  readonly hotkey?: HotkeyChord | undefined;
  readonly keyShortcuts?: string | undefined;
  readonly className?: string;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <Button
      render={<Link to="/" />}
      aria-keyshortcuts={props.keyShortcuts}
      className={cn(
        PANEL,
        "inline-flex h-14.5 cursor-pointer items-center gap-1.75 px-5 whitespace-nowrap text-w3-hint transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright",
        props.className,
      )}
    >
      {props.hotkey === undefined ? null : (
        // Like the hint bar, only where a keyboard is likely.
        <span aria-hidden="true" className="hidden lg:flex">
          <ShortcutKey hotkey={props.hotkey} />
        </span>
      )}
      <span className="text-w3-hint-size w3-glow">{t("nav.worldMap")}</span>
    </Button>
  );
}
