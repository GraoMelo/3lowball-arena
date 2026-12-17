// H34 interactive DEMO. All data simulated and labelled DEMO; no network, no evidence files read.
const PHASES = {
  clubs: "Clubs — Pre-flop (discovery & planning, no target execution)",
  diamonds: "Diamonds — Flop (baseline & calibration)",
  hearts: "Hearts — Turn (bounded experimentation)",
  spades: "Spades — River (confirmation, scoring, evidence)",
};
// Deterministic DEMO outcome table mirroring documented release-host facts.
function outcome(version, phase) {
  if (phase === "clubs") return { action: "CHECK", why: `${version} enters planning: static discovery only, nothing executed.` };
  if (version === "3.16") return { action: "OUT", why: "3.16 is preview/opt-in and not qualified on the release host — stays UNTESTED, never forced in." };
  if (version === "3.12") return { action: "OUT", why: "3.12 is outside the supported target policy (≥3.13 matrix) — inventoried, never seated as a competitor." };
  if (version === "3.13" || version === "3.14") return { action: "OUT", why: `${version} not installed on the release host: UNTESTED/BLOCKED — never relabelled incompatible.` };
  if (phase === "diamonds") return { action: "RAISE", why: "3.15 baseline measured with raw samples on this host (real evidence class E1/E2 from the release)." };
  if (phase === "hearts") return { action: "HEADS UP", why: "3.15 is the sole qualified survivor entering bounded DSM experimentation." };
  return { action: "CHECK", why: "River: confirmation run complete; score is recomputed from evidence — demo shows the flow, not a real score." };
}

function renderDSM(versionEl, phase) {
  const grid = document.getElementById("demo-dsm");
  if (!grid) return;
  const seed = (versionEl.length * 7 + phase.length * 13) % 11;
  grid.replaceChildren();
  for (let i = 0; i < 36; i++) {
    const cell = document.createElement("span");
    const r = Math.floor(i / 6), c = i % 6;
    if (r === c) cell.className = "on";
    else if ((i * 5 + seed) % 9 === 0) cell.className = "on";
    if (i === seed + 6) cell.className = "pick";
    grid.appendChild(cell);
  }
}

const runBtn = document.getElementById("demo-run");
if (runBtn) {
  runBtn.addEventListener("click", () => {
    const version = document.getElementById("demo-version").value;
    const phase = document.getElementById("demo-phase").value;
    const { action, why } = outcome(version, phase);
    document.getElementById("demo-action").textContent = action;
    document.getElementById("demo-why").textContent = `${PHASES[phase]}. ${why} (DEMO outcome — simulated for illustration.)`;
    document.getElementById("demo-phase-label").textContent = PHASES[phase];
    renderDSM(version, phase);
  });
}

// Drill Bit Forge DEMO cycle: simulated load index, NOT hardware temperature.
const FORGE = [
  ["Heating", 35, "#3776AB"], ["Cooling", 20, "#269E65"], ["Precision pass", 55, "#FFD343"],
  ["Jamming", 80, "#E34F59"], ["Breaking", 100, "#E34F59"], ["Recovered — precision pass", 45, "#269E65"],
];
const forgeBtn = document.getElementById("forge-run");
if (forgeBtn) {
  let timer = null;
  forgeBtn.addEventListener("click", () => {
    const label = document.getElementById("forge-state");
    const fill = document.getElementById("forge-fill");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) { const [name, pct, color] = FORGE[5]; label.textContent = `${name} — simulated load ${pct}% (DEMO)`; fill.style.width = pct + "%"; fill.style.background = color; return; }
    let i = 0;
    const step = () => {
      const [name, pct, color] = FORGE[i];
      label.textContent = `${name} — simulated load ${pct}% (DEMO, not hardware temperature)`;
      fill.style.width = pct + "%"; fill.style.background = color;
      i += 1;
      if (i < FORGE.length) timer = setTimeout(step, 850);
    };
    if (timer) clearTimeout(timer);
    step();
  });
}
