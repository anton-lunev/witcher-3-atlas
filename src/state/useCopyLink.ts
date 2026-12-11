import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { RegionId } from "../data/schema.ts";
import { parseRegionSearch, type RegionSearch } from "./url.ts";

export type CopyLinkState =
  | { readonly _tag: "idle" }
  // Counted, so a second copy announces again (docs/ui.md section 6.27).
  | { readonly _tag: "copied"; readonly count: number }
  | { readonly _tag: "manual"; readonly url: string };

// docs/ui.md section 6.27.
const SHOWN_MS = 2500;

// The link to a view of this region: the page's origin and the router's href, never a fixed host.
export function useShareUrl(region: RegionId): (search: Partial<RegionSearch>) => string {
  const router = useRouter();
  return (search) => {
    const { href } = router.buildLocation({
      to: "/$region",
      params: { region },
      search: parseRegionSearch(search),
    });
    return `${location.origin}${router.history.createHref(href)}`;
  };
}

async function writeClipboard(url: string): Promise<boolean> {
  // Absent outside a secure context, so the field is the only way there.
  if (!("clipboard" in navigator)) return false;
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    return false;
  }
}

export function useCopyLink(region: RegionId): {
  readonly state: CopyLinkState;
  readonly copy: (search: Partial<RegionSearch>) => void;
  readonly dismiss: () => void;
} {
  const shareUrl = useShareUrl(region);
  const [state, setState] = useState<CopyLinkState>({ _tag: "idle" });
  const opener = useRef<HTMLElement | null>(null);
  const copied = state._tag === "copied" ? state.count : undefined;
  useEffect(() => {
    if (copied === undefined) return;
    const timer = setTimeout(() => setState({ _tag: "idle" }), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  return {
    state,
    copy: (search) => {
      const url = shareUrl(search);
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      void writeClipboard(url).then((written) =>
        setState((last) =>
          written
            ? { _tag: "copied", count: last._tag === "copied" ? last.count + 1 : 1 }
            : { _tag: "manual", url },
        ),
      );
    },
    dismiss: () => {
      setState({ _tag: "idle" });
      opener.current?.focus();
      opener.current = null;
    },
  };
}
