import { Link } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { regionName, textOf } from "../data/names.ts";
import type { AtlasEntry, StringsFile, WorldArt, WorldHub, WorldViewFile } from "../data/schema.ts";
import { TEXT_BUTTON } from "./classes.ts";
import { artFile, usePixelRatio } from "./gameUi.tsx";
import "./world-view.css";

declare module "react" {
  interface CSSProperties {
    "--u"?: string;
  }
}

type Box = readonly [number, number, number, number];
type Region = AtlasEntry["regions"][number];

// Room round the icons for the labels that reach past them; a longer label scrolls (docs/ui.md section 6.16).
const ROOM = [64, 24] as const;

const stagePx = (value: number): string => `calc(${value} * var(--u))`;

// A box placed from `origin`, both in stage px.
const placed = (box: Box, origin: readonly [number, number]): CSSProperties => ({
  left: stagePx(box[0] - origin[0]),
  top: stagePx(box[1] - origin[1]),
  width: stagePx(box[2]),
  height: stagePx(box[3]),
});

// Opens a stage larger than the window, on a phone, at its centre; keyboard focus scrolls on from there.
function centre(node: HTMLElement | null): void {
  node?.scrollTo({
    left: (node.scrollWidth - node.clientWidth) / 2,
    top: (node.scrollHeight - node.clientHeight) / 2,
  });
}

export function WorldView(props: {
  readonly file: WorldViewFile;
  readonly regions: ReadonlyArray<Region>;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const ratio = usePixelRatio();
  const { file, regions, strings } = props;
  const shown = file.hubs.flatMap((hub) => {
    const region = regions.find((candidate) => candidate.id === hub.region);
    return region === undefined ? [] : [{ hub, region }];
  });
  const others = regions.filter((region) => !shown.some((each) => each.region === region));
  const [x, y, width, height] = file.view;
  const origin = [x + width / 2, y + height / 2] as const;
  const viewWidth = width + 2 * ROOM[0];
  const viewHeight = height + 2 * ROOM[1];
  const labelSize = Math.max(1, ...shown.map(({ hub }) => hub.label.size));
  const src = (art: WorldArt): string => `${import.meta.env.BASE_URL}${artFile(art.files, ratio)}`;
  return (
    <nav aria-label={t("home.regions")} className="fixed inset-0">
      <div ref={centre} className="w3-world size-full overflow-auto">
        <div
          className="relative"
          style={{
            // Fits the hubs in the window; on a small screen the labels stay 1 rem and the stage scrolls.
            "--u": `max(min(calc(100cqw / ${viewWidth}), calc(100cqh / ${viewHeight})), calc(1rem / ${labelSize}))`,
            width: `max(100%, ${stagePx(viewWidth)})`,
            height: `max(100%, ${stagePx(viewHeight)})`,
          }}
        >
          {/* Clipped to the stage, where the labels may reach past it. */}
          <div className="absolute inset-0 overflow-clip">
            <div className="absolute top-1/2 left-1/2">
              <img
                alt=""
                aria-hidden="true"
                src={src(file.backdrop)}
                className="absolute block max-w-none"
                style={placed(file.backdrop.box, origin)}
              />
              <img
                alt=""
                aria-hidden="true"
                src={src(file.edge)}
                className="absolute block max-w-none"
                style={placed(file.edge.box, origin)}
              />
            </div>
          </div>
          <div className="absolute top-1/2 left-1/2">
            {shown.map(({ hub, region }) => (
              <HubLink
                key={hub.hub}
                hub={hub}
                name={textOf(strings, hub.nameStringId) ?? regionName(region, strings)}
                origin={origin}
                src={src}
              />
            ))}
          </div>
        </div>
      </div>
      {others.length === 0 ? null : (
        <ul
          aria-label={t("home.otherRegions")}
          className="absolute top-2.5 left-2.5 flex flex-col items-start gap-2.5 lg:top-15 lg:left-15"
        >
          {others.map((region) => (
            <li key={region.id}>
              <Button
                render={<Link to="/$region" params={{ region: region.id }} />}
                className={TEXT_BUTTON}
              >
                {regionName(region, strings)}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}

// The game shows a hub's icon at its "active" frame under the pointer (updateAreaSelection); focus does too.
function HubLink(props: {
  readonly hub: WorldHub;
  readonly name: string;
  readonly origin: readonly [number, number];
  readonly src: (art: WorldArt) => string;
}): ReactNode {
  const { hub, origin, src } = props;
  const [x, y, width] = hub.rest.box;
  const [labelX, labelY, labelWidth] = hub.label.box;
  return (
    <Button
      render={<Link to="/$region" params={{ region: hub.region }} />}
      className="group absolute block"
      style={placed(hub.rest.box, origin)}
    >
      <img
        alt=""
        aria-hidden="true"
        src={src(hub.rest)}
        className="block size-full max-w-none will-change-transform group-hover:invisible group-focus-visible:invisible"
      />
      <img
        alt=""
        aria-hidden="true"
        src={src(hub.hover)}
        className="invisible absolute block max-w-none will-change-transform group-hover:visible group-focus-visible:visible"
        style={placed(hub.hover.box, [x, y])}
      />
      <span
        className="w3-world-label absolute"
        style={{
          top: stagePx(labelY - y),
          fontSize: stagePx(hub.label.size),
          ...(hub.label.align === "left"
            ? { left: stagePx(labelX - x) }
            : { right: stagePx(x + width - (labelX + labelWidth)) }),
        }}
      >
        {props.name}
      </span>
    </Button>
  );
}
