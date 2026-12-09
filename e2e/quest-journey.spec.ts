import { test } from "@playwright/test";
import { questJourney } from "./quest-journey.ts";

test("search a quest, follow an objective indoors, reload, and go back", async ({ page }) => {
  await questJourney(page, {
    region: "fixture-land",
    quest: "A0000000-00000000-00000000-00000001",
    title: "The Fixture Errand",
    search: "fixture errand",
    indoor: "Find the strongbox in the vault.",
    entrance: { id: "fixture-land/Entrance/fixture_quest_vault_entrance", x: 145, y: -170 },
  });
});
