# PageSpeed gives a score also when only the sequence is on screen
Branch fix/pagespeed-lcp from origin/main (0.12.0). Risk: item 6 (what it fixes depends on Chrome's heuristics) and the loading order of every page.

## Specs
- S1: "quiero probar metricas dentro de pagespeed, pasa que la ultima vez [...] el rendimiento no aparecia por problemas de LCP" / "¿Metemos el arreglo de PageSpeed antes de la 1.0.0?" — "si"
- S2: "Priorizar la fluidez y recomendar un título (recomendado)" — "No forzar la medición de Chrome. Documentar un ejemplo con título visible desde el inicio. Sin texto, PageSpeed podría seguir sin dar nota."

## Tasks
- [~] T1 S1 · worker · prototype dropped, no commit
- [x] T2 f2eb0c7 S1–S2 · parent · document visible heading, verify unchanged runtime

## Log
- L1: quotes in S1. The user's playground scores 99-100 today because its pages have text (2026-12-31).
- L2: One measurement misled twice: the same page gave an LCP or not by chance. Every claim here comes from 6 to 12 repetitions, in Chromium 159.
- L3: "continua". First prototype, not accepted: Lighthouse 12 local (six each) HTML NO_LCP → 100, SSR React NO_LCP → 96. 20 Mbps early scroll without title: median distinct frames 70 → 67 in seven runs per side. S6 and S8 remain open: gzip 8842/8700 core, 11918/11800 element; do not raise limits. Check cleanup, timeout and existing inline styles before review.
- L4: "Priorizar la fluidez y recomendar un título (recomendado)". Supersedes the automatic fix. Throttled Chromium: 8/8 H1 already on main; client frame requests delayed 1933 → 2962 ms in prototype. No runtime or budget changes.
- L5: README snippet in Chromium at 412×823: H1 at zero body margin; H1 then IMG at 8px. Both recorded LCP. No live PageSpeed score claimed. Build and original size gates passed. Packages, e2e and scripts unchanged from release SHA 7b48cb5.
