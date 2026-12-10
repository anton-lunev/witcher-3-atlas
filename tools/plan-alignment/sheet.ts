// Contact sheets: panels in a grid, each under a one-line caption.
import sharp from "sharp";

export interface Panel {
  readonly caption: string;
  readonly png: Buffer;
}

const CELL = 320;
const CAPTION = 30;
const COLUMNS = 4;

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function contactSheet(panels: ReadonlyArray<Panel>): Promise<Buffer> {
  const rows = Math.max(1, Math.ceil(panels.length / COLUMNS));
  const width = COLUMNS * CELL;
  const height = rows * (CELL + CAPTION);
  const layers = await Promise.all(
    panels.map(async (panel, at) => {
      const left = (at % COLUMNS) * CELL;
      const top = Math.floor(at / COLUMNS) * (CELL + CAPTION);
      const image = await sharp(panel.png)
        .resize(CELL, CELL, { fit: "contain", background: "#202020", kernel: "nearest" })
        .png()
        .toBuffer();
      const lines = panel.caption.split("\n").slice(0, 2);
      const caption = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${CELL}" height="${CAPTION}">` +
          `<rect width="100%" height="100%" fill="#101010"/>` +
          lines
            .map(
              (line, row) =>
                `<text x="4" y="${12 + row * 14}" font-family="monospace" font-size="11" fill="#eee">${escape(line)}</text>`,
            )
            .join("") +
          `</svg>`,
      );
      return [
        { input: image, left, top: top + CAPTION },
        { input: caption, left, top },
      ];
    }),
  );
  return sharp({ create: { width, height, channels: 3, background: "#202020" } })
    .composite(layers.flat())
    .png()
    .toBuffer();
}
