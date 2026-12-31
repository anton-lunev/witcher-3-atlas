import { Schema } from "effect";
import { largeFiles, type Decode, type Decoded } from "./manifest-files.ts";

const decoders = new Map<keyof typeof largeFiles, (text: string) => unknown>();

self.onmessage = ({ data, ports }: MessageEvent<Decode>) => {
  let decode = decoders.get(data.file);
  if (decode === undefined) {
    decode = Schema.decodeSync(Schema.fromJsonString(largeFiles[data.file]));
    decoders.set(data.file, decode);
  }
  let reply: Decoded;
  try {
    const value = decode(data.text);
    reply = { json: JSON.stringify(value) };
  } catch (issue) {
    if (!Schema.isSchemaError(issue)) throw issue;
    reply = { issue: String(issue) };
  }
  ports[0]?.postMessage(reply);
};
