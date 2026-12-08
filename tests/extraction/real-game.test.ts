import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parseResource } from "../../tools/extract/cr2w.ts";
import { type Game, openGame } from "../../tools/extract/game.ts";
import { decodeStringTable } from "../../tools/extract/locales.ts";
import { readHubPins } from "../../tools/extract/pins.ts";
import { openTextureCache } from "../../tools/extract/textures.ts";
import { contentHash } from "../../tools/hash.ts";

const root = process.env["ATLAS_GAME_ROOT"];

// Values read from build 5.0.0.1145604 and recorded in docs/data-sources.md.
describe.skipIf(root === undefined)("the installed game, build 5.0.0.1145604", () => {
  test("bundles", () => {
    const game = openGame(root!);
    expect(game.build).toBe("5.0.0.1145604");
    expect(game.bundles).toHaveLength(31);
    expect(game.list(".w2em")).toHaveLength(9);
    expect(game.list(".w2am").map((resource) => resource.entry.path)).toEqual(["game/world.w2am"]);
    expect(game.find("game/hub_pins/novigrad.w2em")?.bundle).toBe("startup.bundle");
    const world = game.read("game/world.w2am");
    expect(world.length).toBe(3187);
    expect(new TextDecoder().decode(world.subarray(0, 4))).toBe("CR2W");
    game.close();
  });

  test("text tables", () => {
    const game = openGame(root!);
    const en = decodeStringTable(readFileSync(game.stringTable("en")), "en.w3strings");
    expect(en.strings.size).toBe(96978);
    expect(en.strings.get(1053339)).toBe("Downwarren");
    expect(en.strings.get(337286)).toBe("Family Matters");
    const pl = decodeStringTable(readFileSync(game.stringTable("pl")), "pl.w3strings");
    expect(pl.strings.get(1053339)).toBe("Sztygary");
    for (const code of [
      "ar",
      "br",
      "cn",
      "cz",
      "de",
      "es",
      "esmx",
      "fr",
      "hu",
      "it",
      "jp",
      "kr",
      "ru",
      "tr",
      "ua",
      "zh",
    ]) {
      const table = decodeStringTable(readFileSync(game.stringTable(code)), `${code}.w3strings`);
      expect(table.strings.size).toBeGreaterThan(96000);
    }
    game.close();
  });

  test("texture cache", () => {
    const game = openGame(root!);
    const cache = openTextureCache(game.textureCache);
    expect(cache.entries).toHaveLength(25487);
    const count = (pattern: RegExp): number =>
      cache.entries.filter((entry) => pattern.test(entry.path)).length;
    expect(count(/(^|\/)gameplay\/gui_new\/maps\/[^/]+\/level\d+\/tile-?\d+x-?\d+\.jpg$/)).toBe(
      838,
    );
    expect(count(/(^|\/)gameplay\/gui_new\/minimaps\/[^/]+\/tile-?\d+x-?\d+\.jpg$/)).toBe(1610);
    expect(count(/(^|\/)gameplay\/gui_new\/interiors\/[^/]+\.png$/)).toBe(1025);
    const overview = cache.decode(cache.find("gameplay/gui_new/maps/novigrad/level0/tile0x0.jpg")!);
    expect([overview.width, overview.height, overview.rgba.length]).toEqual([
      1024,
      1024,
      1024 * 1024 * 4,
    ]);
    // The data sources document records that this tile is padded with opaque black outside columns 256 to 1023 and rows 0 to 767.
    expect([...overview.rgba.subarray(0, 4)]).toEqual([0, 0, 0, 255]);
    cache.close();
    game.close();
  });

  const rawValues = (value: unknown): number => {
    if (value === null || typeof value !== "object" || ArrayBuffer.isView(value)) return 0;
    if (Array.isArray(value))
      return value.reduce((sum: number, item: unknown) => sum + rawValues(item), 0);
    const fields = Object.entries(value);
    if (fields.some(([name, field]) => name === "raw" && field instanceof Uint8Array)) return 1;
    return fields.reduce((sum, [, field]) => sum + rawValues(field), 0);
  };
  const recordCounts = (game: Game, suffix: string): ReadonlyArray<readonly [string, number]> =>
    game.list(suffix).map((resource) => {
      const list = parseResource(game.read(resource.entry.path), resource.entry.path).chunks[0]
        ?.properties["mappinsInfo"];
      return [resource.entry.path, Array.isArray(list) ? list.length : 0] as const;
    });

  test("pin resources", () => {
    const game = openGame(root!);
    const pins = game.list(".w2em").flatMap((resource) => {
      const depotPath = resource.entry.path;
      const bytes = game.read(depotPath);
      return readHubPins(parseResource(bytes, depotPath), {
        bundle: resource.bundle,
        depotPath,
        contentHash: contentHash(bytes),
      });
    });
    expect(recordCounts(game, ".w2em")).toEqual([
      ["dlc/bob/data/game/hub_pins/bob.w2em", 229],
      ["dlc/ep1/data/game/hub_pins/novigrad.w2em", 53],
      ["game/hub_pins/island_of_mist.w2em", 0],
      ["game/hub_pins/kaer_morhen.w2em", 58],
      ["game/hub_pins/novigrad.w2em", 366],
      ["game/hub_pins/prolog_village.w2em", 43],
      ["game/hub_pins/skellige.w2em", 308],
      ["game/hub_pins/spiral.w2em", 2],
      ["game/hub_pins/wyzima_castle.w2em", 1],
    ]);
    expect(pins).toHaveLength(1060);
    expect(new Set(pins.map((pin) => pin.entityType)).size).toBe(32);
    expect(pins.filter((pin) => pin.teleport !== undefined)).toHaveLength(262);
    expect(pins.filter((pin) => pin.radius !== undefined)).toHaveLength(146);
    expect(
      pins
        .flatMap((pin) => (pin.customNameId === undefined ? [] : [pin.customNameId]))
        .toSorted((a, b) => a - b),
    ).toEqual([2147483713, 2147483796, 2147484470]);
    const downwarren = pins.find(
      (pin) =>
        pin.source.depotPath === "game/hub_pins/novigrad.w2em" && pin.source.recordIndex === 38,
    );
    expect(downwarren).toEqual({
      source: {
        bundle: "startup.bundle",
        depotPath: "game/hub_pins/novigrad.w2em",
        recordIndex: 38,
        contentHash: expect.stringMatching(/^[0-9a-f]{16}$/),
      },
      entityName: "downwarren",
      entityType: "RoadSign",
      entityTags: ["downwarren", "Downwarren"],
      position: { x: 1446.2646484375, y: -328.7046813964844, z: 9.93035888671875 },
      radius: undefined,
      customNameId: undefined,
      fastTravelSpotName: undefined,
      fastTravelGroupName: undefined,
      teleport: {
        tag: "downwarren_tp",
        position: { x: 1446.48876953125, y: -331.20086669921875, z: 9.4243316650390625 },
        // The game stores this Roll as the float -0, which toEqual tells apart from 0.
        rotation: { pitch: 0, yaw: 24.193525314331055, roll: -0 },
      },
    });
    game.close();
  });

  test("quest pins and world areas", () => {
    const game = openGame(root!);
    expect(recordCounts(game, ".w2qm")).toEqual([
      ["dlc/ep1/data/game/hub_pins/novigrad.w2qm", 1],
      ["game/hub_pins/island_of_mist.w2qm", 8],
      ["game/hub_pins/kaer_morhen.w2qm", 190],
      ["game/hub_pins/novigrad.w2qm", 971],
      ["game/hub_pins/prolog_village.w2qm", 67],
      ["game/hub_pins/skellige.w2qm", 534],
      ["game/hub_pins/spiral.w2qm", 5],
      ["game/hub_pins/wyzima_castle.w2qm", 1],
    ]);
    expect(recordCounts(game, ".w2am")).toEqual([["game/world.w2am", 10]]);
    game.close();
  });

  test("the small resource families decode completely", { timeout: 120_000 }, () => {
    const game = openGame(root!);
    const families = [".journal", ".reddlc", ".w2em", ".w2qm", ".w2am"].map((suffix) => {
      const chunks = game
        .list(suffix)
        .flatMap(
          (resource) => parseResource(game.read(resource.entry.path), resource.entry.path).chunks,
        );
      const undecoded = chunks.reduce((sum, chunk) => sum + rawValues(chunk.properties), 0);
      const tails = chunks.filter((chunk) => chunk.tailLength > 0).length;
      return [suffix, game.list(suffix).length, undecoded, tails];
    });
    expect(families).toEqual([
      [".journal", 1442, 0, 0],
      [".reddlc", 23, 0, 0],
      [".w2em", 9, 0, 0],
      [".w2qm", 8, 0, 0],
      [".w2am", 1, 0, 0],
    ]);
    game.close();
  });
});
