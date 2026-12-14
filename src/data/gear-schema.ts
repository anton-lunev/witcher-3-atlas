import { Schema } from "effect";

// Apart from gear.ts, so the startup chunk that decodes the item file leaves out the gear maths.
export const armorClasses = ["light", "medium", "heavy"] as const;
const Range = Schema.Struct({ min: Schema.Finite, max: Schema.Finite });
export type StatRange = typeof Range.Type;
const Growth = Schema.Struct({ base: Range, perLevel: Range });
const Scale = Schema.Struct({
  where: Schema.Literals(["range", "everywhere", "merchants"]),
  levelMin: Schema.optionalKey(Schema.Int),
  levelMax: Schema.optionalKey(Schema.Int),
  levelBonus: Schema.Int,
  ...Growth.fields,
  otherDamage: Schema.optionalKey(Growth),
});
const Definition = Schema.Struct({
  stat: Schema.Literals(["SlashingDamage", "SilverDamage", "armor", "attack_power"]),
  piece: Schema.optionalKey(Schema.Literals(["gloves", "pants", "boots"])),
  fixed: Schema.optionalKey(Range),
  autogen: Schema.optionalKey(Scale),
  otherDamage: Schema.optionalKey(Range),
  ep1: Schema.optionalKey(Schema.Literal(true)),
  sabre: Schema.optionalKey(Schema.Literal(true)),
  quality: Schema.optionalKey(Schema.Int),
});
export const GearFacts = Schema.Struct({
  ...Definition.fields,
  class: Schema.optionalKey(Schema.Literals(armorClasses)),
  variants: Schema.optionalKey(Schema.Array(Definition)),
});
export type GearFacts = typeof GearFacts.Type;
export type Growth = typeof Growth.Type;
export type Scale = typeof Scale.Type;
export type Definition = typeof Definition.Type;
