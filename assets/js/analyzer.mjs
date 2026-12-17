// Web Worker (same-origin): computes staticMetrics off the main thread. No execution, no I/O.
import { staticMetrics } from "./diagnostic-engine.mjs";
self.onmessage = ({ data }) => {
  try { self.postMessage({ result: staticMetrics(data) }); }
  catch (e) { self.postMessage({ error: e.message }); }
};
