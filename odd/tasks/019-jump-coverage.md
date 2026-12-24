# Sweep coverage for unexpected jumps
Base c68087a · perf/jump-coverage · local only

## Specs
- S1: "Optimizar la distribución de descargas durante los barridos para conservar una mejor cobertura ante saltos inesperados."
- S2: "Mantener la mejora de fluidez conseguida." "No aumentar el presupuesto de memoria."
- S3: "Probar diferentes destinos, evitando optimizar únicamente para el benchmark."
- S4: "Validar nuevamente en Chromium, Firefox y WebKit."

## Tasks
- [ ] T1 S1–S3 Test and tune sweep distribution · worker · partial, no retained change
- [ ] T2 S2–S4 Compare multiple jump sets against main in three browsers · parent · complete, L5 (measurement only)

## Log
- L1: "SIgamos con el siguiente paso propuesto"
- L2: Accepted proposal quoted above. Chromium: on 150→1100, 20/23 samples lacked the requested download vs 11–14 on 0.5.4. Compare against current main, not only 0.5.4.
- L3: Idle reorder rejected: settled windows cover the same set, startup order changes. Original exact matches 238/646 vs 239/647; alternate 466/1371 vs 442/1380. Independent readback confirmed startup risk; verifier's pnpm command failed before tests, parent coverage run passed 606 tests.
- L4: Sweep variants (23 jumps, 600–3000 frames) traded gains for regressions at other speeds. Restored main; 140 core tests passed. Tested beyond-edge fallback separately in scratch with two jump sets and three browsers.
- L5: 36/36 browser cases passed across main, idle and edge. Main → edge, 5 destinations: exact 239/647 → 247/647, mean absolute gap 28.87 → 29.21 frames. 10 alternate destinations: exact 442/1380 → 444/1368, gap 22.45 → 22.67. Aggregate requests 7173 → 7194. No consistent win; neither variant retained. No code commit.
