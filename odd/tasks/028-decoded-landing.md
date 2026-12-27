# Decoded landing experiment
Local 0.6.0 comparison on perf/web-vitals-resume. No production edits.
## Specs
- S1 “Sigamos” — “Suavizado de llegada: evitar pequeñas congelaciones al finalizar el movimiento.”
- S2 “Continuidad visual: recuperar fotogramas intermedios sin aumentar significativamente la latencia.”
- S3 “Comparación visual antes y después: repetir exactamente estas pruebas.”
## Tasks
- [x] T1 S1–S2 Test near-target availability in an isolated candidate · scratch, parent/worker
- [x] T2 S1–S3 Compare traces, memory, downloads and visual replay · parent, local video and evidence below
## Log
- L1 Sigamos
- L2 Prior approaches P2–P5 changed download order with mixed outcomes. Evaluate the already-decoded destination instead; reject if larger jumps or lost intermediate frames outweigh gains.
- L3 Chromium slow-link baseline assertion failed (3 stalls >50 ms). Isolated trial waits 15 ms with no intermediate decoded within 8 frames of a decoded endpoint after stationary long jump (>=32). Passed first check: 0 stalls but 56→51 distinct images. Repeat before drawing conclusions.
- L4: 8/8 mobile tests passed (1,200 generated 640×360 WebPs, 5 Mbps shared, 100 ms delay, 390×844 DPR 2). Chromium ABBA, Firefox AB, WebKit BA; A = 0.6.0; B = temporary trial. Each run: forward, reverse, then five jumps. Canvas markers sampled before engine work, not physical display timestamps.
- L5: A→B per run: median settle ms / stalls >50 ms / distinct indices across jumps / largest final step / jump requests.
  - Chromium 1: 361→209 / 3→0 / 56→51 / 4→8 / 66→47
  - Chromium 2: 360→209 / 3→0 / 59→52 / 7→7 / 69→46
  - Firefox: 355→202 / 3→0 / 60→50 / 4→8 / 67→45
  - WebKit: 352→231 / 3→1 / 53→45 / 4→7 / 65→36
- L6: 12→1 stall gaps across 20 jumps per arm. Easing gaps >50 ms remained 8 per arm. No backward changes. Chromium peak live decoded bitmaps 25 on both arms; unavailable elsewhere, not a total memory measure. Jump requests 267→174; requested bytes 2,172,814→1,406,724. Forward distinct counts varied in both directions. Local untracked scrollframe-landing-028.mp4 replays first Chromium pair at 60 fps aligned by phase; decoded successfully and checked first jump.
- L7: Do not ship this trial. It improves arrival time but skips more of the approach. Try a four-frame cap in a separate experiment before considering integration.
