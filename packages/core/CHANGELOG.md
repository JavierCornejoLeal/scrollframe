# @scrollframe/core

## 0.14.0

### Minor Changes

- 27b20e5: Sharp when the scroll stops. On a slow connection the lighter frames follow the scroll, and once it stops the frame on screen is shown in full quality. Screens that get the frames of `--4k` move with the 2560 px ones, which are more fluid, and stop on the 3840 px one.

  It is one more picture for each stop, and moving again cancels it. Sequences made with `--widths`, and fast connections on other screens, download the same as before.

## 0.13.0

### Minor Changes

- 6f4b1a4: `sf-from="30"` is now `30%`. Without the sign it used to count as the end of the scroll, so the text was never seen. `1` is still the end, and numbers from 0 to 1 are as before.

  A `manifest.json` whose `padding` is not a whole number is now an error. The command never writes one.

## 0.12.1

### Patch Changes

- 32cf61b: Without connection, a sequence no longer asks for every frame over and over: after a few failures in a row it only asks for the one to show, until the next retry. When the connection is back, the frame at the current scroll position is downloaded first.

  Leaving the page of a sequence in a single-page app cancels the downloads in progress, which used to go on to the end. So does a resize that changes the frame set, such as turning a phone. In Safari, which cannot cancel an image, they still finish.

- 833805f: A sequence no longer starts frame downloads while its tab is hidden. Downloads already in progress finish, and when the tab is shown again, downloads resume from the current scroll position without requesting any frame twice. If the frame at that position is missing, it is requested first, so the sequence shows the frame the scroll reached while the tab was hidden.

## 0.12.0

### Minor Changes

- f25601c: `fullWidth` is on unless you turn it off, as in `@scrollframe/react` and `@scrollframe/element`: the container spans the whole page.

  **What to change:** if you create a `ScrollSequence` yourself and want its container to keep its own width, pass `fullWidth: false`.

  It exports only what you need to use it: `ScrollSequence`, `parseManifest`, `ManifestError`, `renderStageMarkup` and their types. The pieces that the other Scrollframe packages use are now in `@scrollframe/core/internal`, which is not for anyone else and can change in any version.

  **What to change:** if you import anything else, write it in your own code. Instead of `PROGRESS_CSS_VAR`, use its value, `"--sf-progress"`; instead of `renderPosterMarkup`, use `renderStageMarkup`, which has the poster inside.

  The documentation says which browsers it works in: Chrome and Edge 108, Firefox 101 and Safari 15.4, or later. They are the same as before.

## 0.9.0

### Minor Changes

- f473104: Text effects, and shorter names for texts that come and go.

  **If you used these texts in 0.8.0, rename two attributes:** `data-sf-from` is now `sf-from`, and `data-sf-to` is now `sf-to`. The old names no longer work: a text that keeps them is always visible. To keep the look of 0.8.0, add `sf-effect="fade"`.

  Texts now move with the page by default: they come up from the bottom, stop in their place and leave through the top. `sf-effect`, on a text or on the whole sequence, picks another way: `rise`, `fade`, `slide`, `zoom`, `blur`, `words` or `reveal`. Effects are inline styles that add to the page's own CSS, go away once the text is in place and never change the HTML; with reduced motion texts only switch. The React component takes `sf-effect` too. A `<scroll-sequence>` that spans the page now clips what sticks out sideways (`overflow-x: clip`).

## 0.8.0

### Minor Changes

- 3885faa: Block the page bounce from the manifest. The CLI now always writes `"blockOverscroll": false` in `manifest.json`; change it to `true` and the page no longer bounces past its top or bottom on a fast scroll, which made the scene seem to jump. While a sequence is on the page, the engine sets `overscroll-behavior-y: none` on `<html>`, also with reduced motion or Save-Data, and gives back the inline value the page had when the last one stops. It is off by default because it affects the whole page and disables pull-to-refresh in some mobile browsers. Generating again with `--force` keeps a `true` you had set. Manifests without the field behave as before, and older cores ignore it.

## 0.7.0

### Minor Changes

- 0af1466: Texts tied to a stretch of the scroll. Any element inside a sequence can carry `data-sf-from` and `data-sf-to` (`"30%"` or `".3"`): it fades in and out inside that stretch, in React, Vue, Angular and plain HTML, with no CSS to write. With reduced motion it switches without fading, and it also works when only the poster is shown. Hidden texts take no clicks, stay available to screen readers and show themselves when a link or button inside gets focus. Sequences without these attributes behave as before; the React component now also renders a small `<style>` as the first child of its section. Core exports `trackCaptions` and `captionStyles` for custom integrations.

## 0.6.0

### Minor Changes

- d9c1ee5: Light frame sets for slow connections. The CLI now writes, next to each adaptive set, a light set at 60% of its width (`mobile-light`, `tablet-light`, `desktop-light`), listed in the manifest's new optional `lightSets` field; `--no-light-sets` turns them off, and `--widths` never makes them. The engine uses the light set only when the browser reports a slow connection (Network Information API: `effectiveType` 2G or 3G, or a `downlink` below 5 Mbps, so Chrome and Android today) and keeps it for the whole visit; the new `lightSets` option (`"auto"`, `"always"`, `"never"`) overrides that. Measured on a 5 Mbps phone link, the light set starts about 2 seconds sooner and keeps forward scrolling two to three times closer to the scroll position. Save-Data and reduced motion still show only the poster. Older cores ignore `lightSets` and keep choosing among `sets`.

### Patch Changes

- 8b705cf: `parseManifest` now refuses a `lightSets` entry whose `base` already has a light set, or whose `dir` is already used by another set or light set, instead of silently using the first one.

## 0.5.7

### Patch Changes

- 59e1bd8: A jump no longer flickers back at its end. When the scroll stopped before the destination frame had decoded, the canvas could show a frame just past the destination and then step back to it. Frames past the destination now stay hidden until the destination is drawn. If the destination fails to download, the nearest frame is shown at once.

## 0.5.6

### Patch Changes

- 8b2f99d: The published JavaScript is now whitespace-minified: the ESM bundle drops from 9509 B to 7794 B gzip and the CommonJS bundle from 10018 B to 8219 B. Exports, type declarations and runtime behavior are unchanged.

## 0.5.5

### Patch Changes

- 44e9124: Downloads now adapt to the measured connection speed. When the scroll passes more frames than downloads can deliver, the frames still missing after even coverage are fetched past where the scroll should be when they arrive, spaced to match the scroll speed. The prediction applies only while the scroll itself moves and never passes where the scroll gets by then, so after a long jump the frames around the destination come first, as before. On a fast connection the download order is unchanged, and `concurrency` still caps parallel requests.

## 0.5.4

### Patch Changes

- 7cd3bc4: The default smoothing now adapts to scroll speed. It stays at 80 ms while the sequence is a few frames behind, as in a slow scroll, and shortens down to 32 ms as it falls further behind a fast scroll or a long jump, so the sequence trails the scroll by fewer frames and settles sooner while still easing. An explicit `smoothing` value, including 0 and 80, behaves as before.

## 0.5.3

### Patch Changes

- 9fb4566: Fast scrolling now anticipates the next frame even when images are already downloaded and decode quickly. During easing, the renderer avoids showing an image ahead of the target and then jumping backwards to correct it.

## 0.5.2

### Patch Changes

- 2e541b4: Long sequences (more than 300 frames) no longer download frames again when the reader scrolls back or jumps, as long as the compressed frames fit a budget. Frames within 600 of the position and the coarse pass are always kept, as before. Up to 64 MB of further frames are also kept, nearest first, scaled down on devices that report less than 4 GB of memory. Frame sizes come from the downloaded file or the browser's resource timing. Without a known size, frames further than 600 are let go as before.

## 0.5.1

### Patch Changes

- b339952: Sequences of 61–300 frames now load progressively instead of all at once. A 240-frame sequence starting at the top loads 61 frames initially (every 4th frame, the last and the starting one), then 121 after 2.5 seconds near the viewport, and the rest once scrolling changes the target frame. Every 4th frame is kept ahead of the frames around a slow scroll. No new download starts while the section is outside the preload margin. The engine adapts its decoded frame window to image resolution, scroll speed and available device memory hints. At 1296×2160 it retains up to 14 decoded frames by default instead of 24, excluding work in flight. Image quality is unchanged.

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

## 0.3.0

### Minor Changes

- 889b2ea: `npx @scrollframe/cli hero.mp4` now sets up your project: in a terminal it detects Next.js, React, Angular, Vue or plain HTML, shows a plan and, after one confirmation, installs the matching scrollframe package with your package manager and writes a ready-to-use component (or a plain HTML snippet with the poster already rendered). It fixes `overflow-x: hidden` on `html`/`body` (as in the Next.js 16 starter), which stops the sequence from staying pinned. New flags: `--yes`, `--framework`, `--name`, `--no-install`. Without a terminal and without `--yes` it only generates the frames, as before.

  `@scrollframe/core` warns in the console when an ancestor's overflow stops the sequence from staying pinned, and exports `findStickyBlocker`.

## 0.2.0

### Minor Changes

- 6ca8263: New `@scrollframe/element` package: the `<scroll-sequence>` custom element brings scroll storytelling to any framework (Angular, Vue, Svelte, Astro) and to plain HTML, with a CDN bundle and a static stylesheet. `@scrollframe/core` adds `posterImage`, `renderPosterMarkup` and `renderStageMarkup` so servers can render the poster before any script runs. `@scrollframe/react` renders its poster from the shared `posterImage`; its HTML is unchanged.

## 0.1.1

### Patch Changes

- d97500a: Fix the npm release: `@scrollframe/react@0.1.0` shipped a `workspace:^` dependency and could not be installed, so 0.1.1 publishes it with a real `@scrollframe/core` range. The CLI is now published as `@scrollframe/cli` (npm rejects the unscoped `scrollframe` name as too similar to an existing package); the command is still `scrollframe`, run it with `npx @scrollframe/cli <video>`. Publishing with plain `npm publish` is now refused.

## 0.1.0

### Minor Changes

- 1261515: Initial release: `scrollframe` CLI (video to responsive WebP frames + manifest), `@scrollframe/core` canvas engine and `@scrollframe/react` `<ScrollSequence>` component.
