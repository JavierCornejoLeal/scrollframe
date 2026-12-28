# Decoded landing experiment
Local 0.6.0 comparison on perf/web-vitals-resume. No production edits.
## Specs
- S1 “Sigamos” — “Suavizado de llegada: evitar pequeñas congelaciones al finalizar el movimiento.”
- S2 “Continuidad visual: recuperar fotogramas intermedios sin aumentar significativamente la latencia.”
- S3 “Comparación visual antes y después: repetir exactamente estas pruebas.”
- S4 “Sigamos pues entonces” — “Quiero probar tres límites de llegada:” “2 fotogramas” “4 fotogramas” “8 fotogramas”
## Tasks
- [x] T1 S1–S2 Test near-target availability in an isolated candidate · scratch, parent/worker
- [x] T2 S1–S3 Compare traces, memory, downloads and visual replay · parent, local video and evidence below
- [x] T3 S4 Compare 0.6.0 and three caps on mobile · parent, scratch
- [x] T4 S2–S4 Verify visual and resource tradeoffs and report · parent, L10–L12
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
- L8: Sigamos pues entonces
- L9: 24/24 slow mobile tests passed, two rounds per browser with reversed order. Same 1,200 WebPs, 4 distinct bundles; trial sources differ only in cap. 30 jumps per configuration. Median settle for default/2/4/8: 361.4/361.6/359.4/209.4 ms.
- L10: Default / 2 / 4 / 8: stall gaps >50 ms 19/20/16/2, easing gaps >50 ms 12/12/14/12, longest hold 200/200/202/100 ms. Jump requests 416/411/398/268 and requested bytes 3375680/3340266/3226616/2170122. No wrong-way changes. Chromium peak decoded bitmaps 25 throughout.
- L11: Final changes larger than four indices: 3/3/5/15 out of 30. The cap only controls early settlement, not every natural step. Across all jumps the summed distinct nonterminal indices per jump within eight of target were 125/123/119/93. Counts and medians cross-checked from raw traces. Local scrollframe-limits-028.mp4 replays first Chromium round at 1× and 0.25×, 60 fps with 300 ms endpoint holds for comparison; decode and both modes checked.
- L12: Keep default. Caps 2 and 4 did not materially cut latency. Cap 8 cut median settle by 42% but increased large final steps. Test with real footage before treating a faster finish as better motion. No package changes.
