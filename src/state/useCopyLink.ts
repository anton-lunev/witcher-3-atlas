import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { RegionId } from "../data/schema.ts";
import { buildShared } from "../seo/site-rewrite.ts";
import { parseRegionSearch, type RegionSearch } from "./url.ts";

export type CopyLinkState =
  | { readonly _tag: "idle" }
  // Counted, so a second copy announces again (docs/ui.md section 6.27).
  | { readonly _tag: "copied"; readonly count: number }
  | { readonly _tag: "manual"; readonly url: string };

// How long "Link copied" shows (docs/ui.md section 6.27); an object, so a test can shorten it.
export const COPY_TIMING = { shownMs: 2500 };

// The link to a view of this region: the page's origin and the router's href, never a fixed host.
export function useShareUrl(region: RegionId): (search: Partial<RegionSearch>) => string {
  const router = useRouter();
  return (search) => {
    // The public address: the language's and an open entry's own (src/seo/site-rewrite.ts).
    const { publicHref } = buildShared(() =>
      router.buildLocation({
        to: "/$region",
        params: { region },
        search: parseRegionSearch(search),
      }),
    );
    return `${location.origin}${router.history.createHref(publicHref)}`;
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
  // The opener comes from the click: Safari does not focus a clicked button.
  readonly copy: (search: Partial<RegionSearch>, opener: HTMLElement) => void;
  readonly dismiss: () => void;
} {
  const shareUrl = useShareUrl(region);
  const [state, setState] = useState<CopyLinkState>({ _tag: "idle" });
  const opener = useRef<HTMLElement | null>(null);
  const copied = state._tag === "copied" ? state.count : undefined;
  useEffect(() => {
    if (copied === undefined) return;
    const timer = setTimeout(() => setState({ _tag: "idle" }), COPY_TIMING.shownMs);
    return () => clearTimeout(timer);
  }, [copied]);
  return {
    state,
    copy: (search, from) => {
      const url = shareUrl(search);
      opener.current = from;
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
