# Sparse approach preload
Scrollframe Core · perf/shorter-tail · baseline 9c81d1b

## Specs
- S1: “De acuerdo pues pongamonos con ello” — “precarga adaptativa para reducir las pausas en saltos largos”
- S2: “sin aumentar el consumo de memoria ni las descargas simultáneas.”
- S3: “dejemos de lado todo lo de playground para ese repositorio como tal”

- S4: “cambiar la prioridad de los fotogramas que ya tenemos previsto descargar, en lugar de ampliar la cobertura.”

- S5: “decidir qué fotograma necesitaremos antes de que quede libre la siguiente plaza, sin cancelar peticiones ni aumentar la concurrencia.”

## Tasks
- [x] T1 S1–S3 Test sparse approach scheduling in isolation · parent · experiment
- [x] T2 S1–S3 Compare stalls and budgets with P1 before promotion · parent · experiment

- [x] T3 S1–S4 Compare in-window reordering against P1 · parent · experiment

- [x] T4 S1–S3, S5 Compare predictive scheduling against P1 · parent · experiment

## Log
- L1: “De acuerdo pues pongamonos con ello”
- L2: P2 increased final stalls from 21 to 23 in 60 jumps. Keep reversal tests separate.
- L3: /tmp/sf-sparse.3UnBnvzP, P1 misses approach, P2 unnecessarily asks for 249 when 246 and 252 are ready. P3 checks six preceding slots (including in-flight) before asking. Both tests green. Explorer 429.
- L4: P1 vs P3, 16 deterministic jumps each at 50/100/150/200/300 ms, 60 Hz. 80 jumps per variant. Final holds >50 ms 48→45 (100 ms case 7→8), jumps with any hold >150 ms 50→38. Total final hold steps 762→662, total settle steps unchanged 1724, requests 2456→2454. 106/106 sequence tests in scratch. No browser server.
- L5: Instrumented traces matched both originals. Max simultaneous requests 6, peak decoded before trim 25. Peak retained frames by latency 718/378/280/226/145 → 715/377/280/228/145; not a byte measurement. Original standalone 8655 B exceeds 8600; methods-only 8605, alternate loop 8603. Original with additional private member mangling 8589 B; Core 8018 B, React 1074 B. No limit changes.
- L6: Do not promote: extra retained frames at 200 ms, some longer final holds at 100 ms. No production changes. Scratch compare.mjs and m1/m3 copies in /tmp/sf-sparse.3UnBnvzP. Next hypothesis: reprioritize only an already planned frame instead of extending coverage.
- L7: “Vale, de acuerdo me parece correcto”
- L8: P4 106/106 sequence tests. Reprioritizing within 180 ahead changes request sets in 35/80 jumps. Jumps with holds >150 ms 50→39, final holds >50 ms 48→45. At 200 ms retained frames 226→228. No promotion.
- L9: Strict batch-only variant 5/5 simulation cases. Identical sets in all 80 jumps, 2456 requests, peak 6 parallel and 25 decoded. No eligible reorder, unchanged stalls. During jumps at 150–300 ms only single-request batches observed. No production edits. Scratch control4.log, m4.log, strict4.log, checkids.mjs in /tmp/sf-sparse.3UnBnvzP.
- L10: “Me parece intenrasante prosiga”
- L11: P5 adaptive projection passed 106/106 simulation tests and a separate reversal case (six pending downloads completed). Fixed 32 ms projection failed anticipation. Across 80 simulated jumps at 60 Hz P1→P5: holds >150 ms in 50→46 jumps, final holds >50 ms 48→48, settle ticks 1724→1725, requests 2456→2454, peak parallel 6 and decoded 25 unchanged. Retained frame counts never higher across five profiles; not byte measurements. Request sets differed on 30 jumps. At 100 ms the final hold for 980 went from 3 to 14 ticks. No promotion: regressions outweigh modest gains. Scratch m5.log and reverse5 in /tmp/sf-sparse.3UnBnvzP.
