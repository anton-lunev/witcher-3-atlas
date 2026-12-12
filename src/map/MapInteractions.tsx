import { isDismissKey } from "../shortcuts/escape.ts";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import type { FeatureId } from "../data/schema.ts";
import { QuestStartTip } from "../quests/QuestStartCard.tsx";
import { fitOpen, levelAtMost } from "../interiors/go-inside.ts";
import { ClusterCard } from "./ClusterCard.tsx";
import { useMap } from "./MapContext.ts";
import { PinTooltip } from "./PinTooltip.tsx";
import { ENLARGEMENT } from "./region.ts";
import {
  attachMapInteractions,
  HOVER_DELAY_MS,
  separatingResolution,
  type ClusterTarget,
  type MapHandlers,
  type StartTarget,
} from "./selection.ts";

// docs/ui.md section 8.
export const CLUSTER_CARD_GRACE_MS = 300;

interface ShownCard {
  readonly target: ClusterTarget;
  // A click pins it: hover does not replace it, and the pointer leaving does not hide it.
  readonly pinned: boolean;
}

export function MapInteractions(props: MapHandlers): ReactNode {
  const map = useMap();
  const [card, setCard] = useState<ShownCard>();
  const [tip, setTip] = useState<ClusterTarget>();
  const [startTip, setStartTip] = useState<StartTarget>();
  const showing = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hiding = useRef<ReturnType<typeof setTimeout>>(undefined);
  // React reports entering the card before the map's own pointerleave arrives.
  const overCard = useRef(false);
  const floorOf = useEffectEvent(props.floorOf);
  const onSelect = useEffectEvent(props.onSelect);
  const onSelectStart = useEffectEvent(props.onSelectStart);
  const onGoInside = useEffectEvent(props.onGoInside);
  const onEnter = useEffectEvent(props.onEnter);

  const keep = (): void => {
    clearTimeout(hiding.current);
    hiding.current = undefined;
  };
  const hide = (): void => {
    clearTimeout(showing.current);
    keep();
    overCard.current = false;
    setCard(undefined);
  };
  // Time to move the pointer from the cluster onto its card.
  const release = (): void => {
    clearTimeout(showing.current);
    keep();
    if (overCard.current) return;
    hiding.current = setTimeout(() => {
      // A card that holds the focus stays, as a pinned one does, so the focus is not lost with it.
      if (document.activeElement?.closest("[data-cluster-card]")) return;
      setCard((current) => (current?.pinned ? current : undefined));
    }, CLUSTER_CARD_GRACE_MS);
  };
  // A card already shown follows the pointer to the next cluster at once.
  const hoverCluster = useEffectEvent((target: ClusterTarget | undefined) => {
    if (target === undefined) {
      release();
      return;
    }
    keep();
    clearTimeout(showing.current);
    const show = () =>
      setCard((current) => (current?.pinned ? current : { target, pinned: false }));
    if (card === undefined) showing.current = setTimeout(show, HOVER_DELAY_MS);
    else show();
  });
  const pinCluster = useEffectEvent((target: ClusterTarget | undefined) => {
    if (target === undefined) {
      hide();
      return;
    }
    clearTimeout(showing.current);
    keep();
    setCard({ target, pinned: true });
  });

  // An effect event may be called from here but not handed out, so OpenLayers gets new arrows.
  useEffect(() => {
    const detach = attachMapInteractions(
      map,
      {
        floorOf: (feature) => floorOf(feature),
        onSelect: (feature) => onSelect(feature),
        onSelectStart: (quest, floor) => onSelectStart(quest, floor),
        onGoInside: (floor, feature) => onGoInside(floor, feature),
        onEnter: () => onEnter(),
      },
      {
        onClusterHover: (target) => hoverCluster(target),
        onClusterPin: (target) => pinCluster(target),
        onPinHover: (target) => setTip(target),
        onStartHover: (target) => setStartTip(target),
      },
    );
    return () => {
      detach();
      clearTimeout(showing.current);
      clearTimeout(hiding.current);
    };
  }, [map]);

  // While a card shows, Escape closes only the card, out of reach of the page's and the map's own
  // Escape; a dialog or a text field still takes its Escape first.
  const closeOnEscape = useEffectEvent((event: KeyboardEvent) => {
    if (!isDismissKey(event) || event.defaultPrevented) return;
    const path = event.composedPath();
    const owner = path.some(
      (node) =>
        node instanceof Element &&
        node.matches(
          'dialog, [role="dialog"], [role="alertdialog"], input, textarea, select, [contenteditable]',
        ),
    );
    if (owner) return;
    event.preventDefault();
    event.stopPropagation();
    if (path.some((node) => node instanceof Element && node.hasAttribute("data-cluster-card"))) {
      map.getTargetElement()?.focus({ preventScroll: true });
    }
    hide();
  });
  const cardShown = card !== undefined;
  useEffect(() => {
    if (!cardShown) return;
    const listener = (event: KeyboardEvent): void => closeOnEscape(event);
    document.addEventListener("keydown", listener, { capture: true });
    return () => document.removeEventListener("keydown", listener, { capture: true });
  }, [cardShown]);

  // The same path as a click on the pin. The map then zooms in as far as the group's pins need to
  // part, never past the finest artwork's own pixels (docs/ui.md section 12).
  const choose = (feature: FeatureId): void => {
    const members = card?.target.members ?? [];
    hide();
    const floor = props.floorOf(feature);
    if (floor !== undefined) {
      props.onGoInside(floor, feature);
      return;
    }
    props.onSelect(feature);
    const chosen = members.find(({ id }) => id === feature);
    const parted = separatingResolution(members);
    const current = map.getView().getResolution();
    if (chosen === undefined || parted === undefined || current === undefined) return;
    const target = Math.max(
      levelAtMost(map, parted),
      levelAtMost(map, map.getView().getMinResolution() * ENLARGEMENT),
    );
    if (target >= current) return;
    const { x, y } = chosen.position;
    fitOpen(map, [x, y, x, y], () => target);
  };

  const [named] = tip?.members ?? [];
  // A cluster card already names what lies under it.
  return (
    <>
      {tip === undefined || named === undefined || card !== undefined ? null : (
        <PinTooltip feature={named} x={tip.x} y={tip.y} />
      )}
      {startTip === undefined ? null : (
        <QuestStartTip quest={startTip.quest} x={startTip.x} y={startTip.y} />
      )}
      {card === undefined ? null : (
        <ClusterCard
          members={card.target.members}
          x={card.target.x}
          y={card.target.y}
          onChoose={choose}
          onPointerEnter={() => {
            overCard.current = true;
            keep();
          }}
          onPointerLeave={() => {
            overCard.current = false;
            if (!card.pinned) release();
          }}
        />
      )}
    </>
  );
}
