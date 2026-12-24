# Performance benchmarks P0 and P1
Branch test/performance-long from main 66bafcc. Benchmark changes only.

## Specs
- S1: "Corregir una prueba intermitente detectada en CI" — "En la PR #37 registró 195 solicitudes únicas y posteriormente comparó contra 196 solicitudes totales."
- S2: "Benchmark de vídeos largos de hasta dos minutos"
- S3: "Medir fluidez real, tiempos entre frames y tirones"
- S4: "Medir memoria durante saltos, retrocesos y desplazamientos rápidos"

## Tasks
- [x] T1 S1 Reproduce and correct slow-network snapshot timing · parent · 72886f8
- [x] T2 S2 Reproducible two-minute sequence · worker · checked
- [x] T3 S3 Frame intervals and stalls · worker + parent · checked
- [x] T4 S4 Memory and transfer by interaction · worker + parent · checked

## Log
- L1: "Hagamoslo, ponlo en tareas a realizar"
- L2: Accepted P0 and P1 from the performance proposal. CI run 50281256980 job 155088249406 saw 195/195 in the report but compared with 196 after teardown.
- L3: Real late fetch (frame 149) reproduced 200/200 vs 201/201 failure before the fix; passed after. Duplicate frame 0 still rejected (201 requests, 200 unique). Both original Chromium benchmarks passed.
- L4: First Chromium run passed: 1200 unique 640x360 WebPs, 120 s at 10 fps; 9,687,710 bytes, 232 startup requests.
- L5: Three sequential Chromium runs passed. Sweeps: 135 distinct frames per direction, frame-change p50 16.7 ms, one >50 ms gap each (83-101 ms). Jumps: 5 gaps >50 ms, ~100 ms, settle 485-547 ms. Bitmap peak 25 frames (23.04 MB), all closed at teardown. Reverse refetched 543-545 frames and jumps 800-851, because frames beyond KEEP_DOWNLOADED=600 are dropped.
- L6: Negative control: an injected 180 ms main-thread stall appeared as frameChangeMs max 180.7, jankOver50Ms 2, rafOver50Ms 1. An uncounted bitmap close failed the teardown check (closed 0 vs created 2497). Timing remains diagnostic, not a CI threshold.
