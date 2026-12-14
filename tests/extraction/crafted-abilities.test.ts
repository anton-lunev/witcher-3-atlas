import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { readCraftedAbilities } from "../../tools/extract/crafted-abilities.ts";
import { corruptInput, tempDir } from "./helpers.ts";

function scripts(source: string, defaults = "") {
  const root = tempDir();
  const game = join(root, "content", "content0", "scripts", "game");
  mkdirSync(game, { recursive: true });
  writeFileSync(join(game, "gameParams.ws"), "default OIL_ABILITY_TAG = 'OilBonus';\n" + defaults);
  writeFileSync(join(game, "inventory.ws"), source);
  return { root };
}

test("only named arguments of actual calls count, including nested item lookups", () => {
  const game = scripts(
    [
      "native function AddItemCraftedAbility(id: SItemUniqueId, ability: name);",
      "// AddItemCraftedAbility(id, 'line');",
      "/* AddItemCraftedAbility(id, 'block'); */",
      'Log("say \\"AddItemCraftedAbility(id, \'text\')\\"");',
      "inv.AddItemCraftedAbility /* quest */ (find(ids[get(1, 2)], 'item'),",
      "   'quest // upgrade', true);",
      "AddItemCraftedAbility(id, theGame /* bonus */ . params . REPAIR);",
      "AddItemCraftedAbility(id, abilities[i]);",
      "AddItemCraftedAbility(id, roll, 'unrelated');",
      "AddItemCraftedAbility(item, theGame.params.GetRandomMasterworkArmorAbility(), true);",
      "AddItemCraftedAbility(item, theGame.params.GetRandomMagicalGlovesAbility(), true);",
    ].join("\r\n"),
    "// default REPAIR = 'unused';\ndefault REPAIR /* kit */ = 'repair';",
  );
  const { names, tags } = readCraftedAbilities(game);
  expect([...names]).toEqual(["quest // upgrade", "repair"]);
  expect([...tags]).toEqual(["OilBonus"]);
});

test.each([
  "AddItemCraftedAbility(id, 'prefix' + suffix);",
  "AddItemCraftedAbility(id, theGame.params.UNKNOWN);",
  "AddItemCraftedAbility(id, lookup('other'));",
  "AddItemCraftedAbility(id, theGame.params.GetOtherAbility());",
  "AddItemCraftedAbility(id, theGame.params.REPAIR + suffix);",
  "AddItemCraftedAbility(id, 'unfinished';",
  "AddItemCraftedAbility(id);",
])("reports an unreadable ability instead of publishing a partial table for %s", (call) => {
  const game = scripts(call);
  expect(corruptInput(() => readCraftedAbilities(game)).reason).toContain("AddItemCraftedAbility");
});

test.each(["default REPAIR = other;", "default REPAIR = 'a'; default REPAIR = 'b';"])(
  "rejects a nonliteral or ambiguous parameter: %s",
  (defaults) => {
    const game = scripts("AddItemCraftedAbility(id, theGame.params.REPAIR);", defaults);
    expect(corruptInput(() => readCraftedAbilities(game)).reason).toContain("REPAIR");
  },
);
