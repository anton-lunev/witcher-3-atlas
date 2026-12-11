import { useAtom } from "@effect/atom-react";
import { useFormatForDisplay, type HotkeyChord } from "@tanstack/react-hotkeys";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../components/ui/dialog.tsx";
import { singleKeyShortcutsAtom } from "../state/preferences.ts";
import {
  DIALOG_MESSAGE,
  DIALOG_TITLE,
  HINT_LABEL,
  KEY_CAP,
  KEY_CAP_TEXT,
  TEXT_BUTTON,
} from "../ui/classes.ts";
import { GameCheckbox } from "../ui/GameCheckbox.tsx";
import { DialogFooter, GameDialogPanel } from "../ui/GameDialog.tsx";
import { otherKeys, shortcuts } from "./registry.ts";

export function ShortcutKey(
  props: { readonly hotkey: HotkeyChord; readonly text?: undefined } | { readonly text: string },
): ReactNode {
  const { t } = useTranslation();
  const formatForDisplay = useFormatForDisplay();
  // The game's key caps name the space bar; the library's ␣ is not in the game's fonts.
  const keyLabels = { Space: t("shortcuts.keys.space") };
  return (
    <kbd className={KEY_CAP} dir="ltr">
      <span className={KEY_CAP_TEXT}>
        {props.text ?? formatForDisplay(props.hotkey, { keyLabels })}
      </span>
    </kbd>
  );
}

export function KeyHint(props: {
  readonly hotkey: HotkeyChord;
  readonly label: string;
}): ReactNode {
  return (
    <span className="flex items-start gap-1.75">
      <ShortcutKey hotkey={props.hotkey} />
      <span
        className={`${HINT_LABEL} mt-2 leading-4 [text-box:trim-start_cap_alphabetic] not-supports-[text-box:trim-start_cap_alphabetic]:mt-2.5`}
      >
        {props.label}
      </span>
    </span>
  );
}

export function ShortcutCheckRow(props: {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly label?: string;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <label className="group/shortcut-check w3-sel-check flex min-h-10.5 pointer-coarse:min-h-11 cursor-pointer items-center gap-2.75 px-2 text-w3-check-size [&>span:last-child]:pt-0.5 text-w3-check-text transition-colors ease-out hover:text-w3-bright has-focus-visible:after:visible has-[img]:has-focus-visible:after:border-w3-accent forced-colors:has-focus-visible:after:invisible">
      <GameCheckbox checked={props.checked} onChange={props.onChange} />
      <span>{props.label ?? t("shortcuts.singleKeys")}</span>
    </label>
  );
}

export function ShortcutHelpPanel(props: {
  readonly modal?: boolean;
  readonly singleKeys: boolean;
  readonly onSingleKeysChange: (checked: boolean) => void;
  readonly onClose: () => void;
}): ReactNode {
  const { t } = useTranslation();
  const Heading = props.modal ? DialogTitle : "h2";
  const Description = props.modal ? DialogDescription : "p";
  return (
    <GameDialogPanel
      className="max-h-w3-dialog-height w-w3-viewport-inner max-w-w3-dialog overflow-y-auto"
      title={<Heading className={DIALOG_TITLE}>{t("shortcuts.heading")}</Heading>}
    >
      <div className="grid gap-3 px-3 pb-3 sm:px-6 sm:pb-5">
        <Description className={DIALOG_MESSAGE}>{t("shortcuts.description")}</Description>
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 leading-tight">
          {shortcuts.map((shortcut) => (
            <div key={shortcut.id} className="contents">
              <dt className={HINT_LABEL}>{shortcut.label(t)}</dt>
              <dd className="justify-self-end">
                <ShortcutKey hotkey={shortcut.hotkey} />
              </dd>
            </div>
          ))}
          {otherKeys.map((entry) => (
            <div key={entry.id} className="contents">
              <dt className={HINT_LABEL}>{entry.label(t)}</dt>
              <dd className="flex justify-self-end gap-1">
                {entry.caps(t).map((cap) => (
                  <ShortcutKey key={cap} text={cap} />
                ))}
              </dd>
            </div>
          ))}
        </dl>
        <ShortcutCheckRow checked={props.singleKeys} onChange={props.onSingleKeysChange} />
        <DialogFooter
          close={
            props.modal ? (
              <DialogClose
                render={<Button className={TEXT_BUTTON} />}
                aria-label={t("shortcuts.closeLabel")}
              >
                {t("shortcuts.closeDialog")}
              </DialogClose>
            ) : (
              <Button
                className={TEXT_BUTTON}
                aria-label={t("shortcuts.closeLabel")}
                onClick={props.onClose}
              >
                {t("shortcuts.closeDialog")}
              </Button>
            )
          }
        />
      </div>
    </GameDialogPanel>
  );
}

export function ShortcutHelp(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onOpen?: () => void;
  readonly trigger?: ReactNode;
  readonly returnFocus?: HTMLElement | undefined;
}): ReactNode {
  const [singleKeys, setSingleKeys] = useAtom(singleKeyShortcutsAtom);
  return (
    <Dialog
      open={props.open}
      container={props.open && typeof document !== "undefined" ? document.body : null}
      onOpenChange={(next) => {
        if (next) props.onOpen?.();
        else props.onClose();
      }}
    >
      {props.trigger}
      {props.open ? (
        <DialogContent
          showCloseButton={false}
          initialFocus="content"
          {...(props.returnFocus === undefined ? {} : { finalFocus: props.returnFocus })}
          className="z-50 w-auto max-w-none gap-0 rounded-none bg-transparent p-0 ring-0 sm:max-w-none data-open:animate-none data-closed:animate-none"
        >
          <ShortcutHelpPanel
            modal
            singleKeys={singleKeys}
            onSingleKeysChange={setSingleKeys}
            onClose={props.onClose}
          />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
