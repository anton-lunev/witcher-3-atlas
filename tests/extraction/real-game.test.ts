import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { openGame } from "../../tools/extract/game.ts";
import { decodeStringTable } from "../../tools/extract/locales.ts";
import { openTextureCache } from "../../tools/extract/textures.ts";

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
});
