# @scrollframe/core

The engine that paints the sequence, without a framework. For a page, [`@scrollframe/react`](https://www.npmjs.com/package/@scrollframe/react) or [`@scrollframe/element`](https://www.npmjs.com/package/@scrollframe/element) is easier: they add the poster and the layout.

```js
import { ScrollSequence, parseManifest } from "@scrollframe/core";

const manifest = parseManifest(await (await fetch("/sequence/manifest.json")).json());
// `container` is as tall as the scroll takes; `canvas` is inside, in a `position: sticky` box.
const sequence = new ScrollSequence({ container, canvas, manifest }).start();
// When it leaves the page:
sequence.destroy();
```

`container` spans the whole page, whatever the width of the element it is in. With `fullWidth: false`, its width is yours.

## What it exports

- `ScrollSequence`: the engine. Its options are the type `ScrollSequenceOptions`: [all of them](https://github.com/JavierCornejoLeal/scrollframe/blob/main/docs/reference.md#the-engine-scrollframecore).
- `parseManifest`: checks a `manifest.json` and returns it as a `SequenceManifest`, whose sets are `FrameSet` and `LightSet`. If something is wrong it throws a `ManifestError`.
- `renderStageMarkup`: the poster as HTML, for a page rendered on the server. Its options are the type `PosterMarkupOptions`.

`@scrollframe/core/internal` is only for the other Scrollframe packages. Do not use it: it can change in any version without notice.

## More

See the [scrollframe documentation](https://github.com/JavierCornejoLeal/scrollframe#readme), also for [the browsers it works in](https://github.com/JavierCornejoLeal/scrollframe#what-it-works-with).

## Downloads

When the section approaches the viewport, the engine starts fetching frames:

- **Up to 60 frames:** fetch every frame, coarse to fine.
- **61–300 frames:** fetch every 4th frame, the last frame and the starting frame. After 2.5 seconds within the preload margin, also fetch every 2nd frame. Once scrolling changes the target frame, fetch the rest: every 4th frame first, then the frames around the current position while scrolling is slow (under 0.025 frames per millisecond). Outside the preload margin no new download starts; downloads already in progress finish, and pending retries wait without using up their attempts. Starting at the top of a 240-frame sequence requests 61 frames before scrolling, then 121.
- **Over 300 frames:** fetch a coarse pass and frames near the current position.

While the tab is hidden (`document.visibilityState` is `"hidden"`), no new download starts, whatever the length of the sequence. Downloads already in progress finish, and a retry that comes due waits. When the tab is shown again, downloads resume from the current scroll position: if the frame at that position is missing, and has not failed, it is requested first, once, then the usual order continues.

The engine measures how long each download takes. When the scroll passes more frames than downloads can deliver (scroll speed × average download time ÷ `concurrency` is over 1) and the scroll position itself moved on the last animation frame, the missing frames after every 4th frame (61–300 frames) or the coarse pass (over 300) are fetched past where the scroll should be when they arrive, but no further than the scroll itself gets by then. After a jump, the scroll stops while the sequence still eases towards it, so the search centers on where the scroll rests, on both sides, and spaces requests no wider than the distance left to it. Once the scroll rests, the prediction stops even while the sequence still eases: the missing frames nearest the sequence's frame come first, with no spacing. The search favors gaps between downloaded or requested frames. It aims for a clearance of half the distance traveled per delivered download, capped at 32 frames. On a fast connection, or before a download has been measured, the order above is unchanged; `concurrency` still caps parallel requests.

Failed frames are retried after 1, 2 and 4 seconds, and at once when the browser is back online, starting with the frame at the current scroll position. Without connection (`navigator.onLine` is `false`), after 6 failures in a row only the frame to show is requested, until the next retry. If it loads, as with a service worker, the others follow.

`destroy()` cancels the downloads in progress, and so does a resize that changes the frame set. Safari does not let a page cancel an image, so there they finish and are discarded.

This changes when images load, not their resolution or compression. The picture at rest is [apart](#sharp-at-rest).

## Block the page bounce

`"blockOverscroll": true` in the manifest sets `overscroll-behavior-y: none` on `<html>` while a started sequence is alive, and `destroy()` gives the page its value back. The CLI writes it as `false`; a manifest without it behaves the same.

## Light sets on slow connections

A manifest can list `lightSets`: smaller variants of some of its `sets`, used instead of them on a slow connection.

```json
"lightSets": [{ "name": "mobile-light", "dir": "mobile-light", "width": 778, "height": 1296, "base": "mobile" }]
```

Each entry has a string `name` and `dir`, positive integer `width` and `height`, and a `base`: the `name` of a set in `sets`. Its width and height must both be smaller than its base's. A light set has no `maxViewportWidth` or `maxAspectRatio`: it inherits them from its base. Without `lightSets` (or with an empty list), nothing changes, and cores that predate the field ignore it.

The engine first chooses a set from `sets` as usual, then, in light mode, uses the light set whose `base` is that set (if there is one). The `lightSets` option sets the mode:

- `"auto"` (default): light mode when `navigator.connection` reports a slow connection: `effectiveType` is `slow-2g`, `2g` or `3g`, or `downlink` is over 0 and under 5 Mbps. Only browsers with the Network Information API (Chromium-based, such as Chrome and Chrome for Android) report it; in Safari and Firefox the full sets are always used.
- `"always"`: always light mode.
- `"never"`: never light mode. A set over 2560 px wide still waits for [the scroll to stop](#sharp-at-rest).

The mode is decided once, when the engine is created. A resize to another viewport class switches to that class's light set; a later change of connection does not switch sets. Save-Data and reduced motion still show only the poster, before any of this applies.

## Sharp at rest

While the scroll moves, the engine can draw a lighter set than the screen deserves, and show the frame on screen in full quality once it stops. There are two such pairs:

| What the screen gets | While moving | At rest |
| --- | --- | --- |
| A light set | The light set | Its `base` |
| A full frame set over 2560 px wide (`--4k`), without its light set | The next narrower full frame set | The wide one |

The second pair is only for manifests whose sets are picked by the pixels of the screen, those with `maxAspectRatio` in any of them. Without a pair, which includes any manifest made with `--widths`, there is no extra request.

- It asks for the picture when the sequence has settled, its frame is on screen and nothing has moved for 150 ms. One picture for each stop, drawn once and freed: only the canvas keeps it. Until the visitor scrolls, it waits for the other downloads, and gives way if one starts.
- Moving again cancels it, and the next frame is drawn as always. The canvas takes the size of each picture in the same task it is drawn, so it is never empty. Use `object-fit: cover`, as the React component and the element do: the proportions of the two sets can differ by a pixel.
- A failure is silent, and is not tried again until the next stop.
- Nothing is asked for while the tab is hidden, out of the preload margin, without connection, or with Save-Data or reduced motion.

`onProgress` and `onReady` are not called for it.

## Smoothing

The sequence eases towards the scroll position instead of jumping to it. `smoothing` is the easing time constant in milliseconds; `0` follows the scroll exactly.

Without `smoothing`, the time constant is 80 ms while the sequence is a few frames behind, as in a slow scroll. It shortens as the sequence falls further behind a fast scroll or a long jump: 80 ms divided by 1 + (frames behind / 12)², never under 32 ms. The motion stays eased, without snapping, but trails a fast scroll by fewer frames and settles a long jump sooner. An explicit value, 80 included, keeps that time constant at every speed.

## Decoded frames

The engine estimates decoded pixels at width × height × 4 bytes per frame and targets 160 MB per sequence. If `navigator.deviceMemory` reports less than 4 GB, the target scales down proportionally. Without that hint the default applies. At 1296×2160, the engine retains up to 14 frames by default or 7 with a 2 GB hint.

This is not a hard RAM cap. The retention limit ranges from 6 to 24 frames, so six 3840×2160 frames alone can take about 199 MB. Of the sets the CLI makes, only those of `--widths` and of 4K vertical videos can be that large while moving. Up to four additional frames can be decoding, and browser caches are separate.

At rest the window covers up to six positions starting at the current frame. As scroll speed increases, it can cover up to ten positions starting at the predicted frame. When the scroll moves farther in one refresh than the decode slots can cover, the window uses the last movement to predict the next frame. It also looks up to three frames behind for reversals, within the retention limit. While easing, the renderer avoids jumping ahead of the target and then flickering back as a closer frame decodes. The frame on screen and the frames the window asks for are never evicted, even when the nearest downloaded frame is far away, so frames are not decoded again in a loop. Changing frame set frees every decoded frame of the old set. Drawn frames are the same images, at the same quality.
