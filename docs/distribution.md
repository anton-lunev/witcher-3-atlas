# Distribution review

What CD PROJEKT RED's published rules say about a fan atlas that republishes extracted game content, and what they leave open. This is a reading of the texts, not legal advice. Read on 2026-12-07.

## Verdict

- **Building and testing locally:** nothing is published, so the question of redistribution does not arise yet. The User Agreement's clauses on extraction are discussed under Open questions.
- **Publishing the site with extracted artwork and text:** not settled by the rules. The Fan Content Guidelines welcome community websites and screenshots and say nothing about assets taken from game files. The User Agreement reserves the game's artwork, text and data, and restricts copying, distributing and extracting them unless the Agreement or the Guidelines allow it.
- **Recommendation:** write to `legal@cdprojektred.com` before the first public deployment, describing exactly what would be published, and keep deployments private until there is an answer. The Guidelines say that no reply is not agreement. The owner decides whether to publish.

## Sources

| Document | URL | Version read |
|---|---|---|
| Fan Content Guidelines | <https://www.cdprojektred.com/en/fan-content> | Last updated 2020-12-10 |
| User Agreement | <https://regulations.cdprojektred.com/en/user_agreement> | Updated 2026-08-10, in effect from 2026-09-09 |
| The Witcher 3 legal rules | <https://regulations.cdprojektred.com/en/witcher3> | Last updated 2015-05-15 |
| REDkit user agreement | <https://www.thewitcher.com/us/en/redkit/user-agreement> | No date shown |
| Video policy | <https://cdprojektred.com/en/videopolicy> | No date shown |

If the Guidelines and the User Agreement conflict, the Guidelines say "those documents win", meaning the Agreement and the game's licence.

## Required notice

The Guidelines ask fan content to display this "or similar" wording "in a sensible and obvious location". Their example reads:

> This is an unofficial fan work and is not approved/endorsed by CD PROJEKT RED.

The atlas shows it in the bottom-left attribution of every page, in every language.

The Guidelines also say: "Please don't do or say anything which could make anyone think we endorse or support you." No copyright or trademark credit line is required by the text. The atlas adds one anyway, as its credits line: the game and its content belong to CD PROJEKT S.A., and the game is set in the universe created by Andrzej Sapkowski.

## Rules the atlas must follow

| Rule | Text | What the atlas does |
|---|---|---|
| No commercial use | "you cannot do anything with our games for any commercial purpose" | No ads, payments, sponsorship or accounts |
| No paywall | "you're not allowed to make people pay for it or have it behind any sort of paywall". Reasonable donations are allowed | No donations either, to keep it simple |
| Domain names | "any domains do not include any of our game or company names, trade marks or anything similar" | The Worker name becomes part of the address. On 2026-12-18 the owner chose `witcher3-map`, which contains the game's name, knowing this rule; the build validator no longer refuses game names |
| No mobile app | "Please do not make a video game or any mobile app that uses, is related to, or is based on our games" | A website only. No app-store package, no install manifest, no service worker |
| Stand on its own | "it should not be incorporated into a third-party game or product" | Nothing to do |
| No endorsement | See Required notice | The notice, and no CDPR or game logos in the site chrome |
| Third-party rights | Other owners' rights need separate permission | No game music, and no content from other owners |

## Per asset class

"Not stated" means the Guidelines do not address it. In every such case the User Agreement's general reservation applies: the game's "artwork ... graphics ... user interface ... text, layout, databases, data, and all other content" are CDPR's, and "You may not use or exploit any part of our Games and/or Services, except as explained in this Agreement and/or our Fan Content Guidelines."

| Asset | What the texts say | Status |
|---|---|---|
| Painted world-map and minimap artwork, as image tiles | Screenshots are named as welcome. Redistributing extracted artwork is not stated. The Agreement says "Don't copy, ... distribute, publish, or publicly display our Games" unless allowed | Open. Ask |
| Interior floor-plan images | Not stated | Open. Ask |
| Map pin icons | Not stated. The Agreement restricts "names, logos, or trademarks" for unauthorised purposes | Open. Ask |
| Place names, quest titles and objective text in 18 languages | Not stated in the Guidelines. The Agreement lists "text" as owned content and restricts "translate" and "text and/or data mining" without defining them | Open. Ask |
| Coordinates derived from game data | Not stated. The Agreement lists "databases, data" as owned content | Open. Ask |
| Reading the player's own save in the browser | Not stated. Nothing is uploaded or republished | Open, low exposure |
| The name of the game in the site title | The Agreement restricts name use "for any unauthorised purposes"; the Guidelines restrict domains and endorsement | Open. Ask |

## Open questions

1. **Extraction itself.** The User Agreement says "Don't modify, merge, distribute, translate, reverse engineer ... decompile, or disassemble our Games", lists "extraction tools" under cheating software, and adds "don't reproduce, extract, or otherwise use our Games and Services or any works included there for the purposes of text and/or data mining". Each has the carve-out "unless we expressly allow that in this Agreement or it is allowed by the applicable law". Whether unpacking map images and text tables from an installed copy falls under any of these is not stated.
2. **Republishing.** Whether extracted artwork, icons and text on a free fan site count as permitted fan content is not stated. The closest text is "we'd rather not see copies, mutations or other kinds of clones flying around."
3. **Web app or mobile app.** Whether a website that works on a phone counts as a "mobile app" is not stated. The atlas avoids anything that makes it installable.
4. **Enforcement.** The Agreement treats a breach as material and lets CDPR suspend access and "enforce our rights under the law". The Guidelines describe no takedown procedure for fan sites.

## Decisions for the owner

| Decision | Options |
|---|---|
| Whether to ask CDPR before publishing | Recommended. Contact: `legal@cdprojektred.com` |
| What to do while waiting | Build and test locally; deploy only to an address that is not shared |
| The hosted address | Decided 2026-12-18: `witcher3-map.antonylunev.workers.dev`, public. The owner chose to publish without waiting for an answer from CDPR |
| A fallback if artwork may not be published | An atlas with coordinates and names over a plain background, with the artwork loaded from the visitor's own game files. Not designed; raise it only if needed |
