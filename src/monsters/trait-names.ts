import type { EffectKind, HealthType, ResistanceType } from "../data/schema.ts";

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
