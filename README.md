# The Witcher 3 Atlas

A proposed interactive atlas of The Witcher 3, built from installed game data. Players can explore the world overview, painted regional maps, outdoor minimaps and interior floors, with optional local save synchronization.

## Start here

- [Product specification](docs/product.md) records the player experience and the decisions already made.
- [Implementation plan](docs/superpowers/plans/2026-12-07-atlas.md) identifies the first playable milestone, task dependencies, proposed interfaces, verification steps and release criteria.
- [Stack decisions](docs/stack.md) records the chosen libraries and tools, the versions checked, what was measured, what was rejected and what is still open.
- [Game data and evidence](docs/data-sources.md) identifies the files, the proven extraction results, and the joins that still need investigation.

**Handoff to the implementing agent.** Read the four documents, then implement the Velen vertical slice first. Demonstrate a quest objective, its entrance, the outdoor layer switch and the correct interior floor. Report the source of each placement and any unresolved relationships before scaling extraction to every region. A machine without the game can implement and test against synthetic fixtures; calibrating actual artwork and claiming game coverage require the corresponding game files.

This initial commit contains the plan and research handoff. The application, production datasets and hosting deployment are future deliverables.
