import OlMap from "ol/Map";
import View from "ol/View";
import { getCenter } from "ol/extent";
import DragPan from "ol/interaction/DragPan";
import { defaults as defaultInteractions } from "ol/interaction/defaults";
import { shared as iconCache } from "ol/style/IconImageCache";
import {
  startTransition,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type { LoadedRegion } from "../data/atlas-data.ts";
import { usePixelRatio } from "../ui/gameUi.tsx";
import "./atlas-map.css";
import { applyCamera, readCamera, sameCamera, type Camera } from "./camera.ts";
import { warmNextTiles } from "./first-frame.ts";
import { attachGlPins } from "./gl/attach.ts";
import { createBaseLayers, disposeMap } from "./layers.ts";
import { MapContext } from "./MapContext.ts";
import { markMapMilestones } from "./milestones.ts";
import { addMirrors } from "./mirror.ts";
import { ZOOM_DURATION_MS } from "./motion.ts";
import { SmoothDragPan } from "./smooth-drag-pan.ts";
import {
  coverResolution,
  fitFor,
  projectionFor,
  viewExtent,
  viewLimits,
  zoomLevels,
  zoomOutLimit,
} from "./region.ts";
import { WheelZoom } from "./wheel-zoom.ts";

export interface AtlasMapProps {
  readonly region: LoadedRegion;
  readonly camera: Camera | undefined;
  readonly onCameraChange: (camera: Camera) => void;
  readonly onMapReady?: (map: OlMap) => void;
  readonly children?: ReactNode;
}

let activeMaps = 0;

function retainSprites(): () => void {
  activeMaps++;
  return () => {
    // OpenLayers caches generated sprites by canvas identity across all maps.
    if (--activeMaps === 0) iconCache.clear();
  };
}

export function AtlasMap(props: AtlasMapProps): ReactNode {
  const { t } = useTranslation();
  const target = useRef<HTMLDivElement>(null);
  const pixelRatio = usePixelRatio();
  const [map, setMap] = useState<OlMap | null>(null);
  // Cameras this map wrote, oldest first, waiting for their URL echo. Applying an
  // echo after a newer gesture would pull the view back.
  const echoes = useRef<Array<Camera>>([]);
  // Not dependencies of the map: a parent passes new functions on every render.
  const cameraChanged = useEffectEvent((camera: Camera) => {
    // A camera equal to the one the page will hold next changes nothing, so no
    // echo comes back for it. While a write is pending, that is the newest write.
    const next = echoes.current.at(-1) ?? props.camera;
    if (next === undefined || !sameCamera(camera, next)) echoes.current.push(camera);
    props.onCameraChange(camera);
  });
  const mapReady = useEffectEvent((ready: OlMap) => props.onMapReady?.(ready));
  // The camera when the map is created; later cameras arrive through the effect below.
  const initialCamera = useEffectEvent(() => props.camera);

  useEffect(() => {
    const element = target.current;
    if (element === null) return;
    const { manifest } = props.region;
    const projection = projectionFor(manifest);
    const extent = viewExtent(manifest);
    const size = [element.clientWidth, element.clientHeight];
    const contain = fitFor(manifest, size) === "contain";
    const { minResolution } = viewLimits(manifest);
    // The centre may reach the extent's edge, and the view never zooms out past cover (docs/ui.md
    // section 9.5).
    const view = new View({
      projection,
      enableRotation: false,
      extent,
      constrainOnlyCenter: true,
      resolutions: zoomLevels(minResolution, zoomOutLimit(manifest, size)),
    });
    // WheelZoom drops MouseWheelZoom's 80 ms debounce; zoomDuration keeps dblclick/keys/pinch snappy.
    const interactions = defaultInteractions({
      altShiftDragRotate: false,
      pinchRotate: false,
      mouseWheelZoom: false,
      zoomDuration: ZOOM_DURATION_MS,
    }).extend([new WheelZoom()]);
    // In DragPan's place: the later interactions see a pointer first, so the order stays.
    interactions.setAt(
      interactions.getArray().findIndex((interaction) => interaction instanceof DragPan),
      new SmoothDragPan(),
    );
    const created = new OlMap({
      target: element,
      view,
      controls: [],
      interactions,
      pixelRatio: window.devicePixelRatio,
    });
    const layers = createBaseLayers(props.region, projection, () => created.getPixelRatio());
    for (const layer of layers) created.addLayer(layer);
    // After the target is set: the fit needs the map's size.
    if (contain) {
      view.fit(extent, { size: created.getSize() });
    } else {
      view.setCenter(getCenter(extent));
      view.setResolution(coverResolution(extent, size));
    }
    // Before the first frame, so the first `moveend` reports the URL's camera, not the default.
    // Recorded as an echo so the effect below does not apply it again. On a cold load Follow
    // starts in the same commit as that effect, and a second apply cancels its move.
    echoes.current = [];
    const camera = initialCamera();
    if (camera !== undefined) {
      applyCamera(view, camera);
      echoes.current.push(camera);
    }
    created.on("moveend", () => cameraChanged(readCamera(view)));
    // OpenLayers rebuilds its limits from the stored options when a zoom limit is set.
    created.on("change:size", () => {
      const levels = zoomLevels(minResolution, zoomOutLimit(manifest, created.getSize() ?? size));
      if (levels[0] === view.getMaxResolution()) return;
      view.set("resolutions", levels, true);
      view.setMinZoom(0);
      view.resolveConstraints(0);
    });
    const stopWarming = warmNextTiles(created, props.region);
    const removeMirrors = addMirrors(created, props.region);
    const detachGl = attachGlPins(created);
    // OpenLayers sends the first `moveend` from the second frame. A map with no
    // tiles to load renders only one, so the default view would never be reported.
    created.once("postrender", () => created.render());
    const releaseSprites = retainSprites();
    markMapMilestones(created);
    // Let the base tiles start while React mounts the vector layers and filters.
    startTransition(() => {
      setMap(created);
      mapReady(created);
    });
    return () => {
      setMap(null);
      stopWarming();
      removeMirrors();
      detachGl();
      disposeMap(created);
      releaseSprites();
    };
  }, [props.region]);

  // OpenLayers snapshots the ratio at import, even across browser zoom and display changes.
  useEffect(() => {
    map?.setPixelRatio(pixelRatio);
  }, [map, pixelRatio]);

  // On the numbers, not the object: a camera of equal value is never applied again.
  const x = props.camera?.x;
  const y = props.camera?.y;
  const res = props.camera?.res;
  useEffect(() => {
    if (map === null || x === undefined || y === undefined || res === undefined) return;
    const camera = { x, y, res };
    const echo = echoes.current.findIndex((written) => sameCamera(written, camera));
    if (echo !== -1) {
      // The map's own write, or a later one that overtook the earlier echoes.
      echoes.current.splice(0, echo + 1);
      return;
    }
    // From elsewhere: a link, a typed URL, Back.
    echoes.current = [];
    applyCamera(map.getView(), camera);
  }, [map, x, y, res]);

  return (
    <>
      <div
        ref={target}
        className="atlas-map"
        role="application"
        aria-label={t("map.label")}
        tabIndex={0}
      />
      {map === null ? null : <MapContext value={map}>{props.children}</MapContext>}
    </>
  );
}
