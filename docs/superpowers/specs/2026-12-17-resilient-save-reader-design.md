# Resilient save reader: design

Approved by the owner on 2026-12-17 ("go with A and B").

## Why

Game version 29 changed one field in Geralt's entity store. The reader required the old value, so every new save showed as "Damaged save" even though nothing was wrong with it (fixed in 335d597b). A future game patch can change another part the same way. A format change should cost at most the part it touches, the atlas should say which part, and the reader should not trip over fields it does not use.

## Goals

- A format change or damage in one part of a save costs only that part. The rest of the save still loads and still syncs.
- The atlas names the parts it could not read and why: a newer game version, or damage.
- The reader skips records and properties it does not know, wherever the save gives their size.

## Non-goals and anti-goals

- No guessing. The reader never searches for landmarks in raw bytes, and never keeps a part it read only halfway. A wrong reading that looks right is worse than a missing part.
- A part the atlas could not read is unknown, never "nothing done". A missing journal must not show every quest as unfinished, and missing map pins must not show every place as undiscovered.
- No looser checks inside a part. Bounds, counts and types stay as strict as today; only the consequence of a failure changes.

## Approaches

- **A. Each part fails on its own (chosen).** Only the essentials fail the whole save. Every other part is read in isolation and reported as unread when it fails.
- **B. Walk by the save's own labels (chosen, after A).** Records (`BLCK`, `AVAL`, `PORP`, `ROTS`) and CR2W property lists carry a name, a type and a size. A generic walker finds what it needs by name and type and skips the rest. Inventory items and the facts table are packed without per-field sizes, so they keep their hand-written layouts.
- **C. Search for landmarks (rejected).** For example, find `CInventoryComponent` anywhere in the store. It can read the wrong bytes and show wrong progress without any sign.

## Design

### Essentials and parts

The whole save is still Corrupt or Unsupported only when an essential fails. The essentials are the container and decompression, the version header, `saveInfo/playthroughId` (switch detection needs it) and `worldInfo/world`.

Each of these is a separate part:

- player position and level (the player marker);
- map pins (`known`, `discovered`, `disabled` together);
- journal;
- tracked quest;
- opened containers;
- Gwent cards;
- known recipes;
- inventory (items, equipped gear and the stash);
- facts.

A part reads whole or not at all.

### Snapshot

- The snapshot lists the parts it could not read, each with a reason: `newerGame` when the save's game version is newer than the newest one the decoder knows (the constant added for the "newer game version" label), otherwise `damaged`.
- A part that is absent from the save, such as facts in version 64, stays as today and is not listed as unread.
- Snapshots stored before this change have no list and mean "everything read".
- Read `docs/superpowers/plans/2026-12-07-atlas.md` before changing the schema.

### What the user sees

- **Status line:** a save with unread parts loads and syncs as normal. The status line says what was left out, for example "Read from your save, except the inventory — saved by a newer game version." The picker marks such a save, but it stays selectable.
- **Progress:** every count, check mark and filter that depends on an unread part shows that the state is unknown, and falls back to what it shows with no save for that part. It never shows 0 or "not done". The lane finds each consumer of each part.
- **Whole-save labels:** "Damaged save" and "From a newer game version" remain only for essentials.

### The generic walker (B)

- **What it walks:** `SXAP` record lists and CR2W property lists, using each entry's size. It returns entries by name and, where it matters, type.
- **Unknown entries:** names it does not know are skipped.
- **Known names with surprises:** a known name with an unexpected type or size fails its part.
- **The end of a record list:** the u16 after a record list is a name (None in older saves, `breathing` in Geralt's store in game version 29). The walker treats it as the end of the list, as the reader does since 335d597b.
- **What it replaces:** the hand-written walks in `src/saves/formats/sav3.ts` that only skip over records or properties by size. Item lists, the facts table, journal entries and other packed layouts stay hand-written.

### Checks

- **Fixtures:** for each part, a broken copy of it leaves that part unread and every other part read, in each supported save version. A save whose essentials break is still Corrupt.
- **Generic walker:** unknown records and properties placed anywhere in a fixture are skipped without changing the result.
- **Real saves:** the local real-save check (`ATLAS_SAVES_ROOT`) reports unread parts per file, and fails when any part of a supported save is unread.
- **UI:** browser tests show the status line and an unknown state for at least the inventory, the journal and the map pins.

## Order

1. A, then review and merge.
2. B, then review and merge.

Both start after the lane that adds the real-save check and the "newer game version" label is merged, because they build on its constant and its check.

## Left to the builder

- Names and shapes of the types.
- How each consumer shows the unknown state, within `docs/ui.md`.
- The wording, through `t(…)` in every locale.
