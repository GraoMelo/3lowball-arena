// Web Worker: Drill Bit engine runner (Lezer parser + AST rules + Lazy Import Intelligence +
// Static Differential Analysis). Imported content is only parsed as text; never executed.
import { analyzeAdvanced } from "./drillbit-engine.mjs";

self.onmessage = async ({ data }) => {
  const { id, path, text, kind } = data;
  try {
    const result = await analyzeAdvanced({ path, text, kind: kind === "notebook" ? "notebook" : "python" });
    self.postMessage({ id, result });
  } catch (e) {
    self.postMessage({ id, error: String((e && e.message) || e) });
  }
};
