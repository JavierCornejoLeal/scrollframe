# Stop starting frame downloads in hidden tabs
Branch fix/hidden-downloads, base 7b48cb5. Risk: item 3 (shared loading path), item 4 (in-flight completions).

## Specs
S1. «Pausar las nuevas descargas de frames mientras el documento esté oculto.»
S2. «En 5 s con `visibilityState=hidden` se iniciaron 16 peticiones más en HTML y 21 en React (1,6 Mbps, 150 ms). Separar las que ya estaban en curso y verificar que al volver se muestra el frame correcto sin duplicar solicitudes.»

## Tasks
- [ ] T1 S1–S2 | worker | core, tests, docs | pending
- [ ] T2 S1–S2 | parent | HTML/React comparison, verification and review | pending

## Log
L1. Exacto necesitamos antes que nada tener bien revisado esos puntos antes de lanzar definitivamente scrollframe con esa version

A pesar e que aunque se suba la 1.0.0 se puede seguir actualizando

Pero demos un producto casi perfecto por decirlo de alguna manera con pocos errores

Sigamos
L2. ROADMAP.local.md:89–100. The original measurements are Core 0.9.0. Compare 0.12.0 before making claims. Idle refinement is a separate experiment.
