import { useState } from "react";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import { DialogTitle } from "../../src/components/ui/dialog.tsx";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import type { CopyLinkState } from "../../src/state/useCopyLink.ts";
import { DIALOG_MESSAGE, DIALOG_TITLE } from "../../src/ui/classes.ts";
import { EntryDialogShell, GameDialog, GameDialogPanel } from "../../src/ui/GameDialog.tsx";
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
      <GameDialogPanel size="message" title={<h2 className={DIALOG_TITLE}>Title</h2>}>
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

test("a game dialog's content box adds nothing around its panel and stacks over the map (docs/ui.md §6.2)", async () => {
  await page.viewport(1440, 900);
  function Open() {
    const [open, setOpen] = useState(true);
    return (
      <GameDialog open={open} onOpenChange={setOpen} initialFocus="content">
        <GameDialogPanel
          size="message"
          title={<DialogTitle className={DIALOG_TITLE}>Title</DialogTitle>}
        >
          <p className={DIALOG_MESSAGE}>Some text</p>
        </GameDialogPanel>
      </GameDialog>
    );
  }
  await render(<Open />);
  const dialog = page.getByRole("dialog", { name: "Title" });
  await expect.element(dialog).toBeVisible();
  const content = getComputedStyle(dialog.element());
  expect([
    content.padding,
    content.borderRadius,
    content.backgroundColor,
    content.boxShadow,
    content.zIndex,
    content.animationName,
  ]).toEqual(["0px", "0px", "rgba(0, 0, 0, 0)", "none", "50", "none"]);
  expect(document.activeElement).toBe(dialog.element());
  const panel = dialog.element().firstElementChild!.getBoundingClientRect();
  expect(panel.width).toBe(720);
  expect(dialog.element().getBoundingClientRect().width).toBe(panel.width);
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
});

test("an entry dialog fills a phone, and Escape first closes a link waiting to be copied by hand", async () => {
  await i18nReady;
  await page.viewport(390, 844);
  function Entry() {
    const [open, setOpen] = useState(true);
    const [state, setState] = useState<CopyLinkState>({ _tag: "manual", url: "https://x.test/a" });
    if (!open) return null;
    return (
      <EntryDialogShell
        label="Entry"
        opener={undefined}
        initialFocus="content"
        copy={{ state, dismiss: () => setState({ _tag: "idle" }) }}
        width="xl"
        scroll="content"
        onClose={() => setOpen(false)}
      >
        <p>Body</p>
      </EntryDialogShell>
    );
  }
  await render(<Entry />);
  const dialog = page.getByRole("dialog", { name: "Entry" });
  await expect.element(dialog).toBeVisible();
  const box = dialog.element().getBoundingClientRect();
  expect([box.left, box.top, box.width, box.height]).toEqual([0, 0, 390, 844]);
  expect(getComputedStyle(dialog.element()).overflowY).toBe("auto");
  const link = dialog.getByRole("textbox", { name: en.share.manual });
  await expect.element(link).toHaveValue("https://x.test/a");
  dialog.element().focus();
  await userEvent.keyboard("{Escape}");
  await expect.element(link).not.toBeInTheDocument();
  await expect.element(dialog).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await page.viewport(1440, 900);
});
