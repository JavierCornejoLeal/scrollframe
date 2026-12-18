# Byte budget for downloaded frames
Branch perf/keep-downloaded from main 6cdf233. Core engine change (packages/core).

## Specs
- S1: "Conservar los frames más cercanos mientras su tamaño total no pase de 64 MB, escalado con la memoria del dispositivo. Con frames livianos se guarda todo; con 4K pesados se comporta como ahora."
- S2: "Para evitar redescargas hay que guardar más frames comprimidos en memoria." Measure with e2e/fixture/tests/performance-long.spec.mjs before and after.

## Tasks
- [x] T1 S1 Byte-budget retention in trimDownloads with unit tests · worker · checked
- [x] T2 S2 Before/after benchmark and docs · parent · checked

## Log
- L1: "Listo el merge lanzado continuamos"
- L2: User chose "Presupuesto en bytes (recomendado)".
- L3: Explorer map: frames[index] holds Blob (offThread, Blob.size known) or HTMLImageElement (no size). KEEP_DOWNLOADED=600 fixed count (sequence.ts:33-34), trimDownloads sequence.ts:630-638 skips coarse frames and short-sequence (<=300). decodeLimit scales decoded memory by deviceMemory capped at 4 GB (sequence.ts:330-336). No unit test asserts download eviction. Baseline (3 runs): reverse refetched 543-545 frames, jumps 800-851.
- L4: Before (packaged KEEP_DOWNLOADED = 600, 3 runs): reverse 539-562 requests, all refetched (4.36-4.54 MB); jumps 1227-1245 requests, 833-853 refetched (9.88-10.02 MB); forward 968 / 7.84 MB; bitmap peak 25 frames.
- L5: Correction: first version could evict frames within 600 on heavy sequences (contradicts S1 "con 4K pesados se comporta como ahora"). Budget made additive beyond 600; RED test with 1 MB frames failed (464 refetched), then passed. pnpm test 585 passed, typecheck, lint, coverage passed.
- L6: After (3 runs, same benchmark): reverse 0 requests (was 539-562, 4.36-4.54 MB), jumps 0 requests (was 1227-1245, 9.88-10.02 MB). Forward unchanged 968 / 7.84 MB. Bitmap peak unchanged 25 frames. Jumps still show 5-6 gaps >50 ms: decode-bound, not network. Full browser suite 88 passed, 12 skipped.
