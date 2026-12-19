import type { ConfigEnv, Plugin } from "vite";

export const BEACON_SRC = "https://static.cloudflareinsights.com/beacon.min.js";

export const TOKEN_VARIABLE = "ATLAS_WEB_ANALYTICS_TOKEN";

type Env = Readonly<Record<string, string | undefined>>;

export function webAnalyticsToken(env: Env): string | undefined {
  const token = env[TOKEN_VARIABLE];
  if (token === undefined || token === "") return undefined;
  if (!/^[0-9a-f]{32}$/iu.test(token))
    throw new Error(`${TOKEN_VARIABLE} takes the 32 hex characters of the site's beacon token`);
  return token;
}

export const beaconTag = (token: string): string =>
  `<script defer src="${BEACON_SRC}" data-cf-beacon='${JSON.stringify({ token })}'></script>`;

export function webAnalytics(command: ConfigEnv["command"], env: Env): Plugin | false {
  if (command !== "build") return false;
  const token = webAnalyticsToken(env);
  if (token === undefined) return false;
  return {
    name: "atlas-web-analytics",
    config: () => ({ define: { "import.meta.env.ATLAS_WEB_ANALYTICS": true } }),
    transformIndexHtml: (html) => html.replace("</body>", () => `  ${beaconTag(token)}\n  </body>`),
  };
}
