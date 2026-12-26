---
"@scrollframe/core": patch
---

`parseManifest` now refuses a `lightSets` entry whose `base` already has a light set, or whose `dir` is already used by another set or light set, instead of silently using the first one.
