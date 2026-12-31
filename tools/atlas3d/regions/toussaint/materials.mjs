// Resolves the Blood and Wine materials. Their shaders blend the slices of a texture array by
// vertex paint and tint the result, so a surface is named `path#slice~multiply+add`.

const FLAT = { black: "@black", grey: "@grey", white: "@white" };
const NOT_DIFFUSE =
  /_(?:n|s|m|h|mask|normal)\.xbm$|\/(?:patterns|masks|skyboxes)\/|_mask_\d+\.xbm$/;
// In order of preference: a mossy rock also names the moss, as its snow.
const DIFFUSE = [
  "Diffuse",
  "BaseDiffuse",
  "BaseColor",
  "DiffuseTexture",
  "DiffuseA",
  "DiffuseMap",
  "diffuse",
  "SnowDiffuse",
  "web",
];
const UNDRAWN = /\/(?:volume|shadowmesh|m_fake_light_volume)\.w2mg$/;
const clamp = (v) => Math.max(0, Math.min(1, v));

function colour(r, bytes) {
  const out = [255, 255, 255, 255];
  for (let i = 1; i + 8 <= bytes.length;) {
    const channel = ["Red", "Green", "Blue", "Alpha"].indexOf(r.names[bytes.readUInt16LE(i)]);
    if (channel < 0) break;
    out[channel] = bytes[i + 8];
    i += 4 + bytes.readUInt32LE(i + 4);
  }
  return out.slice(0, 3);
}

/** The nearest value of every parameter along the chain of instances, and the graph at its end. */
function parameters(g, readResource, files, r, ref) {
  const found = {};
  for (let depth = 0; ref && depth < 9; depth++) {
    if (ref.import) {
      found.graph = ref.import;
      if (!ref.import.endsWith(".w2mi") || !g.find(ref.import)) break;
      if (!files.has(ref.import)) files.set(ref.import, readResource(g, ref.import));
      r = files.get(ref.import);
      ref = { chunk: 0 };
    }
    const c = r.chunks[ref.chunk];
    if (!c) break;
    const b = Buffer.from(c.tail);
    for (let i = 4; i + 8 <= b.length;) {
      const size = b.readUInt32LE(i);
      if (size < 8) break;
      const name = r.names[b.readUInt16LE(i + 4)],
        type = r.names[b.readUInt16LE(i + 6)];
      if (!(name in found)) {
        if (type === "Color") found[name] = colour(r, b.subarray(i + 8, i + size));
        else if (type === "Float") found[name] = b.readFloatLE(i + 8);
        else if (size === 12) found[name] = r.imports[-b.readInt32LE(i + 8) - 1]?.path;
      }
      i += size;
    }
    ref = c.properties.baseMaterial;
  }
  return found;
}

// Steps of 1/16 keep near-identical house tints on one texture.
const step = (v) => Math.round(v * 16) / 16;
const GAMMA = 2.2;
// The shader mixes the tint in linear light, then the override colour. A gain on the stored picture, plus an offset set at a
// middle grey, comes close.
function tint(rgb, strength, over, amount) {
  const keep = 1 - clamp(amount),
    grey = 0.5;
  const mix = rgb.map((v) => keep * (1 - clamp(strength) * (1 - v / 255)));
  const gain = mix.map((v) => v ** (1 / GAMMA));
  const mul = gain.map(step);
  const add = over.map((v, k) =>
    step((mix[k] * grey ** GAMMA + (1 - keep) * (v / 255)) ** (1 / GAMMA) - gain[k] * grey),
  );
  return mul.every((v) => v === 1) && add.every((v) => v === 0)
    ? ""
    : "~" + mul.join() + "+" + add.join();
}

export function materials(g, readResource) {
  const files = new Map();
  return (r, ref) => {
    const p = parameters(g, readResource, files, r, ref);
    if (UNDRAWN.test(p.graph)) return "undrawn";
    if (/\/waterfall|\/water\/|\/m_river/.test(p.graph)) return "@water";
    if (p.DiffuseArray) {
      const paint = [
        p.TextureColor ?? [255, 255, 255],
        p.ColoredTextureBottom ?? 0,
        p.ColoredTextureTop ?? 0,
        p.DiffuseOverrideColor ?? [195, 178, 161],
        p.DiffuseOverride ?? 0,
      ];
      return p.DiffuseArray + "|" + JSON.stringify(paint);
    }
    const path = DIFFUSE.map((k) => p[k]).find((v) => typeof v === "string");
    const flat = path?.match(/^engine\/textures\/editor\/(black|grey|white)\.xbm$/)?.[1];
    if (flat) return FLAT[flat];
    if (path) {
      const wash = p.BaseDiffuseTint && clamp(p.BaseDiffuseTintScale ?? 1);
      return path + (wash ? tint(p.BaseDiffuseTint, wash, [0, 0, 0], 0) : "");
    }
    // Windows with no picture of their own fall back to the shader's grey.
    if (/\/(?:pbr_fake_interior|transparent_lit)\.w2mg$/.test(p.graph)) return "@glass";
    return Object.values(p).find(
      (v) => typeof v === "string" && v.endsWith(".xbm") && !NOT_DIFFUSE.test(v),
    );
  };
}

// From the compiled shader: green paint holds sixteen steps per slice, and the step between two
// slices is their blend. The tint covers only the slices from `bottom` to `top`.
export function slice(surface, green, slicesOf) {
  const [path, paint] = surface.split("|");
  if (paint === undefined) return surface;
  const at = Math.min(slicesOf(path) - 1, Math.round(green / 16));
  const [base, bottom, top, over, amount] = JSON.parse(paint);
  const strength = clamp(at + 1 - bottom) * clamp(top + 1 - at);
  return path + "#" + at + tint(base, strength, over, amount);
}
export const flats = {
  "@water": "#417070",
  "@black": "#161514",
  "@grey": "#77736b",
  "@white": "#d8d4ca",
  "@glass": "#3b4448",
};
/** A surface's texture path, array slice and tint. */
export function parse(key) {
  const [image, wash] = key.split("~");
  const [path, at] = image.split("#");
  const [mul, add] = wash?.split("+").map((s) => s.split(",").map(Number)) ?? [];
  return { path, slice: Number(at ?? 0), mul, add };
}
