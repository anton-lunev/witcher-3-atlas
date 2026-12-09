/// <reference types="@vitest/browser-playwright" />
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/i18n/i18n.ts";
import "../../src/index.css";
import { FeatureCard } from "../../src/ui/FeatureCard.tsx";
import { GameUiContext } from "../../src/ui/gameUi.tsx";
import { PIXEL } from "../browser.ts";

test("the title band keeps its art height and spans the panel with a small inset (section 6.8)", async () => {
  await page.viewport(1920, 1080);
  // tooltipDelimiter as `symbolImages` gives it: 615.25 x 42.9 px drawn in a 616 x 43 px image.
  const symbols = new Map([["tooltipDelimiter", { src: PIXEL, width: 616, height: 43 }]]);
  await render(
    <GameUiContext value={symbols}>
      <FeatureCard title="Novigrad" onOpen={undefined} onClose={() => {}} />
    </GameUiContext>,
  );
  const band = document.querySelector("img");
  const holder = band?.parentElement?.parentElement;
  if (band === null || holder === null || holder === undefined) throw new Error("no band");
  const box = band.getBoundingClientRect();
  const inside = holder.getBoundingClientRect();
  expect([box.height, box.width, box.left - inside.left]).toEqual([43, inside.width - 3, 2]);
});
