import { beforeEach, expect } from "vitest";

// expect.element waits until the test's own timeout, but expect.poll gave up after 1 s: a speed
// check that only the timing project means to make (docs/performance.md, Test speed).
let deadline = Number.POSITIVE_INFINITY;
beforeEach(({ task }) => {
  deadline = performance.now() + task.timeout;
});
const poll = expect.poll;
// A poll ends just before the test would, so a state that never comes fails with its own message.
expect.poll = (actual, options) =>
  poll(actual, {
    ...options,
    timeout: options?.timeout ?? Math.max(1_000, deadline - performance.now() - 250),
  });
