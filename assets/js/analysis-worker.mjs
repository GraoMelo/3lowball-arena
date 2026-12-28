// Web Worker: static pre-screen of one local Python file.
// Mirrors a small, documented subset of Core Drill Bit catalog patterns; candidates
// REQUIRE dynamic validation in the Core — this worker never executes Python.
// Accepts either `text` (string) or `buffer` (ArrayBuffer, transferable) / `bytes` (TypedArray).
import { analyzeSource } from "./static-rules.mjs";
import { staticMetrics, LIMITS } from "./diagnostic-engine.mjs";

function decodeInput(data) {
  if (typeof data.text === "string") return data.text;
  if (data.buffer instanceof ArrayBuffer) return new TextDecoder("utf-8").decode(new Uint8Array(data.buffer));
  if (ArrayBuffer.isView(data.bytes)) {
    const view = new Uint8Array(data.bytes.buffer, data.bytes.byteOffset, data.bytes.byteLength);
    return new TextDecoder("utf-8").decode(view);
  }
  throw new Error("Expected text or buffer");
}

self.onmessage = async ({ data }) => {
  const { id, name } = data;
  try {
    const text = decodeInput(data);
    const bytes = new TextEncoder().encode(text).byteLength;
    if (bytes > LIMITS.fileBytes) throw new Error(`file exceeds ${LIMITS.fileBytes} bytes`);
    const metrics = staticMetrics(text);
    const analysis = analyzeSource(text);
    self.postMessage({ id, name, ok: true, metrics, analysis });
  } catch (e) {
    self.postMessage({ id, name, ok: false, error: e.message });
  }
};
