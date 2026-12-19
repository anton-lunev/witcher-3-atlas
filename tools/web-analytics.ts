import type { Plugin } from "vite";

// Cloudflare Web Analytics' manual snippet (docs/stack.md, Hosting).
export const BEACON_SRC = "https://static.cloudflareinsights.com/beacon.min.js";

export const TOKEN_VARIABLE = "ATLAS_WEB_ANALYTICS_TOKEN";

// An unset or empty token turns the beacon off; a malformed one stops the build.
export function webAnalyticsToken(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const token = env[TOKEN_VARIABLE];
  if (token === undefined || token === "") return undefined;
  if (!/^[0-9a-f]{32}$/iu.test(token))
    throw new Error(`${TOKEN_VARIABLE} takes the 32 hex characters of the site's beacon token`);
  return token;
}

export const beaconTag = (token: string): string =>
  `<script defer src="${BEACON_SRC}" data-cf-beacon='${JSON.stringify({ token })}'></script>`;

// Every page derives from Vite's index.html (tools/prerender.ts), the Worker's frames included.
export function webAnalytics(token: string | undefined): Plugin {
  return {
    name: "atlas-web-analytics",
    apply: "build",
    transformIndexHtml: (html) =>
      token === undefined
        ? html
        : html.replace("</body>", () => `  ${beaconTag(token)}\n  </body>`),
  };
}
