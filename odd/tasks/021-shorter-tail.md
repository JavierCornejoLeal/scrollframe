# Shorter final easing step
perf/shorter-tail from P0 85aa3b4 · local only · Vitest and mobile Playwright

## Specs
- S1: “Acortar solo el último paso (recomendado)” — “Si el destino está listo y falta un fotograma, conservar una breve pausa de desaceleración y medir cuánto se gana.”
- S2: “sin tocar el desplazamiento lento ni el suavizado configurado por quien usa la biblioteca.”
- S3: “sin provocar saltos bruscos ni recuperar el problema del retroceso.”

## Tasks
- [x] T1 S1–S3 Test and shorten the adaptive final step on long jumps · parent after worker 429 · 9c81d1b
- [x] T2 S1–S3 Measure against P0 with two jump sets and three browsers · parent · 9c81d1b
- [x] T3 S1–S3 Resolve element size blocker · parent · 9c81d1b

## Log
- L1: “Perfecto, vamos con el P1”
- L2: “Acortar solo el último paso (recomendado)” after two rounds on 85aa3b4: /tmp/sf-tail.pJC5KPMh, 24/60 eligible with 67 ms median remaining to draw. No budget changes.
- L3: New test red (5 frames held vs limit 4); initial 99 sequence tests green. P1 uses 40 ms on a ready adjacent final step after >12 frames of input. Core 7931 B; element 8653/8600 B. Sharing velocity arithmetic gave 8657 B so discarded. Browser measurements against P0 launched.
- L4: Reproduced 8653 B. Minify only nine private method names in standalone element, 8587 B. Chromium smoke via public sf-progress: 0→9→0 and disconnect. Explorer and worker unavailable (429); verifier requested probe inputs. Recreating missing benchmark evidence in /tmp/p1.0BSHrETc.
- L5: 607/607 suite, 124/124 focused, typecheck, size, lint (26 warnings, one info), diff check and node:vm five exports passed. Independent static check found no blocker; runtime not run by verifier due to isolation setup restriction. P0 A passed 3/3, P1 A/B and P0 B launched.
- L6: Mobile 100 ms / 5 Mbps, A [900,150,1100,600,37], B [731,221,1003,512,61], 12/12 passed. 30 paired jumps: median settle 356.25→334.5 ms, paired median gain 5.5 ms, 20 faster, 2 equal. Reversals 0→0; peak 25→25; jump stalls >50 ms 26→27.
- L7: 9c81d1b local. Native review-6d7804abc796b938 approved and acknowledged. R3-1 separate follow-up: compare displayed timing after interrupting an active jump with a small reversal.
