import { useLayoutEffect, useRef } from "react";

// A list may keep its rows across map changes, but a press must use the latest route and sheet.
export function usePanelAction<Args extends unknown[]>(action: (...args: Args) => void) {
  const latest = useRef(action);
  useLayoutEffect(() => {
    latest.current = action;
  }, [action]);
  return (...args: Args) => latest.current(...args);
}
