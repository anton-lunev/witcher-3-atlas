import { useAtom } from "@effect/atom-react";
import { useFormatForDisplay, type HotkeyChord } from "@tanstack/react-hotkeys";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { Checkbox } from "../components/ui/checkbox.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../components/ui/dialog.tsx";
import { singleKeyShortcutsAtom } from "../state/preferences.ts";
import { DIALOG_MESSAGE, DIALOG_TITLE, HINT_LABEL, TEXT_BUTTON } from "../ui/classes.ts";
import { GameDialogPanel } from "../ui/GameDialog.tsx";
import { GameSymbol } from "../ui/gameUi.tsx";
import { shortcuts, type ShortcutId } from "./registry.ts";

export function ShortcutKey(props: { readonly hotkey: HotkeyChord }): ReactNode {
  const formatForDisplay = useFormatForDisplay();
  return (
    <kbd
      className="w3-key relative inline-flex min-h-8 min-w-9.5 items-start justify-center rounded-w3-keycap bg-w3-keycap px-2 font-w3 text-w3-keycap-size whitespace-nowrap text-w3-key-letter"
      dir="ltr"
    >
      {/* The fallback aligns the cap in browsers without text-box-trim (docs/ui.md §13). */}
      <span className="relative mt-2 leading-3.75 [text-box:trim-both_cap_alphabetic] not-supports-[text-box:trim-both_cap_alphabetic]:mt-2.5">
        {formatForDisplay(props.hotkey)}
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
}): ReactNode {
  const { t } = useTranslation();
  return (
    <label className="w3-sel-check flex min-h-10.5 cursor-pointer items-center gap-2.75 px-2 text-w3-check-size text-w3-check-text has-focus-visible:after:visible">
      <span className="group/checkbox relative inline-grid size-7 shrink-0 place-items-center">
        <GameSymbol
          name="checkOff"
          className="pointer-events-none absolute group-has-data-checked/checkbox:hidden"
        />
        <Checkbox
          checked={props.checked}
          onCheckedChange={(checked) => props.onChange(checked === true)}
          className="has-[[data-slot=checkbox-indicator]_img]:border-transparent! has-[[data-slot=checkbox-indicator]_img]:bg-transparent! group-has-[>img]/checkbox:not-data-checked:border-transparent! group-has-[>img]/checkbox:not-data-checked:bg-transparent!"
          indicator={
            <GameSymbol
              name="checkOn"
              className="pointer-events-none absolute top-1/2 left-1/2 -translate-1/2"
            />
          }
        />
      </span>
      <span>{t("shortcuts.singleKeys")}</span>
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
  const labels: Readonly<Record<ShortcutId, string>> = {
    search: t("shortcuts.search"),
    searchPalette: t("shortcuts.searchPalette"),
    close: t("shortcuts.close"),
    layer: t("shortcuts.layer"),
    filters: t("shortcuts.filters"),
    floorDown: t("shortcuts.floorDown"),
    floorUp: t("shortcuts.floorUp"),
    help: t("shortcuts.help"),
    quests: t("shortcuts.quests"),
  };
  return (
    <GameDialogPanel
      className="max-h-[calc(100dvh-1.25rem)] w-[min(var(--container-w3-dialog),calc(100vw-1.25rem))] overflow-y-auto"
      title={<Heading className={DIALOG_TITLE}>{t("shortcuts.heading")}</Heading>}
    >
      <div className="grid gap-3 px-3 pb-3 sm:px-6 sm:pb-5">
        <Description className={DIALOG_MESSAGE}>{t("shortcuts.description")}</Description>
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 leading-tight">
          {shortcuts.map((shortcut) => (
            <div key={shortcut.id} className="contents">
              <dt className={HINT_LABEL}>{labels[shortcut.id]}</dt>
              <dd className="justify-self-end">
                <ShortcutKey hotkey={shortcut.hotkey} />
              </dd>
            </div>
          ))}
        </dl>
        <ShortcutCheckRow checked={props.singleKeys} onChange={props.onSingleKeysChange} />
        <div className="w3-frame-input-area flex justify-center p-1">
          {props.modal ? (
            <DialogClose render={<Button className={TEXT_BUTTON} />}>
              {t("shortcuts.closeDialog")}
            </DialogClose>
          ) : (
            <Button className={TEXT_BUTTON} onClick={props.onClose}>
              {t("shortcuts.closeDialog")}
            </Button>
          )}
        </div>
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
