import { Schema } from "effect";
import { largeFiles, type Decode, type Decoded } from "./manifest-files.ts";

self.onmessage = ({ data, ports }: MessageEvent<Decode>) => {
  const schema = largeFiles[data.file];
  let reply: Decoded;
  try {
    const value = Schema.decodeSync(Schema.fromJsonString(schema))(data.text);
    reply = { json: JSON.stringify(value) };
  } catch (issue) {
    if (!Schema.isSchemaError(issue)) throw issue;
    reply = { issue: String(issue) };
  }
  ports[0]?.postMessage(reply);
};
