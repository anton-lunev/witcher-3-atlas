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
4. Set `ATLAS_SITE_ORIGIN` to the deployed origin, `https://<name>.<account subdomain>.workers.dev` or a custom domain. The build writes it into canonical links, sitemaps and `robots.txt`, and the deploy refuses the placeholder `https://atlas.example` and origins without `https`. In PowerShell, run `$env:ATLAS_SITE_ORIGIN = "https://<origin>"`. Set `ATLAS_WEB_ANALYTICS_TOKEN` to the site's Cloudflare Web Analytics token, 32 hex characters, to count visits; the build puts the beacon on every page, and without it `validate-dist --deploy` warns that no page carries one. In PowerShell, run `$env:ATLAS_WEB_ANALYTICS_TOKEN = "<token>"`. The token for `witcher3-map.antonylunev.workers.dev` is `6378deebde6743d28e70b7eb9e9ffa37` (public: it ships in every page; owner asked for analytics on 2026-12-18).
5. To let search engines learn of changed pages through IndexNow, set `ATLAS_INDEXNOW_KEY` to the site's key: 8 to 128 letters `a`–`z` and `A`–`Z`, digits or hyphens. The build writes it to `/<key>.txt`, the file IndexNow checks. Keep the same key from one deployment to the next. In PowerShell, run `$env:ATLAS_INDEXNOW_KEY = "<key>"`.
6. To check the origin and Worker name before publishing, optionally run `pnpm run build` followed by `node tools/validate-dist.ts --deploy`.
7. Run `pnpm run deploy` to build, validate and publish the atlas.

### Sitemap dates and IndexNow

Each sitemap entry has a `<lastmod>`: the UTC date its page's text last changed. The build keeps the dates in `seo-lastmod.json`, which is git-ignored, like `seo-slugs.json`. The sitemap index tracks changes to each child XML file, including removals. A rebuild of the same data keeps every date. Without the file, for example on a new checkout, every page takes the build's date.

The build also writes `seo-changed.txt`: the addresses of pages that are new or changed since the last build, one per line. If you build for validation before deploying, save that list first and include it in the submission. The deploy builds again and an identical rebuild writes an empty list. After a deployment, while `ATLAS_INDEXNOW_KEY` is still set, ping IndexNow with them. The atlas does not ping by itself:

```powershell
$urls = @(Get-Content seo-changed.txt)
$body = @{ host = ([Uri]$env:ATLAS_SITE_ORIGIN).Host; key = $env:ATLAS_INDEXNOW_KEY; urlList = $urls } | ConvertTo-Json
Invoke-WebRequest -Method Post -Uri "https://api.indexnow.org/indexnow" -ContentType "application/json; charset=utf-8" -Body $body
```

One POST takes up to 10,000 addresses; split a longer file. `200` means the addresses were received, and `202` means the key is still being checked, which is normal for a first ping. `403` means the key file is missing or holds another key; `422` means an address is on another host. After a `429`, wait at least 10 minutes. The shared endpoint passes the addresses on to every engine that takes part. [IndexNow documentation](https://www.indexnow.org/documentation), [FAQ](https://www.indexnow.org/faq), read 2026-12-18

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
| 2026-12-18 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | c7175f22 |
| 2026-12-18 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | 24b0d08a |
| 2026-12-18 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | f3ec1b4c |
| 2026-12-18 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | 2ad37c78 |
| 2026-12-18 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | d46a6790 |
| 2026-12-18 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | 186cf98b |
| 2026-12-18 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | ab0a9a31 |
| 2026-12-18 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | 5a9fa8c6 |
| 2026-12-18 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | 5c6d64b3 |
| 2026-12-18 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | 08a360bb |
| 2026-12-30 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | cee1b2d0 |
| 2026-12-30 | 5.0.0.1145604 | https://witcher3-map.antonylunev.workers.dev | 77e062dd |

Roadmap Task 7 uses this origin for its by-hand folder check.

## If a check fails

1. If a deep link loses its parameters or a tile path returns the app, stop and record the response from the deployed origin.
2. Update the hosting decisions with the observed behavior before changing the configuration. [Stack decisions](stack.md#hosting)

## Service worker recovery

For one device, get online, close other atlas tabs and open the site's developer tools. Under Application → Service Workers, unregister the atlas worker. Under Cache Storage remove only caches beginning with `w3-atlas-`. Close the installed app and reopen the site online. Avoid clearing all site data, which also removes local progress, preferences and save permissions.

For a broken release, copy the contents of [the recovery worker](../tools/sw-recovery.js) over `tools/sw.js`, rebuild, validate and ship it at the same `/sw.js` URL with `Cache-Control: no-cache`. Keep the URL available so returning browsers can update. Removing the file alone leaves existing registrations behind.

The recovery worker deletes caches beginning with `w3-atlas-` and unregisters itself. It has no fetch handler. Reopen existing tabs online. Restore the normal worker in a later release once offline reloads pass again.
