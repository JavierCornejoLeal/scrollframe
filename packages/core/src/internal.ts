// Only for the other Scrollframe packages, which depend on the exact version of this one: anything here
// can change or go in any release. The classes are not here: `@scrollframe/core` has the only copy, so
// that `instanceof ManifestError` works whichever package threw it.
export { captionStyles, trackCaptions } from "./captions.js";
export { frameUrl, posterUrl } from "./manifest.js";
export { STAGE_STYLE, posterImage, renderPosterMarkup } from "./poster.js";
export { PROGRESS_CSS_VAR } from "./sequence.js";
export { spanPage } from "./span.js";
