# The quest journey on Velen: what the screenshots show

Run on 2026-12-09 against build 5.0.0.1145604, extracted with `--detail-regions velen-novigrad`, by `e2e/quest-journey.real.spec.ts` (`ATLAS_REAL_DATA=1`). Both tests passed. The 14 screenshots are in `reference/review/quest-journey/` (git-ignored), named `<viewport>-<stage>.png` for the viewports `desktop` (1920 × 1080) and `phone` (390 × 844).

## The quest's data

Quest `5C8108FD-45D9966D-21960981-F9AFBBD2`, "Fools' Gold", secondary, journal `dlc/dlc7/journal/quests/sq107pigs.journal`.

| Objective text ID | Pin | In the quests file |
|---|---|---|
| 533240 "Go inside the hog hut." | `sq107_pin_vault_gate` | `Point` at (1494.27, −81.58, 7.57) with `floorId` `384E5191-4698148C-31CECDBE-D30D263A.61A9E9EF-452F6EE7-5855D2A4-7F117EF2` |
| 531257 "Look for clues in the hog hut using your Witcher Senses." | `sq107_pin_clues_area` | `SearchArea`, radius 38, centre (1461.04, −89.88), same `floorId` |
| 531306 "Gather the cursed pigs in the circle." | `sq107_pin_uncursing_circle` | `SearchArea`, radius 5, centre (1443.61, −94.68), same `floorId` (beside a `MobileTarget` for `sq107_pig`) |

The three floors are one floor: floor 1 of interior `384E5191-4698148C-31CECDBE-D30D263A`, whose only floor's picture is `de25_treasure_vault` (1802 × 1802 px), centre (1478.85, −76.15), heights 4.52 to 13.90. The interior has one entrance: feature `velen-novigrad/Entrance/cave_entrance_17` at (1546.89, −34.31, 5.47), link `inside`, distance 0, linked to that same floor.

## Which floor the dialog opened, and the floor control

The card's open button opened floor 1 of 1, which is the objective's floor, at both viewports. The floor control was not needed and was not used: the interior has a single floor, so the dialog shows no floor buttons.

## Per stage

The quest search typed `fools gold` and pressed Enter: the first result was the quest at both viewports, so no arrow key was pressed.

| Stage | Desktop (1920 × 1080) | Phone (390 × 844) |
|---|---|---|
| 1-quest | The panel shows "Fools' Gold" with the Velen crest in the secondary quest band, five objectives of the first stage, "10 later objectives are hidden." and the reveal button. The search field still holds the title. The quest's start and objective markers are drawn in yellow south-east of the map's centre. | The same panel in the column, opened by the search choice. The panel's rows are wider than the screen: the first objective's text is cut at the right edge ("…to examine" / "village of Lurtch."). |
| 2-revealed | The later objectives are listed; the panel scrolls inside its frame. | The same; the list is cut at the panel's bottom and scrolls. |
| 3-entrance | After "Go inside the hog hut." was chosen, the map is centred on the selected entrance (the orange selection ring at the screen's centre), at the same zoom as before, and the card "Entrance" with "Open floor plan" and "Close" is shown. The panel kept its scroll position at the chosen objective, which has focus. The panel's gold frame scrolled up with the list, so its lower part is drawn without a frame. | The map is centred on the entrance; the card is under the map. The same frame effect at the panel's top. |
| 4-layer | The switch reads "Outdoor minimap". At this zoom the outdoor artwork is almost all black with grey specks; the pins and the selection ring are unchanged. | The switch reads "Outdoor minimap". The map shows painted artwork with a black margin and a small tile apart at the right edge. |
| 5-floor | The dialog "Entrance", "Floor 1 of 1", over the dimmed page, shows the vault's picture: a long passage from the upper right to the lower left. The orange entrance marker sits at the passage's upper-right end. Three yellow objective markers lie inside the passage: one at the bend in the middle, two in the rooms at the lower left. From the coordinates above, the middle one is "Go inside the hog hut." (15.4 m east and 5.4 m south of the floor's centre), the other two are the centres of the clue area and of the circle. None is at a corner of the picture. | The same picture and markers, fitted to the phone's width. |
| 6-reload | After the reload the dialog is open again on floor 1 with the same markers; behind it the panel shows the quest from the top. The search field is empty. | The panel starts closed below 64 rem, so behind the dialog the tracker shows "Fools' Gold" and its first objectives, right-aligned and cut at the left edge. The test then opened the panel after the first Back. |
| 7-back | After three Backs the panel lists the quests by group ("Main quests" first), every quest's start marker is drawn, and the map is back at the region's first view on the regional artwork. | The quest list in the column; the same markers on the map. |

## Where the entrance is on the map

The journey keeps the region's first zoom, at which neither a door nor a hut can be made out. Four extra views centred on the entrance at `res=1` and `res=0.25`, on both artworks, are in `reference/review/quest-journey-zoom/` (git-ignored, not part of the spec). They show the entrance south-east of Lurtch and north of Reardon Manor. On the outdoor minimap at `res=0.25` the marker is at the end of a track in a wood; no building is drawn at that spot on either artwork. Whether that is where the game puts the hog hut's way in is for the owner's look at the game (Step 7).

## Seen on the way, outside this task

- Between 64 rem and about 1400 px wide, the feature card covers the layer switch's "Next artwork" button: at Playwright's default 1280 × 720 the click on it is intercepted by the card, and the fixture journey times out there. At 1920 × 1080 and at 390 × 844 the same journey passes.
- On the phone the quest panel's rows keep their desktop width and are cut at the right edge; the tracker is cut at the left edge.
- The panel's frame scrolls with the list (desktop and phone, stages 3 to 5).
