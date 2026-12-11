import type { TFunction } from "i18next";
import { plainGameText, textOf } from "../data/names.ts";
import type {
  EffectKind,
  HealthType,
  ResistanceType,
  StringId,
  StringsFile,
  TraitLabels,
} from "../data/schema.ts";

export const RESISTANCE_NAME = {
  Physical: "monster.resistance.Physical",
  Slashing: "monster.resistance.Slashing",
  Piercing: "monster.resistance.Piercing",
  Bludgeoning: "monster.resistance.Bludgeoning",
  Rending: "monster.resistance.Rending",
  Elemental: "monster.resistance.Elemental",
  Fire: "monster.resistance.Fire",
  Frost: "monster.resistance.Frost",
  Poison: "monster.resistance.Poison",
  Bleeding: "monster.resistance.Bleeding",
  Burning: "monster.resistance.Burning",
  Force: "monster.resistance.Force",
  Shock: "monster.resistance.Shock",
  Will: "monster.resistance.Will",
} as const satisfies Record<ResistanceType, string>;

export const EFFECT_NAME = {
  Knockdown: "monster.effect.Knockdown",
  HeavyKnockdown: "monster.effect.HeavyKnockdown",
  Stagger: "monster.effect.Stagger",
  LongStagger: "monster.effect.LongStagger",
  Burning: "monster.effect.Burning",
  Frozen: "monster.effect.Frozen",
  SlowdownFrost: "monster.effect.SlowdownFrost",
  Slowdown: "monster.effect.Slowdown",
  Poison: "monster.effect.Poison",
  PoisonCritical: "monster.effect.PoisonCritical",
  Bleeding: "monster.effect.Bleeding",
  Confusion: "monster.effect.Confusion",
  Hypnotized: "monster.effect.Hypnotized",
  AxiiGuardMe: "monster.effect.AxiiGuardMe",
  Blindness: "monster.effect.Blindness",
  Paralyzed: "monster.effect.Paralyzed",
  Immobilized: "monster.effect.Immobilized",
} as const satisfies Record<EffectKind, string>;

export const HEALTH_NAME = {
  Vitality: "monster.health.Vitality",
  Essence: "monster.health.Essence",
} as const satisfies Record<HealthType, string>;

export interface TraitNames {
  readonly resistance: (type: ResistanceType) => string;
  readonly effect: (effect: EffectKind) => string;
  readonly health: (type: HealthType) => string;
}

// The locale's game string where the extract found one, else the page's own words.
export function traitNames(
  labels: TraitLabels | undefined,
  strings: StringsFile | undefined,
  t: TFunction,
): TraitNames {
  const game = (id: StringId | undefined) => {
    const text = textOf(strings, id);
    return text === undefined ? undefined : plainGameText(text);
  };
  return {
    resistance: (type) =>
      game(labels?.resistances.find((each) => each.type === type)?.nameStringId) ??
      t(RESISTANCE_NAME[type]),
    effect: (effect) =>
      game(labels?.effects.find((each) => each.effect === effect)?.nameStringId) ??
      t(EFFECT_NAME[effect]),
    health: (type) =>
      game(labels?.health.find((each) => each.type === type)?.nameStringId) ?? t(HEALTH_NAME[type]),
  };
}
