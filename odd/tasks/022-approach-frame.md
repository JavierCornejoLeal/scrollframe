# P2 approach frame
Isolated experiment against P1 9c81d1b · local only

## Specs
- S1: “Anticipar la descarga de un fotograma intermedio cercano al destino cuando este ya esté disponible.” “893 ──────► 897 ──────► 900”
- S2: “No aumentar las descargas simultáneas.” “No incrementar el presupuesto de memoria.” “No modificar el suavizado.” “No recuperar los retrocesos visuales.”
- S3: “implementar P2 como experimento aislado y medirlo contra P1.”

## Tasks
- [x] T1 S1–S2 Test one approach request in isolation · parent · experimental
- [x] T2 S2–S3 Compare P1 and P2 mobile jumps · parent · experimental

## Log
- L1: “Vale, me parece una buena idea continuemos”
- L2: /tmp/sf-bridge.UnHWcIUG from 9c81d1b. Leave the unrelated uncommitted reversal test alone. P1 showed missing intermediate downloads dominating 18 multi-frame final stalls.
- L3: Scratch P1 red (897 not requested); P2 green 8/8 constrained tests. Prioritize a missing frame three before the downloaded destination when jump is active, gap >3 and measured fetch cost <240 ms. Unchanged six slots, smoothing and memory bounds. Explorer unavailable HTTP 429. Started alternating 24 mobile cases.
- L4: Sequence 100/100. Core 7982 B; element 8630 B initially, 8592 B after extending standalone private-name minification to decodeWindow, trimDecoded, trimDownloads, handleOnline, handleResize, pickSet in scratch. VM exposes all five names.
- L5: Independent constrained checks 8/8. Extended scratch regression to both directions, monotonic paint from first step and visible 897/403; focused pass. No direct boundary test at 240 ms.
- L6: P1/P2 alternating 24/24 cases, 60 jumps each. 855 requests each, zero reversals, peak 25. Approach seen 42→48. Stalls >50 ms 60→61 (7453→7080 ms); >150 ms 17→13. Final stalls 21→23 (3286→3357 ms). Paired median settle gain −0.7 ms. Median final gap for 900: 197.6→104.5 ms, 600: 14.9→85 ms, 1100: 21.8→90.5 ms. Mixed evidence: do not promote the fixed three-frame heuristic. Scratch only, no production commit. Consider testing an approach frame only when nearby coverage is sparse.
