import { HotkeyManager, KeyStateTracker, useHotkeyRegistrations } from "@tanstack/react-hotkeys";
import { cleanup } from "vitest-browser-react";

export function Registrations() {
  const names = useHotkeyRegistrations().map(
    ({ options: { meta, enabled } }) => `${meta?.name ?? "?"}:${enabled === false ? "off" : "on"}`,
  );
  return <p data-testid="registrations">{names.toSorted().join(",")}</p>;
}

export const resetHotkeys = async (): Promise<void> => {
  await cleanup();
  HotkeyManager.resetInstance();
  KeyStateTracker.resetInstance();
};
