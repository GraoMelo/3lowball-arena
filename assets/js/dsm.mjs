// Sparse DSM over the local import graph (bounded: <=32 selected files).
// Real graph math: adjacency, Kahn topological order, cycle residue, Warshall reachability.
export function moduleName(fileName) {
  return String(fileName).split(/[\\/]/).pop().replace(/\.pyw?$/i, "");
}

export function buildDSM(files) {
  const names = files.map((f) => moduleName(f.name));
  const index = new Map(names.map((n, i) => [n, i]));
  const n = names.length;
  const adj = Array.from({ length: n }, () => new Array(n).fill(false));
  const edges = [];
  files.forEach((f, i) => {
    for (const imp of f.imports || []) {
      const top = String(imp.module || "").split(".")[0];
      if (index.has(top) && index.get(top) !== i) {
        const j = index.get(top);
        if (!adj[i][j]) { adj[i][j] = true; edges.push({ from: names[i], to: names[j] }); }
      }
    }
  });
  const outDegree = adj.map((r) => r.filter(Boolean).length);
  const inDegreeTotal = names.map((_, j) => adj.filter((r) => r[j]).length);
  // Kahn topological order: j must appear before i when i depends on j (adj[i][j]).
  // Start from modules with no dependencies (outDegree zero), alphabetical tie-break.
  const outDegreeWork = [...outDegree];
  const ready = names.map((nm, i) => [nm, i]).filter(([, i]) => outDegreeWork[i] === 0).sort();
  const topo = [];
  while (ready.length) {
    const [nm, i] = ready.shift();
    topo.push(nm);
    for (let p = 0; p < n; p++) if (adj[p][i] && --outDegreeWork[p] === 0) {
      const pos = ready.findIndex(([x]) => x > names[p]);
      ready.splice(pos < 0 ? ready.length : pos, 0, [names[p], p]);
    }
  }
  const cyclic = names.filter((_, i) => !topo.includes(names[i])).sort();
  // Transitive reachability (Warshall), bounded n<=32 selected files upstream
  const reach = adj.map((r) => [...r]);
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) if (reach[i][k]) for (let j = 0; j < n; j++) if (reach[k][j]) reach[i][j] = true;
  const reachability = names.map((nm, i) => ({ module: nm, reaches: reach[i].filter(Boolean).length + (cyclic.includes(nm) ? 1 : 0) }));
  return {
    nodes: names, matrix: adj.map((r) => r.map((v) => (v ? 1 : 0))),
    edges, outDegree, inDegree: inDegreeTotal,
    topologicalOrder: cyclic.length ? null : topo, cyclicModules: cyclic, reachability,
  };
}
