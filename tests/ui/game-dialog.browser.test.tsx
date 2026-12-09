import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import { DIALOG_MESSAGE, DIALOG_TITLE } from "../../src/ui/classes.ts";
import { GameDialogPanel } from "../../src/ui/GameDialog.tsx";
import { GameUiContext } from "../../src/ui/gameUi.tsx";

const HEADER = new Map([
  ["dialogHeader", { src: "data:image/gif;base64,R0lGODlhAQABAAAAACw=", width: 512, height: 64 }],
]);

/** Where an element's last line has its baseline: an empty inline block sits on it. */
function baseline(element: Element): number {
  const mark = document.createElement("span");
  mark.style.display = "inline-block";
  element.append(mark);
  const top = mark.getBoundingClientRect().top;
  mark.remove();
  return top;
}

test("the dialog puts its header, title and message where overlay 400 puts them, from the frame's top (section 6.10)", async () => {
  await render(
    <GameUiContext value={HEADER}>
      <GameDialogPanel className="w-[600px]" title={<h2 className={DIALOG_TITLE}>Title</h2>}>
        <p className={DIALOG_MESSAGE}>Some text</p>
      </GameDialogPanel>
    </GameUiContext>,
  );
  await document.fonts.ready;
  const frame = document.querySelector(".w3-frame-dialog");
  const header = document.querySelector("img");
  const title = page.getByRole("heading").element();
  const message = page.getByText("Some text").element();
  if (frame === null || header === null) throw new Error("no frame or header");
  const top = frame.getBoundingClientRect().top;
  // The header 2.1 px above the frame; each baseline at the field's y + 2 px gutter + 18100 / 20480
  // × 24; within 0.05 px, as Chromium lays out in 1/64 px.
  expect([
    header.getBoundingClientRect().top - top,
    baseline(title) - top,
    baseline(message) - top,
  ]).toEqual([expect.closeTo(-2.1, 1), expect.closeTo(40.76, 1), expect.closeTo(100.06, 1)]);
  expect(getComputedStyle(message).lineHeight).toBe("28.18px");
});
