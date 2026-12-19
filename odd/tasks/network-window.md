# Network-aware frame scheduling
Base dee117a (core 0.5.4) · perf/network-window · local only.
Tracking: odd/tasks/network-window.md

## Specs
- S1: "Descarga predictiva adaptada al ancho de banda. Priorizar las imágenes que probablemente necesitemos."
- S2: "Reducir solicitudes repetidas sin disparar el consumo de memoria."
- S3: "Mejorar la precisión visual en conexiones lentas sin perder capacidad de respuesta."

## Tasks
- [x] T1 S1/S3 Predict and prioritize downloads on constrained connections · worker · see L3
- [~] T2 S2 Reduce repeated downloads within memory limits · closed as not reproducible (L4, L5); reopen if T3 shows repeats
- [x] T3 S1–S3 Compare the combined result with published 0.5.4 · parent · measurement only · see L6

## Log
- L1: "De acuerdo, pues añdimos esas optimizaciones a tareas que hacer, y continuamos con las optimizaciones para estos casos y tener un producto de 10"
- L2: Approved proposals quoted above. Baseline Chromium ABBA: 1800 URLs cycling 235 WebPs, mobile 390×844 DPR 2, 5 Mbps 100 ms, 3 s startup and 2 s sweeps. Median absolute engine/canvas gap 21–22 frames forward, 10–12 reverse; scroll/canvas lag 43 and 31–32. Long desktop 297–346 repeated requests. Compare distinct updates, lag, endpoints and wrong-way changes, not exact matches alone.
- L3: T1 resumed and verified. `nextDownload` measures average download time and, when scroll speed × fetch cost ÷ concurrency > 1 after even coverage, fetches ahead of the predicted arrival position with clearance capped at 32 frames. RED observed on base sequence.ts ("when downloads fall behind a sweep…" fails); GREEN 137/137 core tests, typecheck clean. Fast-link and short-sequence guards pass on both. Simulation only; real-network confirmation is T3.
- L4: T2 premise not reproduced on 44e9124. e2e/fixture/tests/performance-long.spec.mjs (1200 frames 640x360, 9.69 MB, no-store) in chromium/firefox/webkit: startup 232 + forward 968 requests, all unique; reverse and jumps 0 requests, refetchedFromEarlierPhases 0. The 297–346 repeats in L2 came from an ad hoc harness not in the repo. Repeats remain only by design when far frames (>600 away) exceed 64 MB × memory share, or when no frame size is known (unit tests "lets go of heavy frames…", "without any known size…").
- L5: User chose "Cerrar T2 y pasar a T3 (recomendado)": T2 closed as not reproducible; T3 measures repeats against 0.5.4 on a slow link and reopens T2 with evidence if they appear.
- L6: T3 ABBA (new, old, old, new), Chromium, scratch copy of performance-long.spec.mjs with the core file swapped (44e9124 build vs npm 0.5.4), 390×844 DPR 2 mobile, CDP 5 Mbps / 100 ms. All 4 runs passed (endpoints, bounds). Values new | old. Forward sweep: distinct frames 123–124 | 72–73; canvas/engine gap p50 2–3 | 10–14, p95 5–6 | 16–17; on-target share 0.21–0.25 | 0.15. Reverse: distinct 127 | 107–109; gap p95 3–5 | 13–15; longest off-target stretch 783–1133 ms | 84–151 ms (canvas stays 2–5 frames from the engine instead of exact). Jumps: neutral to slightly worse; distinct 53–55 | 61, on-target 0.37 | 0.43–0.51, gap p95 225–232 | 229–264, easing gaps >50 ms 2 | 3–4. Every run: 0 wrong-way changes, 0 frames outside the asked range, 0 refetches. Easing lag unchanged (14–15 frames on sweeps). The harness is not committed.
