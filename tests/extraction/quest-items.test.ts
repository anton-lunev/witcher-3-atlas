import { expect, test } from "vitest";
import { readQuestItems } from "../../tools/extract/quest-items.ts";
import { prop, writeResource } from "../../tools/fixtures/write-resource.ts";
import { gameWith } from "./helpers.ts";

const guid = (n: number) => `A0000000-00000000-00000000-0000000${n}`;
const journal = (n: number, baseName: string, folder: string) => ({
  guid: guid(n),
  baseName,
  depotPath: `quests/${folder}/${baseName}.journal`,
});
const journals = [
  journal(1, "q501_alpha", "alpha"),
  journal(2, "q502_beta", "beta"),
  journal(3, "q503_one", "one"),
  journal(4, "q503_two", "two"),
];

// A graph that names no quest, holding one reward block.
const graphWith = (reward: string) =>
  writeResource({
    chunks: [
      { className: "CQuestPhase", properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })] },
      { className: "CQuestGraph", parent: 0, properties: [] },
      {
        className: "CQuestRewardBlock",
        parent: 1,
        properties: [prop("rewardName", "CName", reward)],
      },
    ],
  });

const game = gameWith({
  "gameplay/misc/free.w2phase": graphWith("q501_gift"),
  "quests/q502_beta/rewards.w2phase": graphWith("plain_gift"),
  "gameplay/misc/two.w2phase": graphWith("q503_gift"),
  "gameplay/misc/xp.w2phase": graphWith("xp_only"),
});

const rewardsOf = (rewardItems: ReadonlyMap<string, ReadonlyArray<string>>) =>
  readQuestItems(game, [], journals, rewardItems).rewards;

test("a reward block outside every quest's graph belongs to the one quest whose code its name starts with", () => {
  expect(rewardsOf(new Map([["q501_gift", ["Gift A"]]])).get("Gift A")).toEqual(new Set([guid(1)]));
});

test("else to the one quest whose code a folder of its file starts with", () => {
  expect(rewardsOf(new Map([["plain_gift", ["Gift B"]]])).get("Gift B")).toEqual(
    new Set([guid(2)]),
  );
});

test("a code two quests share, a reward with no item and a reward of no quest give nothing", () => {
  const rewards = rewardsOf(new Map([["q503_gift", ["Gift C"]]]));
  expect(rewards.size).toBe(0);
  expect(rewardsOf(new Map()).size).toBe(0);
});
