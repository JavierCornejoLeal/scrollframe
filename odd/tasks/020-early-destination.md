# Early destination download
perf/early-destination from 238f85c · local only · Vitest and slow mobile Playwright

## Specs
- S1: “Anticipar la descarga del destino” — “Reducir la espera cuando no está disponible.”
- S2: “no aumentar el presupuesto de memoria, no introducir retrocesos y preservar la fluidez del desplazamiento normal.”
- S3: “empezar por P0, evaluar su impacto de forma aislada y después abordar P1.”

## Tasks
- [x] T1 S1–S2 Test and prioritize missing long-jump destinations · worker + parent · 85aa3b4
- [x] T2 S1–S3 Compare repeated baseline and candidate runs · parent · 85aa3b4 validated

## Log
- L1: “De acuerdo pues sigamos avanzando”
- L2: Accepted P0 only. Baseline scratch /tmp/sf-frame-diag.CQEjefsu: cold destinations requested 170–255 ms after input. Keep easing unchanged.
- L3: 910 missing on base in the new test; 97 sequence tests and 605 suite tests green, typecheck/build/lint (26 warnings, 1 info)/size passed. Core 7857 B, element 8592 B. Writer hit HTTP 429; parent completed checks. Independent verification passed constrained checks; parent isolated probes passed 9000 frames/17 ms and rapid reversal. Native workspace assess requires untracked selection; use committed range after comparison. ABBA scratch /tmp/sf-early.1sk7HUcI.
- L4: ABBA 24/24 cases, 120 jumps. 11 matched cold destinations: request median 239→41.7 ms, visible 386→371.5 ms, paired median gain 38 ms (9/11). No reversals, peak 25. Forward distinct mean 121.5→117.2, median 123→124; unchanged stalls and identical metrics/request order in four deterministic sweep pairs. Approved review-e6e2b3762b50240a; follow-ups R2-001 fixture timing and R3-001 continuous movement. Local only.
