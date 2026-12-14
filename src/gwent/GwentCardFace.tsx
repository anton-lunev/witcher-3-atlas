import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type {
  GwentAbilityIcon,
  GwentBadge,
  GwentCard,
  GwentCardFace as Face,
  GwentFaction,
  GwentRowIcon,
} from "../data/schema.ts";
import { GameSymbol } from "../ui/gameUi.tsx";
import type { GwentCardPartName } from "../ui/ui-element-names.ts";

const BADGES = {
  Hero: "gwentBadgeHero",
  Default: "gwentBadgeDefault",
  horn: "gwentBadgeHorn",
  clearsky: "gwentBadgeClearsky",
  frost: "gwentBadgeFrost",
  fog: "gwentBadgeFog",
  rain: "gwentBadgeRain",
  dummy: "gwentBadgeDummy",
  scorch: "gwentBadgeScorch",
  mushroom: "gwentBadgeMushroom",
  storm: "gwentBadgeStorm",
} as const satisfies Record<GwentBadge, GwentCardPartName>;

const ROWS = {
  RangedMelee: "gwentRowRangedMelee",
  Melee: "gwentRowMelee",
  Ranged: "gwentRowRanged",
  Siege: "gwentRowSiege",
} as const satisfies Record<GwentRowIcon, GwentCardPartName>;

const ABILITIES = {
  horn: "gwentAbilityHorn",
  summonClones: "gwentAbilitySummonClones",
  nurse: "gwentAbilityNurse",
  spy: "gwentAbilitySpy",
  stMorale: "gwentAbilityStMorale",
  impNeighbours: "gwentAbilityImpNeighbours",
  agile: "gwentAbilityAgile",
  scorch: "gwentAbilityScorch",
  mushroom: "gwentAbilityMushroom",
  morph: "gwentAbilityMorph",
  spe_scorch: "gwentAbilitySpeScorch",
  suicide_summon: "gwentAbilitySuicideSummon",
} as const satisfies Record<GwentAbilityIcon, GwentCardPartName>;

// A neutral card shows the banner of the deck it is in; outside a deck it has none.
const BANNERS = {
  Neutral: undefined,
  Monsters: "gwentBannerMonsters",
  Nilfgaard: "gwentBannerNilfgaard",
  NorthernRealms: "gwentBannerNorthernRealms",
  Scoiatael: "gwentBannerScoiatael",
  Skellige: "gwentBannerSkellige",
} as const satisfies Record<GwentFaction, GwentCardPartName | undefined>;

// The parts in the deck builder's order, bottom first; the banner shows only with the strength badge.
export function cardParts(card: GwentCard, face: Face): ReadonlyArray<GwentCardPartName> {
  const banner = face.badge === undefined ? undefined : BANNERS[card.faction];
  return [
    face.badge === "Hero" ? "gwentDescHero" : "gwentDescDefault",
    ...(banner === undefined ? [] : [banner]),
    ...(face.ability === undefined ? [] : [ABILITIES[face.ability]]),
    ...(face.badge === undefined ? [] : [BADGES[face.badge]]),
    ...(face.row === undefined ? [] : [ROWS[face.row]]),
  ];
}

// The deck builder's whole-pixel layout and title field are in docs/ui.md section 6.23.
export function GwentCardFace(props: {
  readonly card: GwentCard;
  readonly face: Face;
  readonly title: ReactNode;
  readonly onFailure?: (missing: "picture" | "part") => void;
}): ReactNode {
  const { card, face } = props;
  const parts = cardParts(card, face);
  const strength = face.badge !== undefined && card.types.includes("Creature");
  const titleBox = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const field = titleBox.current;
    if (!field) return;
    const fit = () => {
      field.style.removeProperty("font-size");
      let size = parseFloat(getComputedStyle(field).fontSize);
      while (field.scrollHeight > field.clientHeight && size > 1) {
        size -= 1;
        field.style.fontSize = `${size}px`;
      }
    };
    fit();
    document.fonts.addEventListener("loadingdone", fit);
    return () => document.fonts.removeEventListener("loadingdone", fit);
  }, [props.title]);
  return (
    <div
      data-gwent-card=""
      data-badge={face.badge}
      className="relative h-88.75 w-47 shrink-0"
      onLoad={(event) => {
        const images = event.currentTarget.querySelectorAll("img");
        if ([...images].every((image) => image.complete && image.naturalWidth > 0)) setReady(true);
      }}
    >
      <div className={ready ? undefined : "invisible"}>
        {card.picture === undefined ? null : (
          <img
            onError={() => props.onFailure?.("picture")}
            src={`${import.meta.env.BASE_URL}${card.picture.large}`}
            alt=""
            decoding="async"
            width={308}
            height={444}
            className="absolute top-0 left-0 h-67.5 w-47 max-w-none"
          />
        )}
        {/* Every part is drawn over the card and the 9 × 7 px the hero badge reaches past it. */}
        <div
          className="pointer-events-none absolute -top-1.75 -left-2.25"
          onErrorCapture={() => props.onFailure?.("part")}
        >
          {parts.map((name) => (
            <span key={name} data-part={name} className="absolute top-0 left-0">
              <GameSymbol name={name} />
            </span>
          ))}
        </div>
        {strength ? (
          <span
            aria-hidden="true"
            data-strength=""
            className={
              face.badge === "Hero"
                ? "absolute top-2.5 left-px w-13 text-center text-[2rem]/[1.09] tracking-normal text-white"
                : "absolute top-2.25 left-0 w-13 text-center text-[2rem]/[1.09] tracking-normal text-black"
            }
          >
            {card.power}
          </span>
        ) : null}
      </div>
      <div
        ref={titleBox}
        className={`absolute top-68.25 left-10.75 h-20 w-34 text-center text-xl/[1.09] font-bold tracking-normal wrap-anywhere ${ready ? "text-[#333333]" : "text-w3-title"}`}
      >
        {props.title}
      </div>
    </div>
  );
}
