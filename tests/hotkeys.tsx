// Hotkey helpers shared by the browser tests. Runs in the browser; imports no app code.
import { HotkeyManager, KeyStateTracker, useHotkeyRegistrations } from "@tanstack/react-hotkeys";
import { cleanup } from "vitest-browser-react";

/** Lists every registration as `name:on` or `name:off`, sorted, in a paragraph with the test ID `registrations`. */
export function Registrations() {
  const names = useHotkeyRegistrations().map(
    (registration) =>
      `${registration.options.meta?.name ?? "?"}:${registration.options.enabled === false ? "off" : "on"}`,
  );
  return <p data-testid="registrations">{names.toSorted().join(",")}</p>;
}

/** Unmounts what the test rendered, then resets the hotkey singletons; the first line of `afterEach`. */
export const resetHotkeys = async (): Promise<void> => {
  await cleanup();
  HotkeyManager.resetInstance();
  KeyStateTracker.resetInstance();
};
