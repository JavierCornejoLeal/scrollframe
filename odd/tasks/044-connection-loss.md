# Fewer attempts without connection, the right frame first when it is back
Branch fix/connection-loss, on top of fix/hidden-downloads. Risk: item 3 (shared loading path), item 4 (in-flight downloads on destroy).

## Specs
- S1: «Cortar la conexión durante la precarga y un salto rápido, restaurarla y verificar reintentos acotados, imagen visible durante el corte y recuperación del frame objetivo.» Measured in 0.12.0: 892-908 failed attempts in 8.5 s, and frame 118 was the 53rd request on return, drawn after 6.3-6.9 s.
- S2: «Comprobar cancelación de solicitudes, liberación de recursos y ausencia de dibujos tardíos tras volver a montar.» Measured: 6 downloads go on to the end after unmounting.
- S3 (parent) Without connection (`navigator.onLine` is false) and after 6 failures in a row, only the frame to show is asked for, until the next retry (1, 2 and 4 s) or the `online` event. When it loads, as with a service worker, the rest go on. So the nearest frame there is stays on screen, and every stored one the scroll reaches is shown.
- S4 (parent) On `online` and on every retry, the frame where the scroll is goes first, when missing. Just after `online`, and until something downloads, a retry does not wait for the other downloads: the first ones may still fail.
- S5 (parent) `destroy()` cancels the downloads in progress, with fetch and with <img> (not in Safari, see L4). So does a resize to another frame set: what they bring was already thrown away.

## Tasks
- [x] T1 S1-S5 | parent | code, tests, docs
- [ ] T2 S1-S5 | parent | browser comparison, independent verification, review

## Log
- L1: "Pero demos un producto casi perfecto por decirlo de alguna manera con pocos errores / Sigamos"
- L2: First version, browser: 44-54 failed attempts in 8.5 s, 118 first on return and drawn in 0.8 s, 0 downloads left after unmounting. Independent verification found three regressions against HEAD: a frame further away stayed on screen during the cut, partly cached pages with a service worker stopped (nothing at all with concurrency 1), and a first request that failed after `online` waited for all the others. S3 and S4 rewritten; four tests, red before.
- L3: Second version, 1084 tests; browser: 54-64 attempts, 118 first and drawn in 0.8 s. Second verification: the three regressions fixed, and a new one with connection: a missing frame (404) on screen made every missing one be asked for again and again, and the load up to 4 times longer. The retry that does not wait is now only for just after `online`. Test red before (18 requests), green after (4 at most).
- L4: Third version, browser (Chromium 159, HTML and React, 6 cuts of 8.5 s): 32-61 failed attempts against ~900, 118 first and drawn in 0.79-0.80 s against 6.3-6.9, 0 downloads after unmounting against 6. Third verification: S1-S5 met, no blocker. Accepted, R1: with a long run of frames missing on the server and an `online` event during the load, the last frame comes 1.1 to 1.8 times later (2.5 with four events). Cancelling an <img>: Firefox 159 does with `src = ""`; WebKit 27.2 does not with any of the five ways tried, so there it stays as in 0.12.0.
- L5: Three tests of the CLI editor failed once with 60 s timeouts while the computer slept (up to 889 s long); repeated awake, 71 of 71.
