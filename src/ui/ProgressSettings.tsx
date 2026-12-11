import { lazy, Suspense, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogTrigger } from "../components/ui/dialog.tsx";
import type { AtlasEntry } from "../data/schema.ts";
import { atlasBuildOf } from "../state/progress-model.ts";
import { FILTER_CONTROL } from "./FilterRow.tsx";

const LazyProgressDialog = lazy(() =>
  import("../saves/lazy-save-ui.ts").then((mod) => ({ default: mod.ProgressDialog })),
);

export function ProgressSettings(props: {
  readonly atlas: AtlasEntry | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}): ReactNode {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);
  const atlasBuild = props.atlas === undefined ? undefined : atlasBuildOf(props.atlas);
  return (
    <Dialog
      open={props.open}
      container={props.open ? document.body : null}
      onOpenChange={(open) => {
        if (!pending) props.onOpenChange(open);
      }}
    >
      <DialogTrigger
        className={`${FILTER_CONTROL} w3-sel-map relative min-h-8.75 w-fit rounded-sm border border-w3-frame px-2 text-w3-text w3-type-counter lg:px-1 lg:text-lg/5`}
      >
        {t("progress.settings")}
      </DialogTrigger>
      {props.open ? (
        <Suspense fallback={null}>
          <LazyProgressDialog
            atlasBuild={atlasBuild}
            pending={pending}
            setPending={setPending}
            onLeave={() => props.onOpenChange(false)}
          />
        </Suspense>
      ) : null}
    </Dialog>
  );
}
