---
"@scrollframe/core": minor
---

`fullWidth` is on unless you turn it off, as in `@scrollframe/react` and `@scrollframe/element`: the container spans the whole page.

**What to change:** if you create a `ScrollSequence` yourself and want its container to keep its own width, pass `fullWidth: false`.

It exports only what you need to use it: `ScrollSequence`, `parseManifest`, `ManifestError`, `renderStageMarkup` and their types. The pieces that the other Scrollframe packages use are now in `@scrollframe/core/internal`, which is not for anyone else and can change in any version.

**What to change:** if you import anything else, write it in your own code. Instead of `PROGRESS_CSS_VAR`, use its value, `"--sf-progress"`; instead of `renderPosterMarkup`, use `renderStageMarkup`, which has the poster inside.

The documentation says which browsers it works in: Chrome and Edge 108, Firefox 101 and Safari 15.4, or later. They are the same as before.
