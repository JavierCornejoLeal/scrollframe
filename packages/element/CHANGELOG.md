# @scrollframe/element

## 0.14.0

### Minor Changes

- 27b20e5: Sharp when the scroll stops. On a slow connection the lighter frames follow the scroll, and once it stops the frame on screen is shown in full quality. Screens that get the frames of `--4k` move with the 2560 px ones, which are more fluid, and stop on the 3840 px one.

  It is one more picture for each stop, and moving again cancels it. Sequences made with `--widths`, and fast connections on other screens, download the same as before.

### Patch Changes

- Updated dependencies [27b20e5]
  - @scrollframe/core@0.14.0

## 0.13.0

### Minor Changes

- 6f4b1a4: `sf-from="30"` is now `30%`. Without the sign it used to count as the end of the scroll, so the text was never seen. `1` is still the end, and numbers from 0 to 1 are as before.

  A `manifest.json` whose `padding` is not a whole number is now an error. The command never writes one.

### Patch Changes

- Updated dependencies [6f4b1a4]
  - @scrollframe/core@0.13.0

## 0.12.1

### Patch Changes

- Updated dependencies [32cf61b]
- Updated dependencies [833805f]
  - @scrollframe/core@0.12.1

## 0.12.0

### Patch Changes

- f25601c: It brings the exact version of `@scrollframe/core` it was made with, so installing one can never leave it with a different one. The documentation says which browsers it works in: Chrome and Edge 108, Firefox 101 and Safari 15.4, or later. They are the same as before.

  **What to change:** nothing. If your project also installs `@scrollframe/core`, update both together.

- Updated dependencies [f25601c]
  - @scrollframe/core@0.12.0

## 0.11.1

### Patch Changes

- c3cb0af: The plain HTML example in the README loads the current version from the CDN. It pointed to 0.2, which does not know `sf-from`, `sf-to` or `sf-effect`.

## 0.9.0

### Minor Changes

- f473104: Text effects, and shorter names for texts that come and go.

  **If you used these texts in 0.8.0, rename two attributes:** `data-sf-from` is now `sf-from`, and `data-sf-to` is now `sf-to`. The old names no longer work: a text that keeps them is always visible. To keep the look of 0.8.0, add `sf-effect="fade"`.

  Texts now move with the page by default: they come up from the bottom, stop in their place and leave through the top. `sf-effect`, on a text or on the whole sequence, picks another way: `rise`, `fade`, `slide`, `zoom`, `blur`, `words` or `reveal`. Effects are inline styles that add to the page's own CSS, go away once the text is in place and never change the HTML; with reduced motion texts only switch. The React component takes `sf-effect` too. A `<scroll-sequence>` that spans the page now clips what sticks out sideways (`overflow-x: clip`).

### Patch Changes

- Updated dependencies [f473104]
  - @scrollframe/core@0.9.0

## 0.8.0

### Patch Changes

- Updated dependencies [3885faa]
  - @scrollframe/core@0.8.0

## 0.7.0

### Minor Changes

- 0af1466: Texts tied to a stretch of the scroll. Any element inside a sequence can carry `data-sf-from` and `data-sf-to` (`"30%"` or `".3"`): it fades in and out inside that stretch, in React, Vue, Angular and plain HTML, with no CSS to write. With reduced motion it switches without fading, and it also works when only the poster is shown. Hidden texts take no clicks, stay available to screen readers and show themselves when a link or button inside gets focus. Sequences without these attributes behave as before; the React component now also renders a small `<style>` as the first child of its section. Core exports `trackCaptions` and `captionStyles` for custom integrations.

### Patch Changes

- Updated dependencies [0af1466]
  - @scrollframe/core@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [8b705cf]
- Updated dependencies [d9c1ee5]
  - @scrollframe/core@0.6.0

## 0.5.0

### Minor Changes

- 7e7e813: Sharper and more fluid sequences, whatever the length of the video.

  **Changed defaults:**

  - The sequence spans the page. Pass `fullWidth={false}` or `full-width="false"` to keep the width of its parent.
  - Frames follow the duration (15 per second, at least 120), and so does the scroll length, also with `--frames` or `--widths`.
  - Frames go up to 2560 px at higher quality, with portrait crops for phones and tablets, so a sequence weighs more. `--frames`, `--widths` and `--quality` still override this.
  - The generated components no longer write an `<h1>` over the video.

  **Engine:**

  - The scroll is eased, and progress (`--sf-progress`, `onProgress`) follows the eased position.
  - Only frames near the scroll are decoded, and a long sequence only downloads what is near plus a coarse pass.

  Manifests from earlier versions keep working. New sequences need this version of `@scrollframe/react` or `@scrollframe/element`: when a project has an older one, the CLI updates it (or, with `--no-install`, says so). With `--force`, a folder named `large` is only replaced next to a sequence's `manifest.json`.

  The fix the CLI prints when npm 12 blocked ffmpeg now works after a blocked `npx` run.

### Patch Changes

- Updated dependencies [7e7e813]
  - @scrollframe/core@0.5.0

## 0.3.0

### Patch Changes

- Updated dependencies [889b2ea]
  - @scrollframe/core@0.3.0

## 0.2.0

### Minor Changes

- 6ca8263: New `@scrollframe/element` package: the `<scroll-sequence>` custom element brings scroll storytelling to any framework (Angular, Vue, Svelte, Astro) and to plain HTML, with a CDN bundle and a static stylesheet. `@scrollframe/core` adds `posterImage`, `renderPosterMarkup` and `renderStageMarkup` so servers can render the poster before any script runs. `@scrollframe/react` renders its poster from the shared `posterImage`; its HTML is unchanged.

### Patch Changes

- Updated dependencies [6ca8263]
  - @scrollframe/core@0.2.0
