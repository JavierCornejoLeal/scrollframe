# Network-aware frame scheduling
Base dee117a (core 0.5.4) · perf/network-window · local only.
Tracking: odd/tasks/network-window.md

## Specs
- S1: "Descarga predictiva adaptada al ancho de banda. Priorizar las imágenes que probablemente necesitemos."
- S2: "Reducir solicitudes repetidas sin disparar el consumo de memoria."
- S3: "Mejorar la precisión visual en conexiones lentas sin perder capacidad de respuesta."

## Tasks
- [x] T1 S1/S3 Predict and prioritize downloads on constrained connections · worker · see L3
- [ ] T2 S2 Reduce repeated downloads within memory limits · worker · pending
- [ ] T3 S1–S3 Compare the combined result with published 0.5.4 · parent · measurement only

## Log
- L1: "De acuerdo, pues añdimos esas optimizaciones a tareas que hacer, y continuamos con las optimizaciones para estos casos y tener un producto de 10"
- L2: Approved proposals quoted above. Baseline Chromium ABBA: 1800 URLs cycling 235 WebPs, mobile 390×844 DPR 2, 5 Mbps 100 ms, 3 s startup and 2 s sweeps. Median absolute engine/canvas gap 21–22 frames forward, 10–12 reverse; scroll/canvas lag 43 and 31–32. Long desktop 297–346 repeated requests. Compare distinct updates, lag, endpoints and wrong-way changes, not exact matches alone.
- L3: T1 resumed and verified. `nextDownload` measures average download time and, when scroll speed × fetch cost ÷ concurrency > 1 after even coverage, fetches ahead of the predicted arrival position with clearance capped at 32 frames. RED observed on base sequence.ts ("when downloads fall behind a sweep…" fails); GREEN 137/137 core tests, typecheck clean. Fast-link and short-sequence guards pass on both. Simulation only; real-network confirmation is T3.
