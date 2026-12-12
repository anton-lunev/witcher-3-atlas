import { useState } from "react";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import { Button } from "../../src/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../../src/components/ui/dialog.tsx";

const OPEN = "open";
const SHUT = "shut";
const TITLE = "Floor";
const DESCRIPTION = "A dialog under test";

function Demo() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button onClick={() => setOpen(true)}>{OPEN}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false}>
          <DialogTitle>{TITLE}</DialogTitle>
          <DialogDescription>{DESCRIPTION}</DialogDescription>
          <Button onClick={() => setOpen(false)}>{SHUT}</Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

test("a shadcn dialog opens, closes on Escape and returns focus to its opener", async () => {
  await render(<Demo />);
  const opener = page.getByRole("button", { name: OPEN });
  expect(getComputedStyle(opener.element()).cursor).toBe("pointer");
  await opener.click();
  await expect.element(page.getByRole("dialog", { name: TITLE })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(document.activeElement).toBe(opener.element());
});
