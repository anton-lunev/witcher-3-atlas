/// <reference types="@vitest/browser-playwright" />
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import { Button } from "../../src/components/ui/button.tsx";

const LABEL = "label";

test.each(["frame", "action", "guide", "toolbar", "header", "tile", "corner"] as const)(
  "a disabled %s button stays under the pointer for its title",
  async (variant) => {
    await render(
      <Button variant={variant} disabled title={LABEL}>
        {LABEL}
      </Button>,
    );
    const button = page.getByRole("button").element();
    const { x, y, width, height } = button.getBoundingClientRect();
    expect(document.elementFromPoint(x + width / 2, y + height / 2)).toBe(button);
  },
);

test("a focusable disabled button takes keyboard focus and says it is disabled", async () => {
  await render(
    <Button disabled focusableWhenDisabled>
      {LABEL}
    </Button>,
  );
  const held = page.getByRole("button").element();
  expect(held.getAttribute("aria-disabled")).toBe("true");
  await userEvent.tab();
  expect(held).toHaveFocus();
});
