---
"@scrollframe/core": minor
"@scrollframe/cli": minor
---

Block the page bounce from the manifest. The CLI now always writes `"blockOverscroll": false` in `manifest.json`; change it to `true` and the page no longer bounces past its top or bottom on a fast scroll, which made the scene seem to jump. While a sequence is on the page, the engine sets `overscroll-behavior-y: none` on `<html>`, also with reduced motion or Save-Data, and gives back the inline value the page had when the last one stops. It is off by default because it affects the whole page and disables pull-to-refresh in some mobile browsers. Generating again with `--force` keeps a `true` you had set. Manifests without the field behave as before, and older cores ignore it.
