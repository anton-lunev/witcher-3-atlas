// What Fixture Land's quests hand over or put in the world (docs/data-sources.md, Quest givers):
// the items, a reward, and the thank-you scene quest 1's graph plays. The graph blocks that give
// are in tools/fixtures/quests.ts, beside the graphs they belong to.
import type { FixturePart } from "./build.ts";
import { xml } from "./encode.ts";
import { resource } from "./write-bundle.ts";
import { prop, writeResource } from "./write-resource.ts";

/** The scene quest 1's errand graph plays. */
export const THANKS_SCENE = "gameplay/quests/scenes/fixture_errand_thanks.w2scene";
/** A scene quests 1 and 2 both play, whose scripts hand Geralt a bell and give the miller a rope. */
export const SHARED_SCENE = "gameplay/quests/scenes/fixture_shared_thanks.w2scene";
/** The reward the scene's script gives: a medal quest 1's graph also hands over. */
export const THANKS_REWARD = "fixture_thanks_reward";

const item = (name: string, category: string, key: string) =>
  `\t<item name="${name}" category="${category}" localisation_key_name="${key}" />`;

const ITEMS_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml><definitions><items>",
  item("Fixture Towel", "pants", "item_name_fixture_towel"),
  item("Fixture Ring", "junk", "item_name_fixture_ring"),
  item("Fixture Lantern", "misc", "item_name_fixture_lantern"),
  item("Fixture Notice", "misc", "item_name_fixture_notice"),
  item("Fixture Medal", "junk", "item_name_fixture_medal"),
  item("Fixture Cup", "junk", "item_name_fixture_cup"),
  item("Fixture Pebble", "junk", "item_name_fixture_pebble"),
  item("Fixture Bell", "junk", "item_name_fixture_bell"),
  item("Fixture Rope", "junk", "item_name_fixture_rope"),
  item("Fixture Trinket", "junk", "item_name_fixture_trinket"),
  "</items></definitions></redxml>",
]);

// An NPC's weapon a quest still hands to Geralt: never "not given".
const NPC_WEAPONS_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml><definitions><items>",
  item("Fixture Spear", "spear2h", "item_name_fixture_spear"),
  item("Fixture Club", "blunt1h", "item_name_fixture_club"),
  "</items></definitions></redxml>",
]);

const REWARDS_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml>",
  `\t<reward name="${THANKS_REWARD}" level="1" experience="5" gold="0" achievement="0" script="">`,
  '\t\t<items><item name="Fixture Medal" amount="1" /></items>',
  "\t</reward>",
  "</redxml>",
]);

// A section with a look-at, the ring's reward event, and a script that gives the medal's reward.
const thanksScene = writeResource({
  chunks: [
    { className: "CStoryScene", properties: [] },
    {
      className: "CStorySceneSection",
      parent: 0,
      properties: [],
      sceneEvents: [
        {
          className: "CStorySceneEventLookAt",
          properties: [prop("actor", "CName", "FIXTURE_MILLER")],
        },
        {
          className: "CStorySceneEventReward",
          properties: [prop("itemName", "CName", "Fixture Ring")],
        },
      ],
    },
    {
      className: "CStorySceneScript",
      parent: 0,
      properties: [prop("functionName", "CName", "GiveRewardToPlayer")],
      tailProperties: [prop("rewardName", "CName", THANKS_REWARD)],
    },
  ],
});

const npcScript = (npc: string, item: string) => ({
  className: "CStorySceneScript",
  parent: 0,
  properties: [prop("functionName", "CName", "AddItemOnNPC_S")],
  tailProperties: [prop("npc", "CName", npc), prop("item_name", "CName", item)],
});

const sharedScene = writeResource({
  chunks: [
    { className: "CStoryScene", properties: [] },
    npcScript("PLAYER", "Fixture Bell"),
    npcScript("FIXTURE_MILLER", "Fixture Rope"),
  ],
});

export const questGiversPart: FixturePart = {
  resources: [
    resource("gameplay/items/def_item_fixture_givers.xml", ITEMS_XML),
    resource("dlc/fixturegivers/data/gameplay/items/def_item_npcweapons.xml", NPC_WEAPONS_XML),
    resource("dlc/fixturegivers/data/gameplay/rewards/rewards.xml", REWARDS_XML),
    resource(THANKS_SCENE, thanksScene),
    resource(SHARED_SCENE, sharedScene),
  ],
  textures: [],
  strings: [
    { id: 9000780, text: "Fixture Towel", key: "item_name_fixture_towel" },
    { id: 9000781, text: "Fixture Ring", key: "item_name_fixture_ring" },
    { id: 9000782, text: "Fixture Lantern", key: "item_name_fixture_lantern" },
    { id: 9000783, text: "Fixture Notice", key: "item_name_fixture_notice" },
    { id: 9000784, text: "Fixture Medal", key: "item_name_fixture_medal" },
    { id: 9000785, text: "Fixture Spear", key: "item_name_fixture_spear" },
    { id: 9000786, text: "Fixture Cup", key: "item_name_fixture_cup" },
    { id: 9000787, text: "Fixture Pebble", key: "item_name_fixture_pebble" },
    { id: 9000788, text: "Fixture Bell", key: "item_name_fixture_bell" },
    { id: 9000789, text: "Fixture Rope", key: "item_name_fixture_rope" },
    { id: 9000790, text: "Fixture Trinket", key: "item_name_fixture_trinket" },
    { id: 9000791, text: "Fixture Club", key: "item_name_fixture_club" },
  ],
};
