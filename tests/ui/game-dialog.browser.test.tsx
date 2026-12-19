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

test("a game dialog takes the focus and closes with Escape", async () => {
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
  expect(document.activeElement).toBe(dialog.element());
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
});

test("on a phone Escape first closes an entry's link waiting to be copied by hand, then the entry", async () => {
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
