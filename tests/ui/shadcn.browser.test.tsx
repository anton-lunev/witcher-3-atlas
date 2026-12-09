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
  const [count, setCount] = useState(0);
  const counter = `count ${count}`;
  return (
    <div>
      <Button onClick={() => setCount(count + 1)}>{counter}</Button>
      <Button onClick={() => setOpen(true)}>{OPEN}</Button>
      <Dialog open={open} onOpenChange={(next) => setOpen(next)}>
        <DialogContent showCloseButton={false}>
          <DialogTitle>{TITLE}</DialogTitle>
          <DialogDescription>{DESCRIPTION}</DialogDescription>
          <Button onClick={() => setOpen(false)}>{SHUT}</Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

test("a shadcn button reacts to a real click, compiled", async () => {
  await render(<Demo />);
  await page.getByRole("button", { name: "count 0" }).click();
  await expect.element(page.getByRole("button", { name: "count 1" })).toBeVisible();
  expect(Demo.toString()).toContain("$[");
  expect(Button.toString()).toContain("$[");
  expect(DialogContent.toString()).toContain("$[");
});

test("a shadcn dialog opens, closes on Escape and returns focus to its opener", async () => {
  await render(<Demo />);
  const opener = page.getByRole("button", { name: OPEN });
  await opener.click();
  await expect.element(page.getByRole("dialog", { name: TITLE })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(document.activeElement).toBe(opener.element());
});

test("the stylesheet is applied: buttons have the pointer cursor", async () => {
  await render(<Demo />);
  expect(getComputedStyle(page.getByRole("button", { name: OPEN }).element()).cursor).toBe(
    "pointer",
  );
});
