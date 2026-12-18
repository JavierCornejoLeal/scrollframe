# Performance benchmarks P0 and P1
Branch test/performance-long from main 66bafcc. Benchmark changes only.

## Specs
- S1: "Corregir una prueba intermitente detectada en CI" — "En la PR #37 registró 195 solicitudes únicas y posteriormente comparó contra 196 solicitudes totales."
- S2: "Benchmark de vídeos largos de hasta dos minutos"
- S3: "Medir fluidez real, tiempos entre frames y tirones"
- S4: "Medir memoria durante saltos, retrocesos y desplazamientos rápidos"

## Tasks
- [ ] T1 S1 Reproduce and correct slow-network snapshot timing · parent · in progress
- [ ] T2 S2 Reproducible two-minute sequence · worker · pending
- [ ] T3 S3 Frame intervals and stalls · worker · pending
- [ ] T4 S4 Memory and transfer by interaction · worker · pending

## Log
- L1: "Hagamoslo, ponlo en tareas a realizar"
- L2: Accepted P0 and P1 from the performance proposal. CI run 50281256980 job 155088249406 saw 195/195 in the report but compared with 196 after teardown.
