import { useAtomSet } from "@effect/atom-react";
import { Toggle } from "@ui-sdk/react/toggle";
import {
  ChevronsDownIcon,
  ChevronsUpIcon,
  NavigationIcon,
  RotateCcwIcon,
  RotateCwIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, buttonVariants } from "../components/ui/button.tsx";
import { sceneAtom } from "../state/preferences.ts";
import { useSceneView } from "../state/url.ts";
import { DEFAULT_VIEW, MAX_TILT, roundView } from "./view.ts";

const TURN_STEP = 45;
const TILT_STEP = 15;
const GROUP = "w3-frame pointer-events-auto flex flex-col [&>:not(:first-child)]:border-t-0";

// The way into and out of 3D, and the orbit for those who do not drag (docs/ui.md section 6.31).
export function SceneControls(): ReactNode {
  const { t } = useTranslation();
  const [view, setView] = useSceneView();
  const rememberScene = useAtomSet(sceneAtom);
  const by = (turn: number, tilt: number) => () => {
    if (view !== undefined) setView(roundView({ turn: view.turn + turn, tilt: view.tilt + tilt }));
  };
  return (
    <div className="flex flex-col items-center gap-2">
      {view === undefined ? null : (
        <div className={GROUP}>
          <Button
            aria-label={t("scene.north")}
            title={t("scene.north")}
            variant="corner"
            disabled={view.turn === 0}
            onClick={() => setView({ turn: 0, tilt: view.tilt })}
          >
            <NavigationIcon
              aria-hidden="true"
              className="size-4"
              style={{ rotate: `${-45 - view.turn}deg` }}
            />
          </Button>
          <Button
            aria-label={t("scene.turnLeft")}
            title={t("scene.turnLeft")}
            variant="corner"
            onClick={by(-TURN_STEP, 0)}
          >
            <RotateCcwIcon aria-hidden="true" className="size-4" />
          </Button>
          <Button
            aria-label={t("scene.turnRight")}
            title={t("scene.turnRight")}
            variant="corner"
            onClick={by(TURN_STEP, 0)}
          >
            <RotateCwIcon aria-hidden="true" className="size-4" />
          </Button>
          <Button
            aria-label={t("scene.tiltMore")}
            title={t("scene.tiltMore")}
            variant="corner"
            disabled={view.tilt >= MAX_TILT}
            onClick={by(0, TILT_STEP)}
          >
            <ChevronsDownIcon aria-hidden="true" className="size-4" />
          </Button>
          <Button
            aria-label={t("scene.tiltLess")}
            title={t("scene.tiltLess")}
            variant="corner"
            disabled={view.tilt <= 0}
            onClick={by(0, -TILT_STEP)}
          >
            <ChevronsUpIcon aria-hidden="true" className="size-4" />
          </Button>
        </div>
      )}
      <div className={GROUP}>
        <Toggle
          pressed={view !== undefined}
          onPressedChange={(on) => {
            rememberScene(on);
            setView(on ? DEFAULT_VIEW : undefined);
          }}
          aria-label={t("scene.show")}
          title={t("scene.show")}
          className={buttonVariants({ variant: "corner" })}
        >
          <span aria-hidden="true" className="w3-type-counter">
            {t("scene.short")}
          </span>
        </Toggle>
      </div>
    </div>
  );
}
