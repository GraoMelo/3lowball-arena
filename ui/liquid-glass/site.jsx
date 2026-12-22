import React, { useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import { LiquiGlass } from "@liqui-design/glass";
import "@liqui-design/glass/styles.css";
import { LIQUI_VERSION, MAX_VISIBLE_SURFACES, SURFACES, normalizedMode, effectiveMode, materialFor } from "./policy.mjs";

// One React root owns only decorative layers. Existing controls stay in place,
// preserving native semantics, focus, listeners and the vanilla domain engine.
const html = document.documentElement;
const control = document.getElementById("glass-quality");
const status = document.getElementById("glass-runtime-status");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const reducedTransparency = matchMedia("(prefers-reduced-transparency: reduce)");
const forcedColors = matchMedia("(forced-colors: active)");
let preference = "auto";
try { preference = normalizedMode(localStorage.getItem("3lowball-material")); } catch { /* private mode */ }
if (control) control.value = preference;

function Surface({ target, material, radius }) {
  useLayoutEffect(() => {
    target.classList.add("lq-mounted");
    return () => target.classList.remove("lq-mounted");
  }, [target]);
  return <LiquiGlass className="arena-liqui-skin" aria-hidden="true"
    material={material} corner="round" radius={radius} finish="prism"
    refraction={70} bezel={18} blur={1.2} frost={0.62} saturation={1.15}
    dispersion={0} specular={material === "auto" ? 0.85 : 0}
    hairline={0.25} edgeShade={0.25} brightness={1} tintFloor={0.15} />;
}

class MaterialBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() {
    fallback();
  }
  render() { return this.state.failed ? null : this.props.children; }
}

function fallback() {
  html.dataset.liquidGlass = "fallback";
  html.dataset.glassMode = "solid";
  for (const el of document.querySelectorAll(".lq-mounted")) el.classList.remove("lq-mounted");
  if (status) status.textContent = "Solid fallback — glass unavailable. All tools remain usable.";
}

function start() {
  if (!window.ResizeObserver || !window.IntersectionObserver) {
    fallback();
    return;
  }
  const runtime = document.createElement("div");
  runtime.id = "liqui-runtime";
  runtime.setAttribute("aria-hidden", "true");
  document.body.append(runtime);
  const root = createRoot(runtime);
  const records = new Map();
  let nextId = 0;
  let pending = false;
  let previous = "";
  let discover = true;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const record = records.get(entry.target);
      if (record) record.visible = entry.isIntersecting;
    }
    schedule(false);
  }, { rootMargin: "100px" });

  function schedule(scan = true) {
    discover ||= scan;
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      try { reconcile(); } catch { fallback(); }
    });
  }

  function reconcile() {
    pending = false;
    if (html.dataset.liquidGlass === "fallback") return;
    const mode = effectiveMode(preference, {
      transparency: reducedTransparency.matches,
      contrast: forcedColors.matches,
      motion: reducedMotion.matches,
    });
    html.dataset.glassMode = mode;
    if (discover) {
      discover = false;
      for (const [el, record] of records) {
        if (!el.isConnected || !record.mount.isConnected) {
          observer.unobserve(el);
          records.delete(el);
        }
      }
      for (const el of document.querySelectorAll(SURFACES)) {
        if (records.has(el) || el.closest(".lq-mount") || el.matches("button,a,input,select,textarea,table,thead,tbody,tr,td,th")) continue;
        const mount = document.createElement("div");
        mount.className = "lq-mount";
        mount.setAttribute("aria-hidden", "true");
        mount.inert = true;
        // Append, never reparent content; details keeps its summary first.
        el.append(mount);
        records.set(el, { mount, id: ++nextId, visible: false });
        observer.observe(el);
      }
    }
    const portals = [];
    let refracting = 0;
    for (const [el, record] of records) {
      if (mode === "solid" || !record.visible || !el.getClientRects().length || portals.length >= MAX_VISIBLE_SURFACES) continue;
      const rect = el.getBoundingClientRect();
      const material = materialFor({ mode, nested: !!el.parentElement?.closest(SURFACES), area: rect.width * rect.height, refracting });
      if (material === "auto") refracting++;
      const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 20;
      portals.push({ el, record, material, radius });
    }
    const signature = mode + portals.map(p => `${p.record.id}:${p.material}:${p.radius}`).join("|");
    if (signature !== previous) {
      previous = signature;
      root.render(<MaterialBoundary>{portals.map(({ el, record, material, radius }) =>
        createPortal(<Surface target={el} material={material} radius={radius} />, record.mount, String(record.id))
      )}</MaterialBoundary>);
    }
    html.dataset.liquidGlass = "ready";
    html.dataset.liquiVersion = LIQUI_VERSION;
    if (status) status.textContent = mode === "solid" ? "Solid — reduced effects. Powered by Liqui 0.8.0." :
      `${mode === "auto" ? "Liquid Glass" : "Frost"} · Liqui 0.8.0 · local rendering; browser-dependent refraction.`;
  }

  const changes = new MutationObserver(mutations => {
    const relevant = mutations.some(m => !m.target.closest?.(".lq-mount, #liqui-runtime") &&
      (m.type === "attributes" || [...m.addedNodes, ...m.removedNodes].some(n => n.nodeType === 1 && !n.classList?.contains("lq-mount"))));
    if (relevant) schedule();
  });
  changes.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "open"] });
  for (const query of [reducedMotion, reducedTransparency, forcedColors]) query.addEventListener("change", () => schedule(false));
  control?.addEventListener("change", () => {
    preference = normalizedMode(control.value);
    try { localStorage.setItem("3lowball-material", preference); } catch { /* optional preference only */ }
    schedule(false);
  });
  window.addEventListener("hashchange", () => schedule(false));
  // Initialize even in a background tab where animation frames may be suspended.
  // Later visibility/DOM updates remain batched to one animation frame.
  reconcile();
}

try { start(); } catch { fallback(); }
