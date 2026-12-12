import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { type IncomingMessage, type ServerResponse, createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";
import { Schema } from "effect";
import { EntryShard } from "../../src/seo/page-data.ts";
import { entryShardUrl, framesUrl, siteUrl } from "../../src/seo/shards.ts";
import { parseEntityPath } from "../../src/seo/site.ts";
import { entityHtml, FramesFile, SiteFile } from "../../src/seo/worker.ts";
import { readJson } from "../read-json.ts";

export interface PreviewServer {
  readonly origin: string;
  readonly stop: () => Promise<void>;
}

const VITE = fileURLToPath(new URL("../../node_modules/vite/bin/vite.js", import.meta.url));

// `vite preview` of a built folder, started as a direct child so it is stopped by its own PID.
// It sends `Cache-Control: no-cache` and no compression, so warm starts revalidate every file.
export async function startPreview(dist: string, port: number): Promise<PreviewServer> {
  const child: ChildProcess = spawn(
    process.execPath,
    [
      VITE,
      "preview",
      "--outDir",
      dist,
      "--port",
      String(port),
      "--strictPort",
      "--host",
      "127.0.0.1",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  const pid = child.pid;
  if (pid === undefined) throw new Error("vite preview did not start");
  let output = "";
  child.stdout?.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr?.on("data", (chunk: Buffer) => (output += chunk.toString()));
  const origin = `http://127.0.0.1:${port}`;
  const stop = async () => {
    if (child.exitCode !== null) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    process.kill(pid);
    await Promise.race([exited, sleep(5000)]);
  };
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`vite preview exited: ${output}`);
    try {
      const response = await fetch(`${origin}/atlas.json`);
      if (response.ok) return { origin, stop };
    } catch {}
    await sleep(200);
  }
  await stop();
  throw new Error(`vite preview did not answer on ${origin}: ${output}`);
}

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json",
};
const COMPRESSED = new Set([".html", ".js", ".css", ".json", ".svg", ".xml", ".txt", ".map"]);

// The `_headers` rules of the build: a path pattern with `*` and the headers it adds.
function readHeaders(dist: string): ReadonlyArray<{
  readonly pattern: RegExp;
  readonly headers: ReadonlyArray<readonly [string, string]>;
}> {
  const file = join(dist, "_headers");
  if (!existsSync(file)) return [];
  const rules: Array<{ pattern: RegExp; headers: Array<readonly [string, string]> }> = [];
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (line.trim() === "" || line.trim().startsWith("#")) continue;
    if (/^\s/.test(line)) {
      const [name, ...value] = line.trim().split(":");
      if (name !== undefined) rules.at(-1)?.headers.push([name.trim(), value.join(":").trim()]);
    } else {
      const source = line
        .trim()
        .replaceAll(/[.+?^${}()|[\]\\]/g, "\\$&")
        .replaceAll("*", ".*");
      rules.push({ pattern: new RegExp(`^${source}$`), headers: [] });
    }
  }
  return rules;
}

// Pre-render the selected Worker pages so the browser opens the correct region behind the dialog.
function workerPage(dist: string, path: string): string | undefined {
  const read = (file: string): unknown => readJson(join(dist, file));
  const { site, origin } = Schema.decodeUnknownSync(SiteFile)(read(siteUrl("/")));
  const address = parseEntityPath(path, site);
  if (address === undefined || !site.workerTypes.includes(address.type)) return undefined;
  const frames = Schema.decodeUnknownSync(FramesFile)(read(framesUrl("/", address.lang)));
  const shard = Schema.decodeUnknownSync(EntryShard)(read(entryShardUrl("/", address)));
  const entry = shard[address.slug];
  if (entry === undefined || typeof entry === "string")
    throw new Error("missing Worker entry: " + path);
  return entityHtml(frames, origin, entry);
}

export async function startStatic(
  dist: string,
  port: number,
  paths: ReadonlyArray<string | undefined> = [],
): Promise<PreviewServer> {
  const rules = readHeaders(dist);
  const packed = new Map<string, { readonly body: Buffer; readonly etag: string }>();
  const resolveFile = (pathname: string): { file: string; status: number } | undefined => {
    const clean = normalize(decodeURIComponent(pathname)).replaceAll("\\", "/");
    if (clean.includes("..")) return undefined;
    const candidates = clean.endsWith("/")
      ? [`${clean}index.html`, `${clean.slice(0, -1)}.html`]
      : [clean, `${clean}.html`, `${clean}/index.html`];
    for (const candidate of candidates) {
      const file = join(dist, candidate);
      if (packed.has(file) || (existsSync(file) && statSync(file).isFile()))
        return { file, status: 200 };
    }
    return { file: join(dist, "404.html"), status: 404 };
  };
  const pack = (file: string, html?: string) => {
    let entry = packed.get(file);
    if (entry === undefined) {
      const raw = html === undefined ? readFileSync(file) : Buffer.from(html);
      const body = COMPRESSED.has(extname(file))
        ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } })
        : raw;
      entry = { body, etag: `"${createHash("sha1").update(raw).digest("hex").slice(0, 16)}"` };
      packed.set(file, entry);
    }
    return entry;
  };
  // Compressed ahead, so no first request waits on the compressor.
  for (const path of paths) {
    if (path === undefined || existsSync(join(dist, path + ".html"))) continue;
    const html = workerPage(dist, path);
    if (html !== undefined) pack(join(dist, path + ".html"), html);
  }
  for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && COMPRESSED.has(extname(entry.name)) && !entry.name.endsWith(".map")) {
      pack(join(entry.parentPath, entry.name));
    }
  }
  const handle = (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? "/", "http://x");
    const found = resolveFile(url.pathname);
    if (found === undefined || (!packed.has(found.file) && !existsSync(found.file))) {
      response.writeHead(404).end();
      return;
    }
    const ext = extname(found.file);
    const entry = pack(found.file);
    const headers: Record<string, string> = {
      "Content-Type": TYPES[ext] ?? "application/octet-stream",
      ETag: entry.etag,
      "Cache-Control": "public, max-age=0, must-revalidate",
    };
    for (const rule of rules) {
      if (rule.pattern.test(url.pathname))
        for (const [name, value] of rule.headers) headers[name] = value;
    }
    if (COMPRESSED.has(ext)) headers["Content-Encoding"] = "br";
    if (request.headers["if-none-match"] === entry.etag && found.status === 200) {
      response.writeHead(304, headers).end();
      return;
    }
    headers["Content-Length"] = String(entry.body.length);
    response
      .writeHead(found.status, headers)
      .end(request.method === "HEAD" ? undefined : entry.body);
  };
  const server = createServer(handle);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    origin: `http://127.0.0.1:${port}`,
    stop: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
