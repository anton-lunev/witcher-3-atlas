// An English bestiary name, tag, then GUID supply URL words in that order.
// New builds can add collisions or rename entries but must preserve every published address.
import { oracleProperty } from "@tanstack/oracles";
import fc from "fast-check";
import { computedBestiaryKeys } from "../../src/seo/entity-keys.ts";
import { assignSlugs, aliasesOf } from "../../src/seo/slugs.ts";
import { parseRegionSearch } from "../../src/state/url.ts";
import { bestiary, monsterStrings, WOLF, DROWNER } from "../monsters/data.ts";
import { campaign, observation } from "./observation.ts";

const authority = "docs/ui.md §6.30 and the SEO plan §5";
const suffix = fc.integer({ min: 1, max: 9999 });
const wolf = bestiary.entries[0]!;
const other = bestiary.entries[1]!;

oracleProperty({
  id: "slugs.words",
  owns: ["src/seo/entity-keys.ts#computedBestiaryKeys", "src/seo/slugs.ts#slugOf"],
  law: {
    statement:
      "The first usable source wins, even when a nonempty English name contains no URL words.",
    authority,
    limits: "Fixture English names, punctuation, accents, Cyrillic and blank tags.",
  },
  histories: {
    ...campaign,
    arbitrary: fc.record({
      name: fc.constantFrom("WólF’s Den", "☾", "Жук", "", "!!!"),
      tag: fc.boolean(),
      n: suffix,
    }),
    states: ["name", "tag", "guid"],
    constructed: [
      { name: "accent", enters: ["name"], build: (h) => ({ ...h, name: "WólF’s Den" }) },
      { name: "no words", enters: ["tag"], build: (h) => ({ ...h, name: "Жук", tag: true }) },
      { name: "no tag", enters: ["guid"], build: (h) => ({ ...h, name: "☾", tag: false }) },
    ],
  },
  resolve: (h) => h,
  reached: ({ name, tag }) => [name === "WólF’s Den" ? "name" : tag ? "tag" : "guid"],
  // Only the constructed Latin phrase has words. The generated tag always has a unique number.
  model: ({ name, tag, n }) =>
    "bestiary/" + (name === "WólF’s Den" ? "wolfs-den" : tag ? "beast-" + n : WOLF.toLowerCase()),
  driver: ({ name, tag, n }, observe) => {
    const entries = [{ ...wolf, tag: tag ? "Beast_" + n : "☾" }];
    const strings = { ...monsterStrings.strings, [wolf.nameStringId!]: name };
    observe(
      "words",
      computedBestiaryKeys({ ...bestiary, entries }, { ...monsterStrings, strings }).byId.get(
        wolf.id,
      ),
    );
  },
  ...observation("words", "no words", "skip the tag", "bestiary/" + WOLF.toLowerCase()),
});

oracleProperty({
  id: "slugs.reverse",
  owns: ["src/seo/entity-keys.ts#computedBestiaryKeys", "src/seo/slugs.ts#assignSlugs"],
  law: {
    statement:
      "With no published book, equal names give the short address to the lowest GUID. Both addresses resolve independently of input order.",
    authority,
    limits: "Two distinct fixture GUIDs sharing one name.",
  },
  histories: {
    ...campaign,
    arbitrary: fc.record({ reverse: fc.boolean(), n: suffix }),
    states: ["descending"],
    constructed: [
      { name: "higher first", enters: ["descending"], build: (h) => ({ ...h, reverse: true }) },
    ],
  },
  resolve: (h) => h,
  reached: (h) => (h.reverse ? ["descending"] : []),
  model: ({ n }) => {
    const short = "bestiary/wolf-" + n;
    return [
      [short, WOLF],
      [short + "-" + DROWNER.toLowerCase(), DROWNER],
    ];
  },
  driver: ({ reverse, n }, observe) => {
    const pair = [wolf, { ...wolf, id: other.id }];
    const entries = reverse ? pair.toReversed() : pair;
    const strings = { ...monsterStrings.strings, [wolf.nameStringId!]: "Wolf " + n };
    const { byId, byKey } = computedBestiaryKeys(
      { ...bestiary, entries },
      { ...monsterStrings, strings },
    );
    observe(
      "reverse",
      [WOLF, DROWNER].map((id) => {
        const key = parseRegionSearch({ entity: byId.get(id) }).entity;
        return [key, key === undefined ? undefined : byKey.get(key)];
      }),
    );
  },
  ...observation("reverse", "higher first", "collision erased the first entry", []),
});

oracleProperty({
  id: "slugs.published",
  owns: ["src/seo/slugs.ts#assignSlugs", "src/seo/slugs.ts#aliasesOf"],
  law: {
    statement:
      "A published address keeps its owner through a lower-ID collision, retirement, return and renames. Earlier names redirect to the current entry.",
    authority,
    limits:
      "One incumbent, one newcomer and an optional reserved suffix. Up to five renames and a return to the first name.",
  },
  histories: {
    ...campaign,
    arbitrary: fc.record({
      n: suffix,
      retire: fc.boolean(),
      reserved: fc.boolean(),
      renames: fc.integer({ min: 0, max: 5 }),
    }),
    states: ["retired", "live", "suffix collision"],
    constructed: [
      { name: "gone", enters: ["retired"], build: (h) => ({ ...h, retire: true, renames: 2 }) },
      { name: "present", enters: ["live"], build: (h) => ({ ...h, retire: false, renames: 0 }) },
      {
        name: "reserved",
        enters: ["suffix collision"],
        build: (h) => ({ ...h, reserved: true, renames: 1 }),
      },
    ],
  },
  // The incumbent owns the whole sequence of names. Only the newcomer needs a suffix.
  resolve: ({ n, retire, renames, reserved }) => {
    const names = Array.from({ length: renames + 1 }, (_, i) => "wolf-" + (n + i));
    if (renames > 0) names.push(names[0]!);
    return { retire, names, reserved };
  },
  reached: (h) => [h.retire ? "retired" : "live", ...(h.reserved ? ["suffix collision"] : [])],
  model: ({ names, reserved }) =>
    names.map((name, i) => [
      name,
      names[0] + "-" + WOLF.toLowerCase() + (reserved ? "-x" : ""),
      names
        .slice(0, i)
        .filter((old) => old !== name)
        .toSorted()
        .map((old) => [old, name]),
    ]),
  driver: ({ retire, names, reserved }, observe) => {
    const newcomer = { id: WOLF, name: names[0]! };
    const third = { id: "BE570000-00000000-00000000-00000003", name: names[0] + "-" + WOLF };
    let book = assignSlugs([{ id: DROWNER, name: names[0]! }, ...(reserved ? [third] : [])]);
    if (retire) book = assignSlugs([newcomer], book);
    observe(
      "builds",
      names.map((name) => {
        book = assignSlugs([newcomer, { id: DROWNER, name }], book);
        const current = new Map([WOLF, DROWNER].map((id) => [id, book[id]!.slug]));
        return [current.get(DROWNER), current.get(WOLF), [...aliasesOf(book, current)]];
      }),
    );
  },
  ...observation("builds", "gone", "newcomer takes the published short link", [
    [undefined, "wolf-1", []],
  ]),
});
