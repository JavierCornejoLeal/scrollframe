# Initial download
Branch: perf/initial-download from ef66c03 (0.5.0). Local only; ask-on-risk, estimate 130 lines.
Risk: item 3 (shared sequence planner). Checks: Vitest, typecheck, packed E2E, cold browser comparison.

## Specs
- S1: "Vamos con las mejoras para rendimiento y calidad" — "Reducir la descarga inicial (recomendado)".
- S2: "Mido el consumo antes y después, optimizo la precarga sin cambiar la calidad de imagen y agrego pruebas de regresión. Dejo el resto de la fase para después."

## Tasks
- [x] T1 (S1–S2) Measure and bound pre-scroll downloads; cover behavior and document it · worker · 8aedf70 perf(core): defer frame downloads until scrolling starts
- [ ] T2 (S2) Compare cold loads, check suites and record results · parent + verifier · pending

## Log
- L1: "Vamos con las mejoras para rendimiento y calidad"
- L2: "Reducir la descarga inicial (recomendado)" — "Mido el consumo antes y después, optimizo la precarga sin cambiar la calidad de imagen y agrego pruebas de regresión. Dejo el resto de la fase para después."
- L3: Public request counts for 120/240/300 frames: 120/240/300 → 39/46/50. Writer observed RED (6 failures) then GREEN (47 sequence, 94 core tests). Scrolling still downloads all 240 frames. No encoder or frame selection changes.
- L4: 8aedf70 vs ef66c03, FFmpeg testsrc2 640x360 15 fps 16 s WebP q84, two cold contexts per engine (Chromium/WebKit/Firefox), unique URL per run to exclude late requests. Before scrolling: 240 → 46 WebPs, 2,739,962 → 504,668 image bytes. Canvas pixels matched frames 0/239/0 after settling. Chromium 60/1800 controls unchanged. No frame pacing claim.
- L5: 59 s: typecheck, core 94, Vitest 554, CLI 20, Playwright 55 passed (6 Chromium-only checks skipped on other engines). Independent verifier static inspection only, no tests due to shared Vitest cache. Native high_risk review-72b0190eb44d5f32 blocked at admission, no automatic retry. T2 remains open.
