import OlMap from "ol/Map";
import View from "ol/View";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { LoadedRegion } from "../data/atlas-data.ts";
import type { LayerKind } from "../data/schema.ts";
import "./atlas-map.css";
import { applyCamera, readCamera, sameCamera, type Camera } from "./camera.ts";
import { createBaseLayers, showBaseLayer } from "./layers.ts";
import { MapContext } from "./MapContext.ts";
import { projectionFor, viewExtent, viewLimits } from "./region.ts";

export interface AtlasMapProps {
  readonly region: LoadedRegion;
  /** `undefined`: fit the region's bounds. */
  readonly camera: Camera | undefined;
  /** `undefined`: no base layer is available. */
  readonly layer: LayerKind | undefined;
  readonly onCameraChange: (camera: Camera) => void;
  /** Tests read the view through this. */
  readonly onMapReady?: (map: OlMap) => void;
  /** Rendered inside `MapContext` once the map exists. */
  readonly children?: ReactNode;
}

export function AtlasMap(props: AtlasMapProps): ReactNode {
  const { t } = useTranslation();
  const target = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<OlMap | null>(null);
  // The cameras this map has written whose echo has not come back as `props.camera`
  // yet, oldest first. The echo arrives after the router commits; by then a new
  // gesture may have moved the view, and applying the echo would pull it back.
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
    const view = new View({
      projection,
      extent,
      ...viewLimits(manifest),
      constrainOnlyCenter: true,
      showFullExtent: true,
    });
    const created = new OlMap({
      target: element,
      view,
      controls: [],
      layers: [...createBaseLayers(props.region, projection)],
    });
    // After the target is set: the fit needs the element's size.
    view.fit(extent, { size: created.getSize() });
    // Before the first frame, so the first `moveend` reports the URL's camera, not the fit.
    echoes.current = [];
    const camera = initialCamera();
    if (camera !== undefined) applyCamera(view, camera);
    created.on("moveend", () => cameraChanged(readCamera(view)));
    // OpenLayers sends the first `moveend` from the second frame. A map with no
    // tiles to load renders only one, so the fitted view would never be reported.
    created.once("postrender", () => created.render());
    setMap(created);
    mapReady(created);
    return () => {
      setMap(null);
      created.setTarget(undefined);
      created.dispose();
    };
  }, [props.region]);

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

  useEffect(() => {
    if (map !== null) showBaseLayer(map, props.layer);
  }, [map, props.layer]);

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
