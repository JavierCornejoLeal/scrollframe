# Smoothness limits that do not fail on a slow GitHub machine
Branch ci/benchmark-baseline from 8e5f4f5. Risk: item 6 (a limit too wide would let a real regression through).

## Specs
- S1: «Recalibrar la prueba de fluidez de GitHub: su límite se ajustó con 12 ejecuciones y en máquinas lentas falla sin que haya empeorado nada.» (ROADMAP.local.md) — "Dale caña"
- S2 (parent) With the committed generator and its rule, no number by hand. It keeps leaving out the results that failed.
- S3 (parent) The published 0.5.4, which was really worse, still fails.

## Tasks
- [x] T1 S1-S3 | parent | baseline and its explanation

## Log
- L1: 59 runs from 17 branches, 472 first attempts. With the old limits 8 of 2183 checks were over, in 5 runs, all on main. 467 samples used: 5 retries and 5 with failed checks were skipped. With the new limits, 0 of 2183, those 5 included.
- L2: Negative control, Chromium, slow link: 0.5.4 fails 3 of 3 (forward 74, 76, 75 against a floor of 78; reverse p95 16 against a ceiling of 10 in the third). Today's core passes.
- L3: The price: a drop has to be larger to be noticed. For example the desktop forward sweep in Chromium goes from a floor of 69 to 58, with a median of 96. It was already noisy: 63 to 128 with the same code.
