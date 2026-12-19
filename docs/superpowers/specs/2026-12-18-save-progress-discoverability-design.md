# Save progress: discoverable and clear (short design)

Approved by the owner on 2026-12-18 from a drafted before/after.

## Why

Reading the player's own save in the browser is the atlas's feature no other map has. Today a visitor without a linked save never hears of it: the only way in is "Progress settings" below every filter section, and its dialog ("Atlas progress") leads with JSON export and import; "Link save folder" comes after. The save chip appears only once a save is linked.

## Goals

- A first-time visitor learns, at the top of the Filters tab, that the atlas can fill in their progress from their game, and can start it in one click.
- The dialog explains what linking does and that the save never leaves the browser, and puts the save before the backup tools.

Non-goals: no change to how saves are read or synced; no new storage of progress; no home page change (offered, not asked for).

## Approaches considered

1. **Invitation under Completion + reordered dialog (chosen).** Shows the feature where completion is, the number it fills in; reuses the existing save UI.
2. A first-visit popup. Interrupts the map and is dismissed unread.
3. Only renaming and reordering the dialog. Still undiscoverable: the entry stays at the bottom of the list.

## Design

**Invitation.** Under the Completion row of the Filters tab (desktop panel and phone sheet), while no save source is linked: a framed row with a save icon, "Fill this in from your game", the line "Reads your Witcher 3 save in this browser. Nothing is uploaded.", a **Link save** button and a quiet **Your progress** button.
- Link save opens the folder picker where the browser can watch a folder; elsewhere it opens the one-save file picker (the same paths the dialog's buttons use).
- Revised after owner feedback on 2026-12-18 ("Link save banner is dismissable for some reason. It should be the main entry point to sync saves"; "Link save looks weird in this position"): the invitation has no ✕ and no stored dismissal (the old key is removed from storage). Link save sits on the right, centred across the title and the note; on phones it fills the text's width under the note. The bottom progress button is gone with the Filters footer, so the invitation's Your progress button, and the same button on the save chip, open the dialog.
- Once a save is linked the existing save chip takes the row's place. Unlink keeps the save already read, so the chip stays. Forget save progress removes the save and brings the invitation back.

**Dialog "Your progress"** (the bottom button is renamed to match; since 2026-12-18 the invitation's and the chip's Your progress buttons open it instead):
1. **From your Witcher 3 save:** one sentence on what it does ("The atlas marks every quest, place and card you've done, and keeps up as you play. Your save is read here, in this browser, and never leaves your computer."), **Link save folder** (primary) and **Use one save file**, and where saves are kept (Documents › The Witcher 3 › gamesaves). Browsers without folder access show only Use one save file with the existing note. A linked save shows the existing linked-state controls here (folder, reconnect, unlink, forget).
2. **Your own marks:** "Places and quests you tick by hand. Back them up or move them to another browser." **Download backup** and **Restore from backup…**; Merge and Replace appear only after a file is chosen.
3. **Clear all progress** at the bottom left, styled as destructive, with the existing confirmation; Close at the right.

Text in English and Russian; every control a uniquely named UI SDK part for the agent bridge; the Guide's "Your progress" text updated to the new names.

## Left to the builder

Exact icon (game art where one fits, per docs/ui.md), spacing on the 8 px grid, the preference key name, and test layout.
