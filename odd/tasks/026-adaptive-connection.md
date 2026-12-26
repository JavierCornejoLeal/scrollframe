# Connection-adaptive quality
Branch perf/adaptive-connection from origin/main bdb6c1f. Worktree .worktrees/adaptive-connection. Evaluate first; change the engine only if the evidence shows a gain without hurting fast connections.
Risk: engine behavior (item 3 if shared set selection changes for existing users); decided per task.

## Specs
- S1: "Evaluar calidad adaptativa según conexión, respetando Save-Data y movimiento reducido." (ROADMAP.local.md, sección 2, "Optimizar con evidencia")
- S2: "Usar un conjunto de menor resolución en redes lentas o con Save-Data. Cambia el motor y la calidad que se ve, así que necesita medir antes y después con el gate." (option described earlier)
- S3: "sigue con las siguientes tareas y cosas pendientes basicamente si surgen problemas lo añadiras en roadmap y la atacaras antes de avanzar"

- S4: "Conjunto liviano solo en conexión lenta (recomendado)" — "La CLI agrega un conjunto liviano por tipo de pantalla (campo opcional en el manifiesto). El motor lo elige al arrancar solo si el navegador informa una conexión lenta (Network Information API: Chrome y Android). En redes rápidas y en Safari o Firefox nada cambia." (user decision, L5)

## Tasks
- [x] T1 S1 Map how the core chooses a frame set today (viewport, DPR, Save-Data, reduced motion, slow-link signals) and what the benchmarks can measure · explorer · see L2
- [x] T2 S1–S2 Measure on the slow-link benchmark whether a lower set on constrained connections improves fluidity, and what it costs in sharpness · parent · scratch · see L3–L4
- [x] T3 S1–S2 If T2 shows a gain: implement with tests, gate and docs; else record the result · parent · gain shown (L4); user chose S4 (L5); implementation split into T4–T6
- [ ] T4 S4 Core: parse optional `lightSets`, pick the light variant at start on a slow connection, `lightSets` option, tests, core README · worker (packages/core/**)
- [ ] T5 S4 CLI: generate one light set per adaptive set, write `lightSets`, `--no-light-sets`, help, tests, README · worker (packages/cli/**, README.md)
- [ ] T6 S4 Integration: build, full test suite, CLI end-to-end output read by the new core, slow-link benchmark with and without the light set, changeset, PR · parent

## Log
- L1: "Cuando acabes sube la PR y sigue con las siguientes tareas y cosas pendientes basicamente si surgen problemas lo añadiras en roadmap y la atacaras antes de avanzar" / "Dale de vuelta continua". Parent picked the next open item of "Optimizar con evidencia" after AVIF (025).
- L2: T1 map. selectFrameSet (core manifest.ts:~108-129) uses only viewport width/height and DPR (capped at 2, SHARP_ENOUGH 0.85); the engine calls it at construction and on resize (sequence.ts:248, 379). Save-Data and prefers-reduced-motion already show the poster only, with no downloads (prefersStaticMedia, sequence.ts:139-144, 258; README:55). effectiveType, downlink, rtt and prefers-reduced-data are unused. fetchCost (EMA of per-frame download time) drives download prediction only. A set switch (handleResize) releases every frame and re-downloads the new set. The CLI makes one set per viewport class (mobile crop 0.6 up to 1296 wide at q82, tablet crop 0.8 up to 1440, desktop 1920, large 2560 for dense screens), so a phone has no lighter set to fall back to; only a dense desktop can drop from large to desktop. No public option forces a set. The slow-link benchmark serves a single 640x360 set.
- L3: T2 plan (parent, scratch /tmp/sf-adapt). Quantify the headroom before any design: the real hero clip looped to 1200 frames, cropped to the phone aspect 0.6, with the index marker, WebP q82 like the CLI phone set: the actual mobile set for this clip (648x1080, what a DPR 2 phone gets) against a DPR 1 equivalent (390x650). Slow-link mobile benchmark (long-format.mjs with LONG_SIZE and a marker scaled to WIDTH/16), 3 engines, 2 runs each.
- L4: T2 result (scratch /tmp/sf-adapt, 2 runs x 3 engines, slow-link mobile profile, all 12 passed). Real hero clip, phone crop, WebP q82: 648x1080 (25.8 MB, 21.5 KB/frame) vs 390x650 (15.2 MB, 12.7 KB/frame, -41% bytes for -63% pixels). 648 -> 390:
  - Startup: 4,433 -> 2,300 KB; startup link time 7.8-8.4 s -> 5.7-6.0 s (about 2.2 s sooner) in every engine.
  - Forward sweep: distinct frames 107-111 -> 112-124; framesAway p95 14-18 -> 5-11 (chromium 18 -> 5-6, firefox 16-17 -> 5-8, webkit 14-17 -> 8-11); on-target share similar (0.13-0.17 -> 0.13-0.27).
  - Reverse and jumps: no clear difference (reverse distinct 123-128 both; jumps 49-55 -> 53-58; jump settle identical, 290-380 ms).
  - Cost: on a DPR 2 phone, 390 wide frames are shown at half the device resolution (visibly softer).
  Conclusion: on a constrained link a lighter set starts about 2 s sooner and keeps the forward sweep 2-3x closer to the scroll; the sharpness cost is real. Any implementation needs a lighter set the CLI does not generate today, which changes the CLI output and adds an optional manifest field: a product decision.
- L5: User chose "Conjunto liviano solo en conexión lenta (recomendado)" (S4).
- L6: Design (parent, technical; binding for T4 and T5).
  - Manifest: new optional top-level array `lightSets`. Each entry: `name` (string), `dir` (string), `width`, `height` (positive integers), `base` (string: the `name` of an entry in `sets`). No `maxViewportWidth` / `maxAspectRatio`: a light set inherits them from its base. Validation: `base` must name an existing set, width and height must be smaller than the base's; otherwise ManifestError with a message naming `lightSets[i]`. Absent or empty `lightSets` = today's behavior. Older cores ignore unknown top-level keys (parseManifest maps only known fields), so old cores keep choosing among `sets` only: backward compatible. `sets` stays exactly as today.
  - Core selection: `selectFrameSet` keeps its result for `sets`; a new step substitutes the light set whose `base` equals the chosen set's name when the engine runs in light mode. The returned set carries the base's `maxViewportWidth`/`maxAspectRatio` so poster and resize logic are unchanged. Resize keeps the mode decided at start (no mid-sequence switch on connection change).
  - Light mode: new ScrollSequence option `lightSets: "auto" | "always" | "never"` (default "auto"). "auto" = slow connection reported by `navigator.connection`: `effectiveType` is "slow-2g", "2g" or "3g", or `downlink` is a number > 0 and < 5 (Mbps). No Network Information API (Safari, Firefox) = not slow. Save-Data and reduced motion keep showing the poster only (unchanged, checked first).
  - CLI: in adaptive mode (default, no --widths) every planned set gets a light set: width = even round(width × 0.6), height scaled and even, same quality and crop, name and dir `${name}-light`, `base: name`; skipped when the light width would be < 320. `--no-light-sets` disables them. With --widths: no light sets. Encoding reuses the same frame pipeline. Output and summary list the light sets.
  - The 0.6 factor comes from L4 (648 -> 390 measured). Measurement profile for T6: L3/L4 harness.
