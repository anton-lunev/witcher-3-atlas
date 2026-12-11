import { useAtom, useAtomValue } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { GameCheckbox } from "../ui/GameCheckbox.tsx";
import { LEGEND_CHECK_LABEL, LEGEND_CHECK_ROW } from "../ui/GroupPinsSetting.tsx";
import { followPlayerAtom, shownSaveAtom } from "./save-view.ts";

// Shown while the chosen save has a position on a mapped region (docs/ui.md 6.26).
export function FollowPlayerSetting(): ReactNode {
  const { t } = useTranslation();
  const placed = useAtomValue(shownSaveAtom, (source) => source?.player.region !== undefined);
  const [follow, setFollow] = useAtom(followPlayerAtom);
  if (!placed) return null;
  return (
    <label className={LEGEND_CHECK_ROW}>
      <GameCheckbox checked={follow} onChange={setFollow} />
      <span className={LEGEND_CHECK_LABEL}>{t("save.followPlayer")}</span>
    </label>
  );
}
