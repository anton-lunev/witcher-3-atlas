import { useAtomValue } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { progressStorageAtom } from "../state/progress-storage.ts";

export function ProgressNotice(props: { readonly className?: string }): ReactNode {
  const { t } = useTranslation();
  const storage = useAtomValue(progressStorageAtom);
  const message =
    storage.status === "future"
      ? t("progress.future")
      : storage.status === "invalid"
        ? t("progress.damaged")
        : storage.status !== "loading" && (!storage.writable || storage.writeFailed)
          ? t("progress.storageUnavailable")
          : Object.keys(storage.unreadable).length > 0
            ? t("progress.unreadable")
            : undefined;
  return message === undefined ? null : (
    <p role="status" className={`text-w3-body w3-type-counter ${props.className ?? ""}`}>
      {message}
    </p>
  );
}
