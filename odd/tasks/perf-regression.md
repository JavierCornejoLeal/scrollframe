# Benchmark regression gate
Branch test/perf-regression from origin/main 238f85c (core 0.5.7). Worktree .worktrees/perf-regression.
Risk: item 5 (CI gate) and item 6 (a too loose gate would hide regressions silently).

## Specs
- S1: "Registrar la línea base y detectar regresiones en CI con umbrales que toleren la variación normal." (ROADMAP.local.md, sección 2)
- S2: "Línea base de los benchmarks actuales y umbrales tolerantes en CI, para que ninguna PR pierda lo que ya ganamos. Riesgo bajo y base para medir todo lo demás." (opción elegida)

## Tasks
- [x] T1 S1 Measure run-to-run variation of every benchmark metric from CI history (main and PR runs since #46) · parent · measurement only · see L3
- [ ] T2 S1–S2 Committed baseline, comparison with tolerances in the benchmark specs, a report in the CI summary, negative controls · parent · pending
- [ ] T3 S1–S2 Prove the gate on GitHub CI (passes on main, fails on an injected regression) · parent · needs push authorization

## Log
- L1: "Perfecto, bueno sigamos con las tareas de optimizacion mas criticas para seguir subiendo el nivel" — chose "Detectar regresiones en CI (recomendado)".
- L2: Explorer map: performance.spec.mjs (Chromium, budgets lines 15-24), long-sequence.mjs asserts invariants (536-562); timing, framesOnTarget, offTarget and easing metrics are report-only. No baseline file or comparison script exists; size budgets in scripts/check-size.mjs are the precedent (hand-edited constants with headroom). CI browser e2e takes ~4 min (15 min limit), retries 1. Benchmark JSON lives only inside the HTML report artifact (14 days).
- L3: T1 evidence. 12 green CI runs (50546973565 … 50654893376, perf/network-window to main 238f85c), 96 reports, all passed on first try. Extracted from the playwright-report artifacts into /tmp/sf-cal.vsms/reports/*.json, one file per report: {attachment, browser, run, report}. CI ranges of candidate gate metrics (min..max):
  - performance-long-slow (mobile, 5 Mbps): forward distinctFrames chromium 104..127, firefox 100..126, webkit 41..85; reverse 126..128 / 125..128 / 55..91; jumps 56..62 / 54..60 / 35..50. offTarget.framesAway.p95 forward 4..11 / 4..12 / 12..25, reverse 4..6 / 4..6 / 12..25. Startup requests constant 232. Published 0.5.4 locally gave forward distinct 72–75 and p95 15–19, so floors from this history catch a return to 0.5.4 in Chromium and Firefox but not in WebKit.
  - performance-long (desktop loopback): forward distinct 82..119 / 124..128 / 62..100; reverse 101..127 / 122..127 / 72..119; jumps 64..69 / 67..70 / 47..69.
  - performance-benchmark (Chromium): forwardFrames 75..97, backwardFrames 93..100; performance-slow-network forward 59..71, backward 86..96, atSweep.finished 55..56.
  - Timings (*Ms, rafMs, longestMs, framesOnTarget) vary 2–10× between runs (e.g. offTarget.longestMs 83..1367) and stay report-only.
- L4: Design (parent, technical). A committed baseline holds per attachment and browser only count metrics with a direction: floors for higher-is-better (distinctFrames, changes), ceilings for lower-is-better (startup requests, framesAway p95, bytes). Limits come from a generator script over a directory of reports: floor = floor(min × 0.85), ceiling = ceil(max × 1.15), with the observed range, sample count and run ids kept beside each limit. The harness writes every report to a results directory; a summary script turns it into a Markdown table (value, limit, observed range, pass/fail, timings as information) for the CI job summary, and CI uploads the directory as an artifact for later recalibration. Enforcement defaults on for the installed core and off (report only) when SCROLLFRAME_CORE_FILE is set, so ABBA comparisons against older cores keep working; an env override forces enforcement, which is how the negative control runs (published 0.5.4 must fail the gate in Chromium and Firefox).
