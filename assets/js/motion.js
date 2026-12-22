// H31/H61 motion: reveal-on-scroll, counters, progress bar, mobile nav. Native only; reduced-motion safe.
document.documentElement.classList.add("js");
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function animateCount(node) {
  if (node.dataset.done) return;
  node.dataset.done = "1";
  const target = Number(node.dataset.count || 0);
  if (reduced || target === 0) { node.textContent = String(target); return; }
  const t0 = performance.now(), dur = 1200;
  (function tick(now) {
    const p = Math.min(1, (now - t0) / dur), eased = 1 - Math.pow(1 - p, 3);
    node.textContent = String(Math.round(target * eased));
    if (p < 1) requestAnimationFrame(tick);
  })(t0);
}

if (typeof window.IntersectionObserver === "function") {
  const revealIO = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add("in");
      e.target.querySelectorAll("[data-count]").forEach(animateCount);
      if (e.target.dataset.count) animateCount(e.target);
      revealIO.unobserve(e.target);
    }
  }, { threshold: 0.08, rootMargin: "0px 0px 12% 0px" });
  document.querySelectorAll(".reveal, [data-count]").forEach((n) => revealIO.observe(n));
} else {
  document.querySelectorAll(".reveal").forEach((n) => n.classList.add("in"));
  document.querySelectorAll("[data-count]").forEach((n) => { n.textContent = n.dataset.count; });
}
if (reduced) document.querySelectorAll("[data-count]").forEach((n) => { n.textContent = n.dataset.count; });

const bar = document.getElementById("progress");
let ticking = false;
window.addEventListener("scroll", () => {
  if (ticking || !bar) return; ticking = true;
  requestAnimationFrame(() => {
    const h = document.documentElement;
    const max = h.scrollHeight - h.clientHeight;
    bar.style.width = (max > 0 ? (h.scrollTop / max) * 100 : 0) + "%";
    ticking = false;
  });
}, { passive: true });

const toggle = document.getElementById("nav-toggle");
const nav = document.getElementById("site-nav");
if (toggle && nav) {
  toggle.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(open));
  });
  nav.addEventListener("click", (e) => {
    if (e.target.closest("a")) { nav.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); }
  });
}
