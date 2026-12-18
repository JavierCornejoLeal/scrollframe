# Quality gates: lint, coverage, size budgets
Branch chore/quality-gates-resume from main 993c97d. One PR. Risk: item 5 (CI, new dev dependencies).
Decision: Biome (one dependency, fast) as linter; formatter left off to avoid rewriting every file. Coverage with @vitest/coverage-v8. Size budgets with a no-dependency script (gzip of built entries).

## Specs
- S1: "Elegir Biome o ESLint e incorporar el chequeo a CI."
- S2: "Medir cobertura y priorizar rutas críticas sin pruebas."
- S3: "Establecer presupuestos de tamaño comprimido para core, react y element en CI."
- S4: "Hagamos tu recomendacion" — block 1 of the roadmap (code quality) first; keep every existing check.

## Tasks
- [x] T1 S1 Biome lint config, fixes, `pnpm lint` · worker · ed94cb9
- [x] T2 S2 Coverage script, report, thresholds at current level, list of critical untested paths · worker · ed94cb9
- [x] T3 S3 Size budget script and limits · worker · ed94cb9
- [x] T4 S1-S3 CI quality job required by CI passed; README CI table · worker · ed94cb9

## Log
- L1: "Hagamos tu recomendacion"
- L2: Explorer map: no lint/format config; root vitest config; tsup outputs (element IIFE minified, others not); CI ci-passed needs list must include new jobs; dependabot only github-actions.
- L3: "Continuamos con las tareas pendientes de la ultima sesion". Restored from Engram; original temporary worktree missing.
- L4: Baseline: pnpm lint, coverage and size all missing. Build gzip bytes: core 8775, react 1074, element global 7983.
- L5: Biome 3 errors to 0; 26 warnings remain advisory.
- Coverage priorities: (1) CLI generation and cleanup failure branches (generate.ts, closing.ts); (2) malformed frame set names, dimensions and viewport limits (core/manifest.ts:62–69); (3) prompt and installation failures. cli.ts is a process entry point, not exercised in-process. Original suite and typecheck passed (576 tests).
- L6: 576 tests, 98.15% statements/lines, 93.81% branches, 99.03% functions; whole-percent floors passed.
- L7: Gzip bytes: core 8779/9300, react 1074/1150, element global 7986/8400. Missing, empty and oversized fixtures rejected. Size script now included in lint.
- L8: Required quality job and README verified. Native review approved ed94cb9 (review-66aa1a2623699196). Independent verification partial: CI structure and size fixtures passed; dependency setup blocked. Parent verified fresh archive offline install, lint, coverage, typecheck, size. Remote CI not run. Follow-ups: distinguish stat errors, add persistent boundary tests, clarify coverage floor comment.
