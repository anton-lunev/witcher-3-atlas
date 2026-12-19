# Releasing the atlas

## Before the first public deployment

1. Review the open question about publishing extracted artwork and text. [Distribution review](distribution.md)
2. Keep the address private until the owner has an answer. On 2026-12-18 the owner decided to deploy publicly without waiting for one.

## The Worker name

1. Choose a `name` for `wrangler.json`. It becomes the first part of `<name>.<account>.workers.dev`.
2. Use 1 to 63 lowercase letters `a`–`z`, digits `0`–`9`, or hyphens. Start and end with a letter or digit. The owner chose `witcher3-map` on 2026-12-18. [Distribution review](distribution.md#decisions-for-the-owner)

The deploy validator requires an explicit name because Wrangler falls back to the project folder's name when the field is absent.

## Deploy

The owner signs in. Since 2026-12-18 an agent may deploy when the owner asks. CI never deploys.

1. To turn off usage metrics, set `WRANGLER_SEND_METRICS=false` before signing in or deploying. In PowerShell, run `$env:WRANGLER_SEND_METRICS = "false"`. Wrangler 4.171.1 checks this variable before its configuration and cached permission. `DO_NOT_TRACK=1` also turns off usage metrics.
2. Run `pnpm exec wrangler login` once.
3. Run `pnpm run extract --game-root "<game root>"` to generate the data.
4. Set `ATLAS_SITE_ORIGIN` to the deployed origin, `https://<name>.<account subdomain>.workers.dev` or a custom domain. The build writes it into canonical links, sitemaps and `robots.txt`, and the deploy refuses the placeholder `https://atlas.example` and origins without `https`. In PowerShell, run `$env:ATLAS_SITE_ORIGIN = "https://<origin>"`.
5. To check the origin and Worker name before publishing, optionally run `pnpm run build` followed by `node tools/validate-dist.ts --deploy`.
6. Run `pnpm run deploy` to build, validate and publish the atlas.

## Check

1. Set `ATLAS_BASE_URL` to the deployed origin. In PowerShell, set `$env:ATLAS_BASE_URL = "https://<origin>"`.
2. A real-data deployment lacks the data expected by the fixture tests, including the journey in `e2e/quest-journey.spec.ts`. With `ATLAS_BASE_URL` set, run `pnpm exec playwright test e2e/smoke.spec.ts --grep "deployed origin"` to run the three origin checks:
   - A region deep link returns the map with HTTP 200 and preserves the `quest` parameter.
   - A missing tile returns HTTP 404 with the prerendered 404 page (`noindex`), not the map.
   - The coverage file uses immutable caching for a year. The atlas entry's cache header omits `immutable`.
3. With the same origin set, run `ATLAS_REAL_DATA=1 pnpm exec playwright test e2e/quest-journey.real.spec.ts` for the real-data journey. In PowerShell, set `$env:ATLAS_REAL_DATA = "1"` before running `pnpm exec playwright test e2e/quest-journey.real.spec.ts`.

The missing-tile and immutable-cache checks fail against `vite preview`, which serves the app shell for missing paths and ignores Cloudflare's `_headers` file.

On the first deployment (2026-12-18) a missing tile came back as `404` with `Content-Type: text/html`: Cloudflare's 404-page handling serves `404.html` for any unmatched path, images included, and the `_headers` rule for `/data/*` still adds its year-long `immutable` cache header. [Stack decisions](stack.md#hosting)

## Deployments

| Date | Game build | Origin | Commit deployed |
|---|---|---|---|
| 2026-12-18 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | 2a356618 |
| 2026-12-18 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | 111b40a8 |
| 2026-12-18 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | ac69f5e7 |
| 2026-12-18 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | 222005a4 |

Roadmap Task 7 uses this origin for its by-hand folder check.

## If a check fails

1. If a deep link loses its parameters or a tile path returns the app, stop and record the response from the deployed origin.
2. Update the hosting decisions with the observed behavior before changing the configuration. [Stack decisions](stack.md#hosting)
