import { useAtom } from "@effect/atom-react";
import { useFormatForDisplay, type HotkeyChord } from "@tanstack/react-hotkeys";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { Checkbox } from "../components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../components/ui/dialog.tsx";
import { singleKeyShortcutsAtom } from "../state/preferences.ts";
import { DIALOG_MESSAGE, DIALOG_TITLE, HINT_LABEL, TEXT_BUTTON } from "../ui/classes.ts";
import { GameDialogPanel } from "../ui/GameDialog.tsx";
import { GameSymbol } from "../ui/gameUi.tsx";
import { shortcuts, type ShortcutId } from "./registry.ts";

/**
 * The key cap of docs/ui.md section 4.4, with the platform's key label. The letter's cap top is
 * where worldmap 68 puts it at scale 0.75: the field at y 6.26 of the cap's top 3.44, then the 2 px
 * gutter and (18100 / 20480 − 0.707) × 28, all × 0.75, 8.03 px down; its baseline 22.88 px down.
 * The letter's line is its cap height, 0.707 × 21 px, so that the cap keeps its height where
 * `text-box-trim` is missing; there the letter's cap top lies 1.84 px above the line's top, and
 * the margin grows by that (section 13).
 */
export function ShortcutKey(props: { readonly hotkey: HotkeyChord }): ReactNode {
  const formatForDisplay = useFormatForDisplay();
  return (
    <kbd
      className="w3-key relative inline-flex min-h-[31.52px] min-w-[37.58px] items-start justify-center rounded-[5px] bg-w3-keycap px-2 font-w3 text-[21px] whitespace-nowrap text-w3-key-letter"
      dir="ltr"
    >
      <span className="relative mt-[8.03px] leading-[14.85px] [text-box:trim-both_cap_alphabetic] not-supports-[text-box:trim-both_cap_alphabetic]:mt-[9.87px]">
        {formatForDisplay(props.hotkey)}
      </span>
    </kbd>
  );
}

/**
 * A key hint as InputFeedbackButton (worldmap 214) lays one out: the label's field 5 px after the
 * key cap's width (`TEXT_PADDING_KEYBOARD`), so its text starts 6.82 px right of the cap, which
 * stands at x 0.18; the label's baseline 23.8 px below the cap's top (the field at y −13.7 against
 * the cap's −16.06, then the 2 px gutter and 18100 / 20480 × 22), so its cap top 8.25 px down.
 * The label's line is its cap height, 0.707 × 22 px; where `text-box-trim` is missing, its cap top
 * lies 1.55 px above the line's top, and the margin grows by that (section 13).
 */
export function KeyHint(props: {
  readonly hotkey: HotkeyChord;
  readonly label: string;
}): ReactNode {
  return (
    <span className="flex items-start gap-[6.82px]">
      <ShortcutKey hotkey={props.hotkey} />
      <span
        className={`${HINT_LABEL} mt-[8.25px] leading-[15.55px] [text-box:trim-start_cap_alphabetic] not-supports-[text-box:trim-start_cap_alphabetic]:mt-[9.8px]`}
      >
        {props.label}
      </span>
    </span>
  );
}

/**
 * Overlay 406. The generated checkbox supplies the semantics and works while the art loads. The
 * check is centred in its box, and the label's text starts 24.9 px right of the check's centre,
 * where the row's field puts it (x 22.9, then the 2 px gutter).
 */
export function ShortcutCheckRow(props: {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <label className="w3-sel-check flex min-h-[42.3px] cursor-pointer items-center gap-[10.9px] px-2 text-[23px] text-w3-check-text has-focus-visible:after:visible">
      <span className="group/checkbox relative inline-grid size-7 shrink-0 place-items-center">
        <GameSymbol
          name={props.checked ? "checkOn" : "checkOff"}
          className="pointer-events-none absolute"
        />
        <Checkbox
          checked={props.checked}
          onCheckedChange={(checked) => props.onChange(checked === true)}
          className="group-has-[img]/checkbox:opacity-0"
        />
      </span>
      <span>{t("shortcuts.singleKeys")}</span>
    </label>
  );
}

/** The game's message panel, also shown without a modal on the components page. */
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
      className="max-h-[calc(100dvh-20px)] w-[min(720px,calc(100vw-20px))] overflow-y-auto"
      title={<Heading className={DIALOG_TITLE}>{t("shortcuts.heading")}</Heading>}
    >
      <div className="grid gap-3 px-3 pb-3 sm:px-6 sm:pb-5">
        <Description className={DIALOG_MESSAGE}>{t("shortcuts.description")}</Description>
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[15px] gap-y-1 leading-tight">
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
          <Button className={TEXT_BUTTON} onClick={props.onClose}>
            {t("shortcuts.closeDialog")}
          </Button>
        </div>
      </div>
    </GameDialogPanel>
  );
}

export function ShortcutHelp(props: {
  readonly open: boolean;
  readonly onClose: () => void;
}): ReactNode {
  const [singleKeys, setSingleKeys] = useAtom(singleKeyShortcutsAtom);
  return (
    <Dialog
      open={props.open}
      container={props.open && typeof document !== "undefined" ? document.body : null}
      onOpenChange={(next) => {
        if (!next) props.onClose();
      }}
    >
      {props.open ? (
        <DialogContent
          showCloseButton={false}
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
