/// <reference types="@vitest/browser-playwright" />
import { createRef } from "react";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import { Disclosure, DisclosurePanel, DisclosureTrigger } from "../../src/ui/Disclosure.tsx";

test("the trigger names its panel, opens with Enter and Space, and takes a ref", async () => {
  const ref = createRef<HTMLButtonElement>();
  await render(
    <Disclosure>
      <DisclosureTrigger ref={ref}>Details</DisclosureTrigger>
      <DisclosurePanel>Inside</DisclosurePanel>
    </Disclosure>,
  );
  const button = page.getByRole("button", { name: "Details" });
  expect(ref.current).toBe(button.element());
  await expect.element(button).toHaveAttribute("aria-expanded", "false");
  await expect.element(page.getByText("Inside")).not.toBeInTheDocument();
  ref.current?.focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(button).toHaveAttribute("aria-expanded", "true");
  const panel = document.getElementById(button.element().getAttribute("aria-controls") ?? "");
  expect(panel?.textContent).toBe("Inside");
  await userEvent.keyboard(" ");
  await expect.element(button).toHaveAttribute("aria-expanded", "false");
  await expect.element(page.getByText("Inside")).not.toBeInTheDocument();
});
