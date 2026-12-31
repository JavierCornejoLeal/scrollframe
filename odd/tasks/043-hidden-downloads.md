# Stop starting frame downloads in hidden tabs
Branch fix/hidden-downloads, base 7b48cb5. Risk: item 3 (shared loading path), item 4 (in-flight completions).

## Specs
S1. «Pausar las nuevas descargas de frames mientras el documento esté oculto.»
S2. «En 5 s con `visibilityState=hidden` se iniciaron 16 peticiones más en HTML y 21 en React (1,6 Mbps, 150 ms). Separar las que ya estaban en curso y verificar que al volver se muestra el frame correcto sin duplicar solicitudes.»

## Tasks
- [x] T1 S1–S2 | worker | core, tests, docs | 833805f
- [x] T2 S1–S2 | parent | HTML/React comparison, verification and review | 1483159

- [x] T3 S2 | worker | prioritize a missing target on return, verify in browser | 1483159

## Log
L1. Exacto necesitamos antes que nada tener bien revisado esos puntos antes de lanzar definitivamente scrollframe con esa version

A pesar e que aunque se suba la 1.0.0 se puede seguir actualizando

Pero demos un producto casi perfecto por decirlo de alguna manera con pocos errores

Sigamos
L2. ROADMAP.local.md:89–100. The original measurements are Core 0.9.0. Compare 0.12.0 before making claims. Idle refinement is a separate experiment.
L3. 833805f: 1068 tests; typecheck, lint, build and size passed. Independent scratch probes red on base, green on change. Isolated pnpm failed before running tests (no TTY); parent independently ran local Vitest: 122 passed. Native review approved, advisory R3-001 about missing targets.
L4. Chromium 159, 390×844, 1.6 Mbps/150 ms, ~5.1 s hidden after first canvas frame, 6 in flight. Baseline 42/44/42 HTML, 41/40/39 React new frame starts. Candidate 0/0/0 each, no duplicates, frame 234 drawn on return.
L5. Additional real-tab check failed: after 5 s visible at index 118/235 with incomplete coverage, HTML still showed 116. Prioritize only the fresh destination on visibility restoration, once, without changing ordinary scrolling. Keep concurrency, failed-frame backoff and distance behavior.
L6. With 833805f the request for 118 started 6.1 s after the return, against 1.1-1.3 s in 0.12.0: the pause left the coverage pass for after it. Hence T3.
L7. First version of T3 (a saved index) failed an independent verification: a download that ended before the render on return used the old order (96), and a saved 118 outlived a pause by distance. Now a flag read against the current scroll, and no download starts until that render. Both tests red before, green after. Second verification: S1 and S2 met, 180 random event orders, no way found for downloads to stay stopped.
L8. 1483159, Chromium 159, HTML and React: 12 of 12 tab switches with 0 new requests while hidden, none repeated and the right frame drawn. Missing 118: asked for 1-2 ms after the return, received at 740-750 ms. Native review approved without findings.
