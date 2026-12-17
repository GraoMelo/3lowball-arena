// Web Worker: static pre-screen of one local Python file.
// Mirrors a small, documented subset of Core Drill Bit catalog patterns; candidates
// REQUIRE dynamic validation in the Core — this worker never executes Python.
import { analyzeSource } from "./static-rules.mjs";
import { staticMetrics, LIMITS } from "./diagnostic-engine.mjs";

self.onmessage = async ({ data }) => {
  const { name, text } = data;
  try {
    if (typeof text !== "string") throw new Error("Expected text");
    const bytes = new TextEncoder().encode(text).byteLength;
    if (bytes > LIMITS.fileBytes) throw new Error(`file exceeds ${LIMITS.fileBytes} bytes`);
    const metrics = staticMetrics(text);
    const analysis = analyzeSource(text);
    self.postMessage({ name, ok: true, metrics, analysis });
  } catch (e) {
    self.postMessage({ name, ok: false, error: e.message });
  }
};
