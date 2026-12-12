import { revealImage } from "../ui/reveal-image.ts";
import { HotkeysProvider } from "@tanstack/react-hotkeys";
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { DialogClose, DialogTitle, DialogTrigger } from "../components/ui/dialog.tsx";
import { buttonVariants } from "../components/ui/button.tsx";
import { DIALOG_TITLE } from "../ui/classes.ts";
import { CloseButton } from "../ui/CloseButton.tsx";
import { DialogFooter, GameDialog, GameDialogPanel } from "../ui/GameDialog.tsx";

// The entry's picture, a button that opens it as large as the viewport allows and never past its
// own pixels (docs/ui.md section 6.28, Picture). `name` names the controls, `title` the dialog.
export function MonsterPicture(props: {
  readonly src: string;
  readonly name: string;
  readonly title: string;
}): ReactNode {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const scope = useId();
  const { name, title } = props;
  return (
    <GameDialog
      open={open}
      onOpenChange={setOpen}
      trigger={
        <DialogTrigger
          className="w3-sel-map relative mx-auto block w-full max-w-64 cursor-zoom-in transition-[filter] ease-out hover:brightness-125"
          aria-label={t("monster.pictureEnlarge", { name })}
        >
          <img
            src={props.src}
            alt=""
            width={654}
            height={727}
            fetchPriority="high"
            decoding="async"
            ref={revealImage}
            key={props.src}
            className="block aspect-[654/727] w-full object-contain transition-opacity duration-150 ease-out"
          />
        </DialogTrigger>
      }
    >
      <HotkeysProvider scope={scope} exclusive>
        <GameDialogPanel
          size="picture"
          title={<DialogTitle className={`${DIALOG_TITLE} px-11`}>{title}</DialogTitle>}
        >
          <CloseButton
            label={t("monster.pictureCloseOf", { name })}
            onClick={() => setOpen(false)}
            className="absolute end-1 top-1.5"
          />
          <div className="grid gap-3 px-3 pb-3 sm:px-6 sm:pb-5">
            <img
              src={props.src}
              alt={t("monster.picture", { name: title })}
              ref={revealImage}
              decoding="async"
              className="mx-auto block h-auto max-h-w3-picture w-auto max-w-full"
            />
            <DialogFooter
              close={
                <DialogClose
                  className={buttonVariants()}
                  aria-label={t("monster.pictureDone", { name })}
                >
                  {t("monster.pictureClose")}
                </DialogClose>
              }
            />
          </div>
        </GameDialogPanel>
      </HotkeysProvider>
    </GameDialog>
  );
}
