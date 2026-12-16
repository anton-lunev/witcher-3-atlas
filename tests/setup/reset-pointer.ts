/// <reference types="@vitest/browser-playwright" />
import { beforeEach } from "vitest";
import { cdp } from "vitest/browser";

// Chromium keeps the pointer across tests and iframe replacements, even over a newly mounted hub.
beforeEach(async () => {
  await cdp().send("Input.dispatchMouseEvent", { type: "mouseMoved", x: -1, y: -1 });
});
