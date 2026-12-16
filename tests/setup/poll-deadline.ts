import { aroundEach, expect, TestRunner } from "vitest";

const now = performance.now.bind(performance);
let deadline: number | undefined;

// Vitest times each hook separately. With stack order these run last before the test body and
// first after it, including on retries. Hooks keep their own poll settings.
aroundEach(async (run, { task }, suite) => {
  if (task.concurrent || task.timeout <= 0 || !Number.isFinite(task.timeout)) return run();
  const hooks = TestRunner.getSuiteHooks(suite);
  hooks.beforeEach.push(() => {
    deadline = now() + task.timeout;
  });
  hooks.afterEach.push(() => {
    deadline = undefined;
  });
  try {
    await run();
  } finally {
    hooks.beforeEach.pop();
    hooks.afterEach.pop();
    deadline = undefined;
  }
});

const poll = expect.poll;
expect.poll = (actual, options) => {
  if (deadline === undefined) return poll(actual, options);
  // Leave time for the assertion's error before Vitest reports a generic test timeout.
  const remaining = Math.floor(deadline - now());
  if (options?.timeout !== undefined && options.timeout < remaining) return poll(actual, options);
  return poll(actual, { ...options, timeout: Math.max(1, remaining - 250) });
};
