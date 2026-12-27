# Selective blend experiment
Scratch-only prototype on 0.6.0, same phone fixture as 029.
## Specs
- S1 “Dale” — “construir una variante experimental C y enfrentarla a la versión A con scroll manual”
- S2 “Solo cuando falte el fotograma solicitado.” “Solo si tenemos disponibles los dos fotogramas vecinos.” “Solo cuando estén separados por cuatro posiciones o menos.” “Sin incrementar las descargas.” “Recuperando inmediatamente la imagen original cuando esté disponible.”
- S3 “midiendo fluidez, CPU, memoria y posibles imágenes fantasma.”
## Tasks
- [x] T1 S1–S2 Isolate C and verify manual controls, eligible blends and real-frame recovery · scratch
- [x] T2 S3 Measure and document A/C tradeoffs · parent, L5–L8
## Log
- L1 Dale
- L2 029 B did not feel clearly better. Preserve A and leave the published package unchanged.
- L3: C built from core src with a change to draw() and its metadata only. RED on unmodified bundle, then 10/10 bracket/direction cases (span 4 yes, 5 no, one-sided no, exact frame replaces blend). Manual A/C page passed in Chromium, Firefox, WebKit (scroll, switch keeping position, reset, jump, final pixels). Scratch /var/folders/k9/247tc4717njbmftlm43lb49c0000gn/T/gpoKxbGk/tmp.GnS5G9RvKQ/consumer/ac/, served on 127.0.0.1:4188.
- L4 dale continua
- L5: 12/12 runs passed (A/C, 3 engines, 2 rounds, order alternated), 640×360 phone fixture, 390×844 DPR 2, 5 Mbps shared, 100 ms. First attempt stopped on a harness assertion that every shown index had been requested; it now covers real frames only, while blends are checked separately (inputs bracket the target, span <=4, target not decoded): 0 invalid.
- L6: A→C, mean luma error of the canvas against the frame the engine asked for (pixels >=25): forward 9.87→7.26, reverse 6.63→4.23, jumps 14.45→13.04. Edges absent from the real frame, mean pixels per sample: 94→65, 61→33, 333→306. Blur and frame-to-frame sharpness changes were not measured.
- L7: Blends were 33% / 34% / 16% of samples. Holds >50 ms over all phases 57→51; longest jump hold 150→99 ms. Median settle 344→341 ms in jumps, unchanged in sweeps. Jump requests 397→399. No backward changes.
- L8: Cost: about 100 more drawImage calls per run (~310→~415). Chromium main-thread time 0.40–0.45→0.39 s and peak 25 decoded bitmaps in both; no extra canvas. Time inside drawImage rose on WebKit (42–44→70–103 ms per run), flat on Chromium and Firefox. Desktop hardware, no CPU throttling; memory and CPU are not observable per page in Firefox and WebKit. Decision pending on the user's visual judgment; no package changes.
- L9: "Casi te diria que la C, pero es igual tampoco es super vistoso el cambio por asi decirlo". Slight preference for C, no clear visible gain: do not ship C; keep 0.6.0 behavior. Landing and blending experiments closed.
