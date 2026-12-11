// The quest rewards' items (docs/data-sources.md, Item catalogue): the `<reward>` definitions of
// `gameplay/rewards/*.xml`, whose names a quest graph's `CQuestRewardBlock` gives.
import type { Game } from "./game.ts";
import { type XmlElement, parseXml } from "./xml.ts";

/** The reward definition files: the base game's and each add-on's. */
export const REWARDS_FOLDER = /^(?:dlc\/[^/]+\/data\/)?gameplay\/rewards\/[^/]+\.xml$/;

const rewardsIn = (element: XmlElement): ReadonlyArray<XmlElement> =>
  element.name === "reward" ? [element] : element.children.flatMap(rewardsIn);

/**
 * The item names each reward gives, by reward name: every `<reward name>` of the files of
 * `REWARDS_FOLDER` with its `<items><item name>`, the base game's files first, then the add-ons',
 * each group in path order; a reward defined again in a later file takes the later definition.
 * A reward that gives no item is left out.
 */
export function readRewardItems(game: Game): ReadonlyMap<string, ReadonlyArray<string>> {
  const files = game
    .list(".xml")
    .map((resource) => resource.entry.path)
    .filter((path) => REWARDS_FOLDER.test(path))
    .toSorted((one, other) => {
      const addOn = Number(one.startsWith("dlc/")) - Number(other.startsWith("dlc/"));
      return addOn !== 0 ? addOn : one < other ? -1 : one > other ? 1 : 0;
    });
  const rewards = new Map<string, ReadonlyArray<string>>();
  for (const path of files) {
    for (const reward of rewardsIn(parseXml(game.read(path), path))) {
      const name = reward.attributes.get("name") ?? "";
      if (name === "") continue;
      const items = reward.children
        .filter((child) => child.name === "items")
        .flatMap((list) => list.children.filter((child) => child.name === "item"))
        .flatMap((item) => item.attributes.get("name") || []);
      if (items.length === 0) rewards.delete(name);
      else rewards.set(name, [...new Set(items)]);
    }
  }
  return rewards;
}
