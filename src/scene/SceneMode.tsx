import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { AtlasOlMap } from "../map/atlas-ol-map.ts";
import { useMap } from "../map/MapContext.ts";
import { useSceneView } from "../state/url.ts";
import { PANEL_GLASS } from "../ui/classes.ts";
import type { SceneController } from "./controller.ts";
import type { Plan } from "../interiors/plans.ts";

type State = "off" | "loading" | "shown" | "incomplete" | "unsupported" | "failed";

// Below the copied-link message's place, which holds the top edge.
const PLACE =
  "pointer-events-none absolute inset-x-0 top-14 z-12 flex flex-col items-center px-2.5 lg:top-4";

// The 3D view of the region over the same map. Its code and pack load when the URL first asks for
// it, and any failure puts the 2D map back.
export function SceneMode(props: {
  readonly url: string;
  readonly baseUrl: string;
  readonly plan: Plan | undefined;
  readonly level: number;
  readonly entrance: string | undefined;
  readonly leave: () => void;
}): ReactNode {
  const { t } = useTranslation();
  const map = useMap();
  const [view, setView] = useSceneView();
  const [state, setState] = useState<State>(view ? "loading" : "off");
  const controller = useRef<SceneController>(undefined);
  const { url, plan, level, baseUrl, entrance } = props;
  const currentFloor = useEffectEvent((started: SceneController) =>
    started.setDungeon(plan, level, baseUrl, entrance),
  );
  const on = view !== undefined;
  const turn = view?.turn;
  const tilt = view?.tilt;
  const writeView = useEffectEvent(setView);
  const currentView = useEffectEvent(() => view);
  const fail = useEffectEvent((cause: unknown) => {
    console.warn("the 3D view stopped", cause);
    setState(cause instanceof Error && cause.name === "NoWebGl" ? "unsupported" : "failed");
    setView(undefined);
  });

  useEffect(() => {
    const first = currentView();
    if (!on || first === undefined || !(map instanceof AtlasOlMap)) return;
    const loading = new AbortController();
    const start = async () => {
      setState("loading");
      const { startScene } = await import("./controller.ts");
      if (loading.signal.aborted) return;
      const started = await startScene({
        map,
        url,
        view: first,
        signal: loading.signal,
        onShown: () => setState("shown"),
        onView: (next) => writeView(next),
        onFail: (cause) => fail(cause),
        onIncomplete: () => setState("incomplete"),
      });
      if (loading.signal.aborted) {
        started.dispose();
        return;
      }
      controller.current = started;
      currentFloor(started);
      const latest = currentView();
      if (latest !== undefined) started.setView(latest);
    };
    start().catch((cause: unknown) => {
      if (loading.signal.aborted) return;
      loading.abort();
      fail(cause);
    });
    return () => {
      loading.abort();
      controller.current?.dispose();
      controller.current = undefined;
      setState((now) => (now === "unsupported" || now === "failed" ? now : "off"));
    };
  }, [map, url, on]);

  useEffect(() => {
    controller.current?.setDungeon(plan, level, baseUrl, entrance);
  }, [plan, level, baseUrl, entrance]);

  useEffect(() => {
    if (turn !== undefined && tilt !== undefined) controller.current?.setView({ turn, tilt });
  }, [turn, tilt]);

  const notice =
    state === "unsupported"
      ? t("scene.unsupported")
      : state === "failed"
        ? t("scene.failed")
        : state === "incomplete"
          ? t("scene.incomplete")
          : undefined;
  return (
    <div className={PLACE} data-map-cover={on && plan ? "top" : undefined}>
      {on && plan ? (
        <Button className={`${PANEL_GLASS} pointer-events-auto`} onClick={props.leave}>
          {t("scene.surface")}
        </Button>
      ) : null}
      {/* Always in the tree, so a screen reader hears the words that enter it. */}
      <div role="status" className="max-w-full">
        {state === "loading" ? (
          <p className={`${PANEL_GLASS} px-4 py-2 text-w3-bright w3-type-counter`}>
            {t("scene.loading")}
          </p>
        ) : null}
        {notice === undefined ? null : (
          <div className={`${PANEL_GLASS} pointer-events-auto flex items-center gap-2.5 p-2.5`}>
            <p className="text-w3-body w3-type-counter">{notice}</p>
            <Button onClick={() => setState(on ? "shown" : "off")}>{t("scene.dismiss")}</Button>
          </div>
        )}
      </div>
    </div>
  );
}
