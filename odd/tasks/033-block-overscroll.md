# Block the browser bounce from the manifest
Branch feat/block-overscroll from origin/main. Additive, optional manifest field.

## Specs
- S1: "Cuando bajo asi rapido o subo como que salta la escena nose si me explico habria alguna manera de bloquear ese scroll excesivo por asi decirlo"
- S2: "El 1 en el json que aparezca como predeterminado desactivado pero que la gente pueda utilizarlo como tal"
- S3 (technical design, parent): `manifest.json` gets a top-level boolean `blockOverscroll`. The CLI always writes `"blockOverscroll": false`, so people see it. Absent = false (older manifests); a non-boolean is a ManifestError naming the field. Older cores ignore it.
  - true: while a started sequence is alive, `document.documentElement` has inline `overscroll-behavior-y: none`. It is applied in every mode, including reduced motion and Save-Data, where the engine shows only the poster.
  - `destroy()` gives back the inline value the page had. With several sequences the last one to stop restores it; stopping one twice counts once.
  - false or absent: `<html>` is never touched.
  - Regenerating over an existing sequence (`--force`) keeps a `blockOverscroll: true` the user had set in the previous manifest.
  - Why not default: it affects the whole page and disables pull-to-refresh in some mobile browsers. The README says so.

## Tasks
- [x] T1 S1–S3 core, CLI manifest, tests, README, changeset · worker
- [x] T2 S1–S3 Browser check in three engines, PR · parent

## Log
- L1: quotes in S1 and S2.
- L2: The user's screenshot shows the page background under the pinned stage at the end of the scroll: the macOS bounce, not a frame problem. Awaiting confirmation on the demo.
- L3: T1 by a worker: RED 12 failed, GREEN 706 unit tests. A page that loads two copies of core does not share the count of active sequences between them.
- L4: T2: overscroll.spec.mjs reads the style that stops the bounce (off by default, on when asked, also with reduced motion, given back when the element leaves). Full browser suite: 125 passed, 10 engine-specific skips. The bounce itself cannot be produced by a test: owner to confirm on a Mac. Element 9800 B gzip, budget 9800→10000.
