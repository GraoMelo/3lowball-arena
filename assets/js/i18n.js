// H35 i18n. EN is the complete mandatory version. PT/ES dictionaries cover navigation,
// hero and section headings/CTAs; any untranslated key falls back to EN (documented fallback —
// body paragraphs remain EN until dictionaries are completed; see FINAL-WEBSITE-REPORT.md).
const DICT = {
  en: {},
  pt: {
    nav_technology: "Tecnologia", nav_evidence: "Evidência", nav_demo: "Arena (Demo)", nav_funding: "Pesquisa & Financiamento", nav_faq: "FAQ", nav_arena: "Explorar a Arena",
    hero_eyebrow: "Iniciativa DeepTech · Código aberto · Python", hero_title_a: "O software evolui.", hero_title_b: "A evidência importa.",
    hero_lede: "O 3lowball é um framework de engenharia de código aberto e independente, criado para modernizar software Python, medir desempenho e preservar a confiabilidade por meio de experimentos reproduzíveis.",
    cta_arena: "Explorar a Arena", cta_technology: "Explorar a Tecnologia", cta_funding: "Pesquisa & Financiamento",
    problem_title: "O custo oculto da evolução de software", evidence_title: "Evidência técnica verificada",
    technology_title: "Duas engines. Um método.", compute_title: "Computação além das fronteiras",
    protocol_title: "Seu código continua seu", demo_title: "O estado válido mais baixo vence",
    applications_title: "Pesquisa e aplicações", sustainability_title: "Sustentabilidade", roadmap_title: "Roteiro",
    funding_title: "Pesquisa e oportunidades de financiamento", faq_title: "Perguntas frequentes",
    final_title: "Ajude a moldar a próxima geração da engenharia Python.",
  },
  es: {
    nav_technology: "Tecnología", nav_evidence: "Evidencia", nav_demo: "Arena (Demo)", nav_funding: "Investigación & Financiación", nav_faq: "FAQ", nav_arena: "Explorar la Arena",
    hero_eyebrow: "Iniciativa DeepTech · Código abierto · Python", hero_title_a: "El software evoluciona.", hero_title_b: "La evidencia importa.",
    hero_lede: "3lowball es un framework de ingeniería de código abierto e independiente diseñado para modernizar software Python, medir el rendimiento y preservar la fiabilidad mediante experimentos reproducibles.",
    cta_arena: "Explorar la Arena", cta_technology: "Explorar la Tecnología", cta_funding: "Investigación & Financiación",
    problem_title: "El coste oculto de la evolución del software", evidence_title: "Evidencia técnica verificada",
    technology_title: "Dos motores. Un método.", compute_title: "Computación más allá de las fronteras",
    protocol_title: "Tu código sigue siendo tuyo", demo_title: "El estado válido más bajo gana",
    applications_title: "Investigación y aplicaciones", sustainability_title: "Sostenibilidad", roadmap_title: "Hoja de ruta",
    funding_title: "Investigación y oportunidades de financiación", faq_title: "Preguntas frecuentes",
    final_title: "Ayuda a dar forma a la próxima generación de la ingeniería en Python.",
  },
};
function apply(lang) {
  const dict = DICT[lang] || {};
  document.querySelectorAll("[data-i18n]").forEach((n) => {
    const key = n.dataset.i18n;
    if (!n.dataset.enText) n.dataset.enText = n.textContent; // capture EN original once
    n.textContent = dict[key] || n.dataset.enText; // EN fallback for untranslated keys
  });
  document.documentElement.lang = lang === "en" ? "en" : lang;
  try { localStorage.setItem("3lowball-lang", lang); } catch { /* private mode */ }
}
const sel = document.getElementById("lang-select");
if (sel) {
  let saved = "en";
  try { saved = localStorage.getItem("3lowball-lang") || "en"; } catch { /* ignore */ }
  if (DICT[saved]) sel.value = saved;
  apply(sel.value);
  sel.addEventListener("change", () => apply(sel.value));
}
