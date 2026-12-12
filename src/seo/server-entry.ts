import { isDismissKey } from "../shortcuts/escape.ts";
// The entry dialog an entry's page carries outside the app's root (src/seo/page-html.ts): the same
// component's markup, shown until the app's own dialog renders over it.
export const SERVER_ENTRY_ID = "atlas-entry";

export function releaseServerEntry(): void {
  document.getElementById(SERVER_ENTRY_ID)?.remove();
}

// Until then its × and Escape close it as the app's dialog would; its other controls wait.
export function bindServerEntry(close: () => void): void {
  const node = document.getElementById(SERVER_ENTRY_ID);
  if (node === null) return;
  const done = () => {
    releaseServerEntry();
    document.removeEventListener("keydown", onKey);
    close();
  };
  const onKey = (event: KeyboardEvent) => {
    if (isDismissKey(event) && node.isConnected) done();
  };
  node.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('button:has(> svg.lucide-x), [data-slot="dialog-backdrop"]')) done();
  });
  document.addEventListener("keydown", onKey);
}
