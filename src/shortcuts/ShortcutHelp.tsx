import { useAtom } from "@effect/atom-react";
import { useFormatForDisplay, type HotkeyChord } from "@tanstack/react-hotkeys";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { Checkbox } from "../components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../components/ui/dialog.tsx";
import { singleKeyShortcutsAtom } from "../state/preferences.ts";
import { DIALOG_FILL, HINT_LABEL, TEXT_BUTTON } from "../ui/classes.ts";
import { GameSymbol } from "../ui/gameUi.tsx";
import { shortcuts, type ShortcutId } from "./registry.ts";

/** The key cap of docs/ui.md section 4.4, with the platform's key label. */
export function ShortcutKey(props: { readonly hotkey: HotkeyChord }): ReactNode {
  const formatForDisplay = useFormatForDisplay();
  return (
    <kbd
      className="w3-key relative inline-flex min-h-[31.52px] min-w-[37.58px] items-center justify-center rounded-[5px] bg-w3-keycap px-2 font-w3 text-[21px] whitespace-nowrap text-w3-key-letter"
      dir="ltr"
    >
      <span className="relative">{formatForDisplay(props.hotkey)}</span>
    </kbd>
  );
}

/** Overlay 406. The generated checkbox supplies the semantics and works while the art loads. */
export function ShortcutCheckRow(props: {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <label className="w3-sel-check flex min-h-[42.3px] cursor-pointer items-center gap-2 px-2 text-[23px] text-w3-check-text has-focus-visible:after:visible">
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
    <div
      className={`${DIALOG_FILL} w3-frame-dialog max-h-[calc(100dvh-20px)] w-[min(720px,calc(100vw-20px))] overflow-y-auto`}
    >
      <div className="relative isolate grid min-h-16 place-items-center px-3 text-center">
        <GameSymbol
          name="dialogHeader"
          className="pointer-events-none absolute -z-10 h-auto max-w-full"
        />
        <Heading className="text-[24px] leading-none font-normal tracking-[1px] text-w3-dialog-title uppercase">
          {t("shortcuts.heading")}
        </Heading>
      </div>
      <div className="grid gap-3 px-3 pb-3 sm:px-6 sm:pb-5">
        <Description className="text-center text-[24px] leading-tight text-w3-dialog-text">
          {t("shortcuts.description")}
        </Description>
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
    </div>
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
