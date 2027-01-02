# Reference

Everything you can use, with its exact values and defaults. To get started, read the [README](../README.md).

- [Command line](#command-line) · [Exit codes](#exit-codes)
- [HTML: `<scroll-sequence>`](#html-scroll-sequence) · [React: `<ScrollSequence>`](#react-scrollsequence)
- [Texts](#texts) · [Styling](#styling) · [`manifest.json`](#manifestjson)
- [The engine: `@scrollframe/core`](#the-engine-scrollframecore) · [Console messages](#console-messages)
- [What is not public](#what-is-not-public)

## Command line

```bash
npx @scrollframe/cli <video> [options]
npx @scrollframe/cli edit <video> [options]
```

`edit` opens the [local editor](../README.md#one-video-or-one-per-screen). It takes the options marked with ✓.

### Frames

| Option | Value | Default | `edit` |
| --- | --- | --- | --- |
| `-o`, `--out` | Folder for the frames | `public/sequence`, or the one suggested for your project | ✓ |
| `-b`, `--base-url` | Where that folder is served: `/…`, `./…`, `../…`, `//host/…` or `https://…`, without spaces, commas or quotes | From `--out`: `/sequence` for `public/sequence` | ✓ |
| `-f`, `--frames` | Whole number, 2 to 20000 | 15 per second of video, at least 120. Never more than the video has | ✓ |
| `-q`, `--quality` | 0 to 100. Not used with `--lossless` | 82 to 84 depending on the size; 80 with `--widths` | ✓ |
| `--lossless` | No value | Off. Much heavier: not recommended | ✓ |
| `--no-light-sets` | No value | The lighter sets are made | ✓ |
| `--force` | No value | Off. Replaces the previous sequence, never other files | ✓ |
| `--ffmpeg` | Path of an ffmpeg program | `FFMPEG_PATH`, then the bundled one, then the one on your `PATH` | ✓ |

### What each screen sees

| Option | Value | Default | `edit` |
| --- | --- | --- | --- |
| `--focus` | `0%` to `100%`, `left`, `center` or `right`; a range such as `26%-74%`; or two of them, `phone,tablet` | `50%` | ✓ |
| `--zoom-out` | `0%` to `30%`, or two, `phone,tablet`. Lowered if it would not look right | `0%` | ✓ |
| `--mobile`, `--tablet` | Another video for that screen, used whole | A crop of `<video>` | |
| `--4k` | No value. Adds full frames of up to 3840 px wide for the screens with pixels for them, which show them when the scroll stops, if the video is clearly wider than 2560 | Off: up to 2560 | ✓ |
| `-w`, `--widths` | Three widths from smallest to largest, 16 to 7680, such as `720,1280,1920`. Not cropped. Not with the options above | Sizes up to 2560 px wide, cropped for portrait screens | |

### Setting up the project

| Option | Value | Default |
| --- | --- | --- |
| `-y`, `--yes` | No value. No questions about the project: only the frames, or the whole setup together with `--framework`, `--out` and `--base-url` (the three are needed) | Asks |
| `--framework` | `next`, `react`, `angular`, `vue` or `html` | The one detected |
| `--name` | Component name: letters and numbers, starting with a capital | From the video: `hero.mp4` gives `HeroSequence` |
| `--no-install` | No value | Installs the package |
| `-h`, `--help` | No value. Prints the help | |

Without a terminal to ask in, `--framework`, `--name` and `--no-install` need `--yes`.

### Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Done. Also when you chose only the frames |
| `1` | It did not finish: you cancelled, something failed while it worked, the setup is incomplete, or Node.js is older than 22.12. Closing `edit` without generating anything is also `1` |
| `2` | It could not start, and nothing was written: an option is wrong, the video cannot be read, ffmpeg is missing, or there is something in the output folder (a previous sequence without `--force`, or files of yours) |

Ctrl+C while it generates removes what was half done. In a script, check for `0`: any other value means that the frames may not be there.

| Environment variable | What it does |
| --- | --- |
| `FFMPEG_PATH` | The ffmpeg program to use, if there is no `--ffmpeg` |

## HTML: `<scroll-sequence>`

| File of `@scrollframe/element` | How to load it |
| --- | --- |
| The element | `import "@scrollframe/element"`, or `https://cdn.jsdelivr.net/npm/@scrollframe/element@0.14` |
| Its stylesheet, in `<head>` | `import "@scrollframe/element/style.css"`, or `…/element@0.14/dist/scroll-sequence.css` |

### Attributes

| Attribute | Value | Default |
| --- | --- | --- |
| `src` | URL of `manifest.json`. Not used if the `manifest` property is set | |
| `alt` | What the scene shows: the alt text of the poster | Empty |
| `scroll-length` | Any CSS length, such as `400vh`: longer is slower. Not checked, so a wrong one leaves the section without its height | The manifest's, or `300vh` |
| `base-url` | Folder or CDN of the frames, instead of the manifest's | The manifest's |
| `priority` | `false` for a sequence further down the page: the poster loads when it gets near | High priority |
| `full-width` | `false` follows the width of the parent | Spans the page |
| `sf-effect` | How its [texts](#texts) come and go | `scroll` |

Changing any of the first six loads the sequence again, with its events.

### Property and events

| Property | Value |
| --- | --- |
| `manifest` | The contents of `manifest.json`, instead of `src`. `undefined` goes back to `src` |

| Event | `event.detail` | When |
| --- | --- | --- |
| `sf-ready` | | The first frame is on the canvas |
| `sf-progress` | `{ progress, frame }`: 0 to 1, and the number of the frame for that place, from 0 | While it moves. It follows the scroll smoothly, so it goes on for an instant after it stops |
| `sf-error` | `{ error }` | The sequence could not be shown, for example because the manifest is missing or wrong |

The three bubble. With reduced motion or Save-Data only the poster is shown, so there is no `sf-ready` or `sf-progress`.

```js
const sequence = document.querySelector("scroll-sequence");
sequence.addEventListener("sf-progress", (event) => console.log(event.detail.progress, event.detail.frame));
sequence.addEventListener("sf-error", (event) => console.error(event.detail.error));
```

### From JavaScript

Importing the package registers `<scroll-sequence>`. It also exports the class, `ScrollSequenceElement`, and the types `SequenceManifest`, `ScrollSequenceProgressDetail` and `ScrollSequenceErrorDetail`. On the server it does nothing and does not fail.

## React: `<ScrollSequence>`

| Prop | Type | Default |
| --- | --- | --- |
| `manifest` | The imported `manifest.json`. Required. If it is wrong, the component throws a `ManifestError` | |
| `alt` | `string`. Required. What the scene shows: the alt text of the poster | |
| `children` | What goes on top of the sequence | |
| `scrollLength` | `string`, any CSS length: longer is slower | The manifest's, or `"300vh"` |
| `baseUrl` | `string`. Folder or CDN of the frames, instead of the manifest's | The manifest's |
| `priority` | `boolean`. `false` for a sequence further down the page: the poster loads when it gets near | `true` |
| `fullWidth` | `boolean`. `false` follows the width of the parent | `true` |
| `sf-effect` | `string`. How its [texts](#texts) come and go | `"scroll"` |
| `onProgress` | `(progress, frameIndex) => void`, like the `sf-progress` event | |
| `className`, `style` | For the section. Its `height`, `width` and `position` make the sequence work: leave them | |
| `overlayClassName` | `string`. For the box that holds `children` | |

Any other attribute goes on the section: `id`, to link to it, `aria-label`, `data-…` and so on. `ref` does not.

The package also exports the types `ScrollSequenceProps` and `SequenceManifest`. The component works on the server, and is already marked `"use client"`.

## Texts

They go on any element inside `<scroll-sequence>` or `<ScrollSequence>`, at any depth. [Examples](../README.md#texts-that-come-and-go).

| Attribute | Value | Default | If it is wrong |
| --- | --- | --- | --- |
| `sf-from` | Where it appears: a percentage (`30%`), or a number from 0 to 1 (`0.3`) | `0`: there from the start | As if it were not there |
| `sf-to` | Where it leaves, the same way | `1`: stays until the end | As if it were not there |
| `sf-effect` | `scroll`, `rise`, `fade`, `slide`, `zoom`, `blur`, `words` or `reveal`. Also on the sequence, for all its texts | `scroll` | `scroll` |

- A number over 1 is a percentage without its sign: `30` is `30%`. `1` is the end, not `1%`.
- If `sf-from` is not before `sf-to`, the text is never seen.

## Styling

| What | Use |
| --- | --- |
| `--sf-progress` | 0 to 1 with up to four decimals, on the section: read it from your CSS. Not set with reduced motion or Save-Data, so give it a default: `var(--sf-progress, 0)` |
| `scroll-sequence` | The tag, in your CSS selectors |
| `className`, `overlayClassName` | In React |
| Your own texts | They are yours: any CSS, except their `position` if they use `sf-from`, `sf-to` or `sf-effect`. Those also manage their `opacity`, so fade them from an element inside |

## `manifest.json`

The command writes it. `blockOverscroll` and `scrollLength` are made to be edited; the rest describes the frames that were generated. A field that is wrong stops the sequence with a `ManifestError` that names it. Fields that are not in this table are ignored.

| Field | Value |
| --- | --- |
| `version` | `1` |
| `frameCount` | How many frames each set has |
| `baseUrl` | Folder that holds the sets |
| `pattern` | Name of each frame, with `{index}` where the number goes: `frame-{index}.webp` |
| `padding` | Digits of that number, a whole number: `4` gives `frame-0007.webp` |
| `poster` | Name of the still image of each set: `poster.webp` |
| `scrollLength` | Optional. Scroll distance: a number with `vh`, `svh`, `lvh`, `dvh`, `px` or `rem`. `300vh` without it |
| `blockOverscroll` | Optional. `true` [stops the page bounce](../README.md#block-the-page-bounce). `false` without it |
| `sets` | One or more sizes, each with `name`, `dir` (its folder), `width`, `height` and `maxViewportWidth` (in px, or `null` for the largest). With `maxAspectRatio` in any of them, the size is picked by the shape and pixel density of the screen instead |
| `lightSets` | Optional. Lighter copies for slow connections, each with `name`, `dir`, `width`, `height` and `base`, the `name` of the set it replaces. Smaller than it, and one for each at most |

Generating again with `--force` keeps `"blockOverscroll": true`; any other change you made is lost.

## The engine: `@scrollframe/core`

For a page, React or the HTML element is easier. This is what they use underneath. [How it downloads and draws](../packages/core/README.md).

```js
import { ScrollSequence, parseManifest } from "@scrollframe/core";

const manifest = parseManifest(await (await fetch("/sequence/manifest.json")).json());
const sequence = new ScrollSequence({ container, canvas, manifest }).start();
```

### `ScrollSequence` options

| Option | Type | Default |
| --- | --- | --- |
| `container` | `HTMLElement`. Required. Its height is the scroll distance | |
| `canvas` | `HTMLCanvasElement`. Required. Its `width` and `height` are set to those of the frame it shows, and change when it [stops on a sharper one](../packages/core/README.md#sharp-at-rest) | |
| `manifest` | `SequenceManifest`. Required. Pass it through `parseManifest` first: it is not checked here | |
| `baseUrl` | `string` | The manifest's |
| `onProgress` | `(progress, frameIndex) => void`, each time it moves | |
| `onReady` | `() => void`, once, when the first frame is on the canvas | |
| `fullWidth` | `boolean`. `false` leaves the width of `container` alone | `true` |
| `smoothing` | `number`, in milliseconds: how long it takes to catch up with the scroll. `0` follows it exactly | 80, down to 32 when it falls behind |
| `lightSets` | `"auto"`, `"always"` or `"never"`: when to move with the lighter sets. Once the scroll stops, the frame on screen is the full one | `"auto"`: on a slow connection |
| `concurrency` | `number`, 1 or more: downloads at the same time | `6` |
| `preloadMargin` | `string`, a [`rootMargin`](https://developer.mozilla.org/en-US/docs/Web/API/IntersectionObserver/rootMargin): how far from the screen it starts to download | `"100% 0px"`: one screen |

| Method or property | What it does |
| --- | --- |
| `start()` | Starts, and returns the sequence. Calling it again does nothing. With reduced motion or Save-Data it downloads no frames |
| `destroy()` | Stops, cancels the downloads and frees the memory. It cannot be started again: create another |
| `progress` | Where the scroll is now, 0 to 1. `onProgress` gives the smoothed position instead |

### The other exports

| Export | What it does |
| --- | --- |
| `parseManifest(data)` | Checks a manifest and returns it, or throws a `ManifestError` |
| `ManifestError` | That error. Its `message` says which field is wrong |
| `renderStageMarkup(manifest, options)` | The poster as HTML, [for the server](../README.md#server-rendered-poster-best-lcp). Options: `alt` (required), `priority` (default `true`) and `baseUrl` |
| Types | `ScrollSequenceOptions`, `PosterMarkupOptions`, `SequenceManifest`, `FrameSet` and `LightSet` |

## Console messages

There is only one, a warning when the sequence starts inside an element whose `overflow` stops it from staying in place. It says which element it is and what to change.

## What is not public

These can change in any version. Do not build on them:

- `@scrollframe/core/internal`, and any other export or property that is not on this page.
- The HTML inside the sequence: the boxes, the `<picture>`, the `<canvas>` and the attributes that start with `data-`.
- The styles that Scrollframe writes on the section and on your texts, and the variable `--sf-scroll-length`.
- The order and number of the downloads, and how many frames are kept in memory.
- What the command prints, the files it uses while it works, and the page of the editor. Use the [exit codes](#exit-codes) in your scripts.
