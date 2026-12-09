import { expect, test } from "vitest";

test("the bridge registers its three tools with a browser agent, and snapshot answers with a list", async () => {
  const tools = new Map<string, { execute: (input: object) => unknown }>();
  Object.assign(document, {
    modelContext: {
      registerTool: async (tool: { name: string; execute: (input: object) => unknown }) => {
        tools.set(tool.name, tool);
      },
    },
  });
  // Imported after the mock: the module registers the tools as it loads.
  await import("../../src/agent.ts");
  expect([...tools.keys()].toSorted()).toEqual(["act", "query", "snapshot"]);
  expect(await tools.get("snapshot")?.execute({})).toBeInstanceOf(Array);
});
