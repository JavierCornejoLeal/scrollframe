# Progressive preload · P0
Base: 8aedf70, perf/initial-download. Keep the pending review candidate unchanged. Experimental comparisons in temporary storage first.
Delivery: ask-on-risk, ~180 lines. Risk: item 3 (shared scheduler). No publication.

## Specs
- S1: "pon esta solucion en tareas pendientes en manera critica"
- S2: "y si podemos empezamos a resolverla como tu comentas" — progressive refinement near the viewport, prioritize movement and pause distant downloads.

- S3: "Pues teniendo esto en cuenta continuemos con la optimizacion metele canña"

## Tasks
- [x] T1 (S1) Record critical release blocker · parent · ignored local roadmap
- [x] T2 (S2) Prototype and compare against 0.5.0 and fixed startup on the same 4K-source frames · parent · scratch
- [x] T3 (S2–S3) Harden progressive loading and lifecycle locally with regression tests · worker · uncommitted pending base review
- [x] T4 (S2–S3) Compare browser behavior and memory against 0.5.0, verify locally · parent · local build L7–L9
- [ ] T5 (S2–S3) Integrate only after resolving the open base review and validating tradeoffs · blocked

## Log
- L1: "Okay, pon esta solucion en tareas pendientes en manera critica, y si podemos empezamos a resolverla como tu comentas"
- L2: 8aedf70 at 5 Mbps/100 ms after 12 s: 27 forward updates vs 80 desktop and 87–88 mobile. Compare initial batch separately from accumulated bytes. Review review-72b0190eb44d5f32 remains blocked; do not retry automatically.
- L3: Chromium, 2 trials per viewport and condition, 1.5 s forward/reverse, 900 ms hold. First scratch experiment: sample every fourth frame plus last/current, every second after 2.5 s near, all on movement. Favor nearby frames only at low speed (<0.025 frames/ms). Pause scheduling outside preload margin. Pause/resume check: 60 → 118 → 235 unique requests. 12 s restored 80 desktop and 87 mobile forward updates, but 2 s reverse reached only 79.4% and 84.5% of baseline. Rejected; preserve every-fourth coverage before local priority in the next experiment.
- L4: Second scratch prototype preserves global coverage (queue head divisible by 4 or coarse) before prioritizing nearby frames at low velocity. Same 12 Chromium runs: at 5 Mbps/100 ms, mean forward/reverse updates relative to 0.5.0 after 2 s desktop 100/97.1%, mobile 96.4/99%; after 12 s both 99.4/99.4%. At 12 s desktop 7,140,708 bytes (no savings), mobile 5,987,100 (16.1% saved). Local network at 2 s: desktop 4,833,734 and mobile 3,093,098 (~74% saved), mobile forward 78 and 88 updates vs 88, one 133 ms hold. One slow mobile run had a 150 ms hold. Pause test passed 60/118/235 unique after fixing runner cwd. T3 remains blocked: prototype only, no memory, cross-browser or lifecycle suite yet. No runtime edits.
- L5: "Pues teniendo esto en cuenta continuemos con la optimizacion metele canña". Prepare follow-up changes locally without moving HEAD, changing frozen review evidence or retrying review. T5 retains original integration gate.
- L6: Local progressive implementation and tests. Writer coded before tests, then reproduced 13 failures against the original isolated 8aedf70 and passed 57 sequence and 104 core tests on the new scheduler. Core tsc passed. No change to prior committed review target.
- L7: Isolated verifier passed all 57 sequence tests for the new uncommitted changes. Typecheck, core 104, Vitest 564 passed. In Chromium, WebKit and Firefox: start 60, away 60, return 118, scroll 235 unique requests; canvas matched 0/234/0. Desktop local draw counts forward/back: Firefox 207/206 → 200/205, WebKit 106/103 → 105/105, Chromium 90/89 → 88/89.
- L8: Twelve Chromium trials with the local build (two per configuration, 235 frames from 4K footage). Local 2 s desktop 18,665,662 → 4,833,734 bytes, mobile 11,889,714 → 3,093,098. At 5 Mbps 100 ms: 98.3–101.8% of baseline updates across direction/viewport/wait means, still only 14 forward changes on early desktop. No byte savings at 2 s; at 12 s 0% desktop, 16.1% mobile. Same peak decoded RGBA estimate (207,360,000 and 279,936,000 bytes), zero live after teardown. Peak summed Chromium family RSS local (MiB) 603.3 → 611.8 and 687.8 → 689.1; not evidence of lower process RAM. Two runs per group, shared pages may be double-counted.
- L9: Packed CLI 20/20; Playwright 55 passed, 6 Chromium-only checks skipped on Firefox/WebKit (44 s). T5 remains blocked on review-72b0190eb44d5f32. New workspace assessment could not determine a native tier due to untracked files. No commit, merge or publication.
