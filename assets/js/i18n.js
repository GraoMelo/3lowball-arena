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
    analysis_lede: "Triagem léxica de arquivos .py locais, computada em um Web Worker no seu dispositivo. Não executa Python, não contata servidor algum e não produz score 3lowball. É uma pré-triagem: descobertas são sugestões textuais que o Drill Bit do Core deve validar dinamicamente antes de qualquer veredito.",
    analysis_taxonomy: "Taxonomia: inventário do navegador < análise estática Drill Bit do Core < validação experimental do Fuse < validação de evidência OEP < score de desempenho confirmado SPEC-004.",
    analysis_legend: "Arquivos locais",
    analysis_files_label: "Arquivos Python",
    analysis_bounds: "Limites: até 32 arquivos · até 64 KiB/arquivo · até 512 KiB totais · Web Worker no dispositivo · nada sai da sua máquina.",
    analysis_run: "Analisar arquivos localmente",
    analysis_cancel: "Cancelar",
    analysis_status: "Nenhuma execução iniciada.",
    analysis_download: "Baixar análise JSON (sem código-fonte)",
    analysis_export: "Nomes de arquivos e descobertas aparecem na exportação; código-fonte nunca.",
    nav_arena: "Arena", nav_history: "Histórico", nav_catalog: "Catálogo", nav_about: "Sobre", nav_docs: "Documentação",
    hero_submit_1: "Envie um projeto Python.", hero_submit_2: "Veja a evidência.",
    submit_sub: "Pré-triagem estática local de projetos Python, stubs de tipo, notebooks e arquivos de empacotamento. Nada é enviado. Nada é executado.",
    pick_files: "Selecionar arquivos", pick_folder: "Selecionar pasta", import_zip: "Importar ZIP", github_import: "Importar repositório", submit_project: "ENVIAR PROJETO",
    starfall_title: "Explore o Starfall Observatory", starfall_lede: "Complemente a engenharia Python com sinais rastreáveis de governança e dependências do repositório. O Starfall recebe apenas identificadores públicos; o código-fonte não é encaminhado.",
    starfall_explore: "Explorar Starfall Observatory", starfall_governance: "Análise rápida de governança", starfall_dependencies: "Visão geral de dependências", starfall_report: "Solicitar relatório (entrada indisponível)",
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
    analysis_lede: "Triaje léxico de archivos .py locales, computado en un Web Worker en tu dispositivo. No ejecuta Python, no contacta a ningún servidor y no produce una puntuación 3lowball. Es un pre-triaje: los hallazgos son sugerencias textuales que el Drill Bit del Core debe validar dinámicamente antes de cualquier veredicto.",
    analysis_taxonomy: "Taxonomía: inventario del navegador < análisis estático Drill Bit del Core < validación experimental de Fuse < validación de evidencia OEP < puntuación de desempeño confirmada SPEC-004.",
    analysis_legend: "Archivos locales",
    analysis_files_label: "Archivos Python",
    analysis_bounds: "Límites: hasta 32 archivos · hasta 64 KiB/archivo · hasta 512 KiB totales · Web Worker en el dispositivo · nada sale de tu máquina.",
    analysis_run: "Analizar archivos localmente",
    analysis_cancel: "Cancelar",
    analysis_status: "Sin ejecución iniciada.",
    analysis_download: "Descargar análisis JSON (sin código fuente)",
    analysis_export: "Los nombres de archivo y hallazgos aparecen en la exportación; el código fuente nunca.",
    nav_arena: "Arena", nav_history: "Historial", nav_catalog: "Catálogo", nav_about: "Acerca de", nav_docs: "Documentación",
    hero_submit_1: "Envía un proyecto Python.", hero_submit_2: "Mira la evidencia.",
    submit_sub: "Pre-triaje estático local de proyectos Python, stubs de tipo, notebooks y archivos de empaquetado. Nada se sube. Nada se ejecuta.",
    pick_files: "Seleccionar archivos", pick_folder: "Seleccionar carpeta", import_zip: "Importar ZIP", github_import: "Importar repositorio", submit_project: "ENVIAR PROYECTO",
    starfall_title: "Explora Starfall Observatory", starfall_lede: "Complementa la ingeniería Python con señales trazables de gobernanza y dependencias del repositorio. Starfall recibe solo identificadores públicos; el código fuente no se reenvía.",
    starfall_explore: "Explorar Starfall Observatory", starfall_governance: "Análisis rápido de gobernanza", starfall_dependencies: "Resumen de dependencias", starfall_report: "Solicitar informe (intake no disponible)",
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
