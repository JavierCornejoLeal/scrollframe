# Adaptive decode window
Base: local progressive preload on perf/initial-download at 8aedf70, sequence.ts SHA-1 65337eae64b3fd92811aeefb86a6488f9fec771d. Keep the pending review target unchanged.
Risk: item 3 (shared scheduler). Local only, ask-on-risk, ~170 changed lines.

## Specs
- S1: "De acuerdo me parece correcto procede" — "una ventana de decodificación adaptativa según la resolución, la velocidad de desplazamiento y la capacidad del dispositivo, manteniendo los resultados de fluidez que acabamos de conseguir."

## Tasks
- [x] T1 (S1) Bound decoded memory and adapt lookahead with regression tests · worker · local pending base review
- [x] T2 (S1) Compare against progressive baseline and verify browser behavior · parent + verifier · local L4–L5, uncommitted pending base review

## Log
- L1: "De acuerdo me parece correcto procede"
- L2: Reference: 235 WebPs from the playground 4K source. Chromium estimated peak live bitmaps 207,360,000 bytes desktop and 279,936,000 mobile; zero after teardown. Compare changes of image on both directions with 2 and 12 s delays at 5 Mbps and on local network. Preserve prior checks and quality. Frozen committed review review-72b0190eb44d5f32 remains blocked, no automatic retry or publication.
- L3: Real RED before implementation (10 failed / 57 passed); GREEN 67 sequence tests, 114 core, core tsc. Retained count based on 160 MB nominal RGBA scaled below 4 GB reported RAM, 6–24 frames, velocity lookahead and protected displayed/wanted frames. In-flight decodes and minimum frame count may exceed target. Local only.
- L4: Build, typecheck, 574 Vitest incl. 114 core, isolated verifier 67 sequence passed. 14 Chromium trials (153 s including build/tests). 16 GB hint, two local runs per viewport: desktop estimated peak decoded RGBA 207.36→165.89 MB; mobile 279.94→167.96 MB. Fresh Chromium family summed peak RSS 603→564 MiB desktop, 689→573 MiB mobile; mean decodes 445.5→450.5 and 444.5→459. 2 GB hint only (not real hardware), one local run per viewport: mobile 279.94→89.58 MB, 444→464 decodes. No bitmap left after destroy. Six conditions (local 2 s, 5 Mbps 100 ms 2/12 s; both viewports) achieved 99.4–101.2% of progressive baseline mean image changes by direction. Slow early desktop still only 14 forward updates. Local startup bytes unchanged. No integration: prior review blocked, native assess could not classify dirty workspace with untracked files.
- L5: Three engines matched pixels at 0/234/0, 60 → 60 paused → 118 → 235 unique requests. No smoothing: 99.4–101.1% mean update ratios (103 s with pixel checks). Packaged CLI 20 passed, Playwright 55 passed and 6 Chromium-only checks skipped in Firefox/WebKit (42 s). T2 verified locally, not committed or published.
