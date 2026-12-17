// Web Worker: static pre-screen of one project file (Python source, stub, Cython, or notebook
// code cells). Never executes imported code; no network, no storage.
import { analyzeSource } from "./static-rules.mjs";

function metrics(text) {
  const bytes = new TextEncoder().encode(text).byteLength;
  const lines = text ? text.replace(/\r\n?/g, "\n").split("\n") : [];
  if (lines.at(-1) === "") lines.pop();
  let blank = 0, commentLike = 0, leadingTab = 0, maxLineLength = 0;
  for (const l of lines) {
    const t = l.trim();
    if (!t) blank++; else if (t.startsWith("#")) commentLike++;
    if (/^ *\t/.test(l)) leadingTab++;
    maxLineLength = Math.max(maxLineLength, l.length);
  }
  return { bytes, lines: lines.length, blank, commentLike, leadingTab, maxLineLength };
}

self.onmessage = ({ data }) => {
  const { id, kind, text } = data;
  try {
    let source = String(text ?? "");
    let extra = {};
    if (kind === "notebook") {
      let nb;
      try { nb = JSON.parse(source); } catch { self.postMessage({ id, ok: false, error: "Invalid notebook JSON" }); return; }
      const cells = Array.isArray(nb.cells) ? nb.cells : [];
      const codeCells = cells.filter((c) => c && c.cell_type === "code");
      source = codeCells.map((c, i) => {
        const s = Array.isArray(c.source) ? c.source.join("") : String(c.source ?? "");
        return `# --- notebook cell ${i + 1} ---\n${s}\n`;
      }).join("\n");
      extra = {
        notebookCells: cells.length, codeCells: codeCells.length,
        kernel: (nb.metadata && nb.metadata.kernelspec && nb.metadata.kernelspec.name) || null,
        language: (nb.metadata && nb.metadata.language_info && nb.metadata.language_info.name) || null,
      };
    }
    const analysis = analyzeSource(source);
    self.postMessage({ id, ok: true, metrics: metrics(source), analysis, extra, sourceBytes: new TextEncoder().encode(String(text ?? "")).byteLength });
  } catch (e) {
    self.postMessage({ id, ok: false, error: String((e && e.message) || e) });
  }
};
