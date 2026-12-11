import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import { DIALOG_MESSAGE, DIALOG_TITLE } from "../../src/ui/classes.ts";
import { GameDialogPanel } from "../../src/ui/GameDialog.tsx";
import { GameUiContext } from "../../src/ui/gameUi.tsx";
import { gameSymbols } from "../browser.ts";

const HEADER = gameSymbols({ dialogHeader: [512, 64] });

/** Where an element's last line has its baseline: an empty inline block sits on it. */
function baseline(element: Element): number {
  const mark = document.createElement("span");
  mark.style.display = "inline-block";
  element.append(mark);
  const top = mark.getBoundingClientRect().top;
  mark.remove();
  return top;
}

test("the dialog draws no frame around its title and puts title and message where overlay 400 puts them, from the frame's top (section 6.10)", async () => {
  await render(
    <GameUiContext value={HEADER}>
      <GameDialogPanel className="w-[600px]" title={<h2 className={DIALOG_TITLE}>Title</h2>}>
        <p className={DIALOG_MESSAGE}>Some text</p>
      </GameDialogPanel>
    </GameUiContext>,
  );
  await document.fonts.ready;
  const frame = document.querySelector(".w3-frame-dialog");
  const title = page.getByRole("heading").element();
  const message = page.getByText("Some text").element();
  if (frame === null) throw new Error("no frame");
  // dialogHeader is loaded and not drawn (owner feedback: no second-level frame).
  expect(document.querySelector("img")).toBeNull();
  const box = frame.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(title);
  const [line] = range.getClientRects();
  expect(Math.abs((line!.left + line!.right) / 2 - (box.left + box.right) / 2)).toBeLessThanOrEqual(
    0.5,
  );
  // The game's 40.76 and 100.06 px from the frame's top; the line leading puts the message 60 px lower.
  expect(Math.abs(baseline(title) - box.top - 40.76)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(baseline(message) - baseline(title) - 60)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(baseline(message) - box.top - 100.06)).toBeLessThanOrEqual(1);
  expect(getComputedStyle(message).lineHeight).toBe("28px");
});
