# scrollframe

Turn a video into a scroll-driven storytelling section with one command, without sacrificing Core Web Vitals, accessibility or SEO.

```bash
npx @scrollframe/cli hero.mp4
```

It turns the video into optimized frames, suggests how to set up your project and lets you confirm or correct it, then installs the right package and writes the component:

```
Project: Next.js (App Router) · TypeScript · pnpm
  Frames in:  public/sequence/
  Served at:  /sequence

Plan:
 1. Generate 15 frames per second of video (at least 120) in public/sequence/
 2. Install @scrollframe/react  (pnpm add @scrollframe/react)
 3. Create components/HeroSequence.tsx

Continue? (Y = yes / e = edit / n = frames only)
```

The component it writes for React looks like this:

```tsx
import { ScrollSequence } from "@scrollframe/react";
import manifest from "../public/sequence/manifest.json";

export default function Home() {
  return (
    <ScrollSequence manifest={manifest} alt="Barista pouring latte art in our Madrid coffee shop">
      <h1>Specialty coffee, roasted in Madrid</h1>
    </ScrollSequence>
  );
}
```

## Packages

| Package | Description |
| --- | --- |
| [`@scrollframe/cli`](packages/cli) | CLI (`scrollframe` command): video → optimized WebP frames for mobile, tablet and desktop + `manifest.json` |
| [`@scrollframe/core`](packages/core) | Framework-agnostic canvas engine |
| [`@scrollframe/react`](packages/react) | `<ScrollSequence>` component for React and Next.js |
| [`@scrollframe/element`](packages/element) | `<scroll-sequence>` custom element for any framework (Angular, Vue, Svelte, Astro) or plain HTML |

## What it works with

| | Versions | How it is known |
| --- | --- | --- |
| Node.js (the CLI) | 22.12 or later | Tested on every change with 22.12, the newest 22 and 24. An older one stops with a message that says so |
| React | 18 and 19 | Tested on every change with both: rendered on the server, then hydrated and scrolled in Chromium, Firefox and WebKit |
| Chrome and Edge | 108 or later | Worked out from what the published files use |
| Firefox | 101 or later | Worked out from what the published files use |
| Safari, on Mac, iPhone and iPad | 15.4 or later | Worked out from what the published files use |

Every change is tested only in the current Chromium, Firefox and WebKit, the engines of those browsers. The oldest versions are the first ones with the newest feature that the sequence cannot do without, the [`svh` unit](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/length#browser_compatibility) ([Chrome 108](https://developer.chrome.com/blog/new-in-chrome-108), [Safari 15.4](https://webkit.org/blog/12445/new-webkit-features-in-safari-15-4/)), and everything else they need came before or with it, such as [`Array.at()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/at#browser_compatibility). They were also tried by hand once, for 0.12.0, in Firefox 101 and Chromium 109; Edge and Safari 15.4 were not.

- **In an older browser** the texts are there and come and go, and the section takes the same scroll, but the picture is not seen: neither the poster nor the frames.
- **Safari 15 on a Mac** also needs macOS 11, because the frames are [WebP](https://caniuse.com/webp).
- **Some details need a newer one**, and nothing else is lost without them. Before Chrome and Edge 120, Firefox 113 and Safari 17 ([`scripting`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/scripting#browser_compatibility)), a text that comes later can be seen for a moment while the page loads. Before Safari 16, a text that sticks out of `<scroll-sequence>` can let the page scroll sideways ([`overflow: clip`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/overflow#browser_compatibility)), and [blocking the page bounce](#block-the-page-bounce) does nothing ([`overscroll-behavior`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/overscroll-behavior#browser_compatibility)).

Your framework may ask for newer browsers than these.

## How it stays fast

- **The poster can be the LCP element.** A full-bleed poster may leave the heading as the largest contentful paint instead. The poster uses a real `<img>` with explicit dimensions. See [browser measurements](docs/web-vitals.md).
- **Frames load late.** Nothing is fetched until the section is about one viewport away, and only the set that matches the viewport (mobile, tablet or desktop).
- **Coarse-to-fine loading.** The first frames requested are spread over the whole sequence, then the gaps are filled in, so scrubbing works before everything is downloaded. How much is downloaded before anyone scrolls depends on the length:

  | Frames | Before scrolling | Once the visitor scrolls |
  | --- | --- | --- |
  | Up to 60 | All of them | |
  | 61–300 | 1 in 4 and, after 2.5 seconds, 1 in 2 | The rest |
  | Over 300 | About 60, spread evenly, and those near the current position | Those near the current position |

  The [core README](packages/core/README.md#downloads) has the details.
- **Recovers from flaky networks.** Frames that fail are retried after 1s, 2s and 4s, and again when the browser comes back online; only missing frames are re-requested.
- **No layout work while scrolling.** Frames are painted on a `<canvas>` inside `requestAnimationFrame`; scroll listeners are passive.
- **Respects the user.** With `prefers-reduced-motion` or Save-Data, only the poster is shown.

## When PageSpeed shows no performance score

If the first screen contains only a full-screen sequence, Chrome may treat the poster as a background. With no other visible content to measure, Lighthouse can report `NO_LCP` instead of a performance score.

Give visitors a heading that explains the scene. In this example, the heading is visible from the start because it has no `sf-from`. It stays through the first quarter of the sequence:

```html
<scroll-sequence src="/sequence/manifest.json" alt="Barista pouring latte art">
  <h1 sf-to="25%">How to pour a latte heart</h1>
</scroll-sequence>
```

Run [PageSpeed Insights](https://pagespeed.web.dev/) again and check which element it reports for Largest Contentful Paint (LCP). A visible heading gives Chrome a candidate, not a guaranteed score.

## SEO and accessibility

Frames are decorative: the canvas is `aria-hidden` and frames have no alt text. Putting alt text or metadata on hundreds of frames would read as keyword stuffing to search engines and as noise to screen readers. Search engines index instead:

- the poster, with the `alt` you provide,
- the overlay `children`, which are real, semantic HTML.

## Overlays

Anything you pass as `children` is rendered on top of the sequence.

### Texts that come and go

Give any element inside the sequence the stretch of the scroll where it should be seen. It works the same in React, Vue, Angular and plain HTML, with no CSS to write:

```html
<h1 sf-to="25%">Take a clean glass.</h1>
<p sf-from="30%" sf-to="60%">Let it settle.</p>
<p sf-from="70%">Now it's ready.</p>
```

- `sf-from` and `sf-to` take a percentage (`"30%"`) or a number from 0 to 1 (`".3"`). Leave one out to start at the beginning or stay until the end.
- By default a text comes up with the page, stops in its place and leaves through the top. For the whole way from bottom to top, give it a stretch of about one and a half screens; in a shorter one it fades in nearer to its place. One that ends at `50%` never overlaps one that starts there.
- You decide where they go and how they look. Place them with `top` (such as `top: 70svh`) and margins or padding, and give several the same `top` to put them in the same spot. Leave their `position` alone: with `absolute` they scroll away with the page and are never seen.
- Hidden texts take no clicks and stay available to screen readers. A hidden text with a link or button shows itself when that control gets keyboard focus.
- With reduced motion they switch without moving, whatever the effect, and they keep working when only the poster is shown.

Add `sf-effect` to change how a text comes and goes. Put it on the sequence to change them all:

```html
<scroll-sequence src="/sequence/manifest.json" alt="Barista pouring latte art" sf-effect="rise">
  <h1 sf-to="25%">Take a clean glass.</h1>
  <p sf-from="30%" sf-to="60%" sf-effect="words">Let it settle.</p>
</scroll-sequence>
```

| `sf-effect` | The text… |
| --- | --- |
| `scroll` (default) | moves with the page, without fading |
| `rise` | fades in while it comes up a little |
| `fade` | fades in and out in its place |
| `slide` | comes from the left and leaves to the right |
| `zoom` | grows into its place, and keeps growing as it leaves |
| `blur` | comes into focus |
| `words` | appears word by word |
| `reveal` | comes out from behind an invisible line |

Effects are inline styles (`opacity`, `translate`, `scale`, `filter`, `clip-path` and `mask`) that go away once the text is in place. They add to your own CSS, including the one that centres a text, and never change your HTML. Inline elements such as `<span>` cannot move: give them `display: inline-block`.

### Your own animations

The current progress (0 to 1) is exposed as the CSS variable `--sf-progress` on the section, so overlays can animate without React re-renders:

```css
.headline {
  opacity: clamp(0, calc(1 - var(--sf-progress) * 4), 1);
}
```

Use `onProgress={(progress, frame) => ...}` when you need it in JavaScript.

## Block the page bounce

Some browsers let the page bounce past its top or bottom on a fast scroll, and the scene seems to jump. To stop it, change `blockOverscroll` to `true` in the generated `manifest.json`:

```json
"blockOverscroll": true
```

It is off by default because it affects the whole page, not just the sequence, and it disables pull-to-refresh in some mobile browsers. It works by setting `overscroll-behavior-y: none` on `<html>` while the sequence is on the page; your own inline value comes back afterwards. Generating the sequence again with `--force` keeps your `true`. If your `manifest.json` is older and has no such line, add it.

## What the CLI does in your project

Run it once with `npx @scrollframe/cli <video>` (or `pnpm dlx`), or install it (`npm i -D @scrollframe/cli`) and call the `scrollframe` command from your scripts. Nothing happens at install time: everything happens when the command runs, after you confirm.

Detection only suggests. The CLI cannot know for sure how your project serves files, so you confirm the framework, the frames folder and its URL:

| Template | Suggested for | Package installed | File written |
| --- | --- | --- | --- |
| Next.js (App or Pages Router) | projects with `next` | `@scrollframe/react` | `components/HeroSequence.tsx` (or `src/components/`, `.jsx` without TypeScript) |
| React | Vite with React and a root `index.html` | `@scrollframe/react` | `src/components/HeroSequence.tsx` |
| Angular | projects with `@angular/core` | `@scrollframe/element` | `src/app/hero-sequence/hero-sequence.ts`, and the stylesheet added to `angular.json` |
| Vue | Vite with Vue and a root `index.html` | `@scrollframe/element` | `src/components/HeroSequence.vue`; the `vite.config` line to add is printed |
| Plain HTML | a folder with an `index.html` page and no `package.json` | none (CDN) | `hero-sequence.html`: CDN lines and the block with the poster already rendered |

- **Standard project:** press Enter.
- **Anything unusual** (a base path, other plugins, server code, a subfolder): it says what to check and Enter is not enough. Answer `y`, or `e` to correct the framework, folder and URL. When the doubt is about where files are served, it suggests no URL: you type it.
- **Any other project** (WordPress, PHP, other backends and meta-frameworks have no template of their own yet): it asks which template to use, or generates only the frames.

The component is named after the video (`hero.mp4` → `HeroSequence`), and the CLI prints the exact import for your main page. It does not check that the frames are served: it ends with the poster and frame URLs for you to open.

Without questions (CI, scripts), `--yes` only generates the frames. To set up, give it the three values (only some of them, also just `-o` or `--base-url`, is an error and changes nothing):

```bash
npx @scrollframe/cli hero.mp4 --yes --framework react -o public/sequence --base-url /sequence
```

It is careful with your project:

- It shows the whole plan before changing anything. `n` keeps only the frames; Ctrl+C or Ctrl+D change nothing.
- It never overwrites an existing file, and only edits a file if it still matches what the plan showed.
- The package is installed with your package manager (pnpm, npm, yarn or bun, from the lockfile); `--no-install` skips it.
- Without a terminal and without `--yes`, it only generates the frames and prints a hint.
- **`overflow-x: hidden` on `html`/`body`** (the Next.js 16 starter stylesheet has it) stops the sequence from staying pinned while scrolling. The plan offers to change it to `overflow-x: clip`, which hides the overflow the same way. In the browser, the engine also warns in the console when an ancestor's overflow breaks pinning.

## CLI options

```
scrollframe <video> [options]
scrollframe edit <video> [options]   Choose the crops on the video, in a page on your computer

      --mobile <video>    Another video for phones, used whole (default: a crop of <video>)
      --tablet <video>    The same for tablets
      --focus <x>         Point of the video's width to centre those crops on: 0%-100%, left,
                          center or right; two values are phone,tablet (default: 50%).
                          A range such as 26%-74% moves them while scrolling
      --zoom-out <0-30%>  Show more of the video's width in those crops, continuing the picture
                          above or below. Never more than looks right in this video
  -o, --out <dir>         Output folder (default: public/sequence)
  -b, --base-url <url>    Public URL of the output folder (default: derived from --out)
  -f, --frames <n>        Frames, 2-20000, capped at the video's own (default: 15/s, at least 120)
  -q, --quality <0-100>   WebP quality (default: 82-84, or 80 with --widths)
  -w, --widths <m,t,d>    Three uncropped widths (default: up to 2560, portrait crops for phones)
      --lossless          Lossless WebP (much heavier, hurts LCP; not recommended)
      --ffmpeg <path>     ffmpeg binary (default: FFMPEG_PATH, bundled ffmpeg-static, then PATH)
      --force             Replace the sequence in the output folder. Files that are not
                          Scrollframe's are never replaced
  -y, --yes               Do not ask about the project: only frames, or set up with --framework,
                          -o and --base-url
      --no-light-sets     Do not add the lighter sets (0.6 of each size) that the player
                          uses only on a slow connection (Chrome/Android report it)
      --framework <name>  next, react, angular, vue or html (instead of the suggestion)
      --name <Name>       Component name (default: from the video, e.g. HeroSequence)
      --no-install        Do not install the scrollframe package
```

By default the CLI follows the video:

- **Frames:** 15 per second (at least 120, never more than the video has), over 40vh of scroll per second (at least 300vh). Two minutes are 1800 frames: the page downloads a coarse pass and then only what is near the scroll, and keeps about two dozen of them decoded.
- **Sizes:** full frames at 1920 and 2560 px, and for portrait screens a 3:5 crop (phones) and a 4:5 crop (tablets) of the centre, the part `object-fit: cover` would show anyway, or of the point given with `--focus`. The page picks by the shape and pixel density of the screen.
- **Light sets:** each size also gets a lighter copy at 0.6 of its width and height (same crop and quality; none under 320 px wide), in `mobile-light/`, `tablet-light/` and so on, listed under `lightSets` in `manifest.json` with the `base` set it replaces. The player uses one instead of its base only when the browser reports a slow connection through the Network Information API (Chrome and Android); on fast connections and in Safari or Firefox nothing changes. They add to the deploy, not to what a visitor on a fast connection downloads. `--no-light-sets` leaves them out; `--widths` never makes them.
- With `--widths` you get three uncropped sizes picked by viewport width instead: mobile ≤ 767px, tablet ≤ 1279px, desktop above.

Frames are never upscaled beyond the source video. Expect about 4.5 MB per second of video in the deploy (two minutes of 4K: about 530 MB); a visitor downloads a fraction of it.

Generating again into the same folder needs `--force`, or **Replace** in `edit`. It replaces the whole previous sequence, also the sizes the new one no longer has, and only that: a folder with anything other than frames in it, or a `manifest.json` that is not a sequence's, such as a web app's, is yours. If the new frames need the name of something of yours, the CLI stops before writing anything and says what is in the way.

### One video or one per screen

One video is enough: phones and tablets get a crop of its centre.

```bash
npx @scrollframe/cli hero.mp4
```

If what matters is not in the centre, `--focus` says where it is across the video, from `0%` (left edge) to `100%` (right edge), or `left`, `center` or `right`. Two values are for phones and tablets:

```bash
npx @scrollframe/cli hero.mp4 --focus 70%
npx @scrollframe/cli hero.mp4 --focus 70%,60%
```

- To find the percentage, pause the video and look at how far across the frame the subject is: halfway is `50%`, three quarters of the way to the right is `75%`.
- The crops, their light sets and their posters are centred on that point, moved just enough to stay inside the video. Their size does not change.
- Desktop frames and videos given with `--mobile` or `--tablet` are used whole and ignore it. It cannot be combined with `--widths`, whose sizes are not cropped.

If one position does not fit the whole video, let the crop move. Use it when the subject crosses the picture, or when the scene is wide and everything in it matters:

```bash
npx @scrollframe/cli hero.mp4 --focus 26%-74%
npx @scrollframe/cli hero.mp4 --focus 26%-74%,50%
```

- It goes from the first position to the second along the frames. Nothing is made up: it is always the real picture.

If the crop is only a little too tight, `--zoom-out` shows more of the width and continues the picture above or below. It is for a product on a plain background, such as black or a smooth wall; most other videos allow none, and `--focus` with two positions suits them better:

```bash
npx @scrollframe/cli hero.mp4 --zoom-out 15%
```

- The CLI looks at the video first and never goes past what looks right in it: it lowers the value, or leaves it out, and says so.
- It takes one value or `phone,tablet`, up to 30%, and like `--focus` it only applies to the crops of the first video.

Or choose it on the video. `edit` opens a page on your computer with what a phone and a tablet will show:

```bash
npx @scrollframe/cli edit hero.mp4
```

- Drag the frame of each screen, or move it with the arrow keys. It starts where it finds most detail; that is only a suggestion, so check it.
- **Move while scrolling** gives the frame a Start and an End, and **Zoom out** goes as far as looks right for that place. Both are off until you use them.
- **Generate** writes the frames into your project, the same ones `--focus` and `--zoom-out` give, and the terminal prints that command. It can also save the cropped videos, `hero-mobile.mp4` and `hero-tablet.mp4`, next to yours.
- It asks before replacing a previous sequence or video, never replaces other files, does not set up the project, and nothing leaves your computer. Close the page or press Ctrl+C to finish.
- It takes `--focus` and `--zoom-out` (to start there), `-o`, `--base-url`, `--frames`, `--quality`, `--lossless`, `--no-light-sets`, `--ffmpeg` and `--force`. A cropped video that is already there is only replaced after asking, also with `--force`.

If you also have the scene filmed or edited for other screens, give each its own video. Both flags are optional:

```bash
npx @scrollframe/cli hero.mp4 --mobile hero-mobile.mp4 --tablet hero-tablet.mp4
```

- The first video is for desktop, and for any screen without a video of its own. The others are used whole, never cropped or upscaled.
- Portrait videos suit best: 9:16 for phones, 3:4 for tablets. The CLI warns when one is too wide for its screen.
- Every screen gets the same number of frames, spread over the whole of its video, so keep the same scenes and a similar length: the CLI says so when lengths differ by more than 10%. If one video has fewer frames than planned, all of them use that number and the CLI says which video set it. Only a `--frames` higher than a video has is an error.
- They cannot be combined with `--widths`, which makes three uncropped sizes of one video.

### ffmpeg

scrollframe reads videos with ffmpeg. If it is not on your computer, which is usual with npm 12 and later, the first run asks:

```
Scrollframe reads videos with ffmpeg, which is not on this computer: npm blocked its download.
Download it now from github.com/eugeneware/ffmpeg-static? (Y/n)
```

Press Enter: it downloads it once and carries on. Nothing is downloaded without that answer, and your npm configuration does not change.

Without a terminal (CI, scripts) it does not ask: it stops and prints the command to use. For a project, allow the install script of [`ffmpeg-static`](https://github.com/eugeneware/ffmpeg-static):

```bash
npm install-scripts approve ffmpeg-static && npm rebuild ffmpeg-static
```

Or install ffmpeg on your system, or pass `--ffmpeg <path>` / set `FFMPEG_PATH`.

## Component props

| Prop | Default | Description |
| --- | --- | --- |
| `manifest` | required | Contents of the generated `manifest.json` |
| `alt` | required | Poster alt text: describe the scene |
| `scrollLength` | the manifest's, or `"300vh"` | Scroll distance; longer is slower |
| `fullWidth` | `true` | Span the page whatever the width of the parent; `false` follows the parent |
| `priority` | `true` | Eager, high-priority poster. Set `false` below the fold |
| `baseUrl` | manifest | Serve frames from a CDN |
| `onProgress` | — | `(progress, frameIndex) => void` |
| `className`, `style`, `overlayClassName` | — | Styling hooks |
| `sf-effect` | `"scroll"` | How the [texts that come and go](#texts-that-come-and-go) do it |

## Any framework or plain HTML: `<scroll-sequence>`

`@scrollframe/element` is a standard custom element, so it can be used wherever you control the HTML. It is tested in Angular, Vue and static HTML; in other frameworks and server-rendered sites, make sure `src` points at the URL where your site serves `manifest.json`. It renders in the light DOM: overlay children stay real, indexable HTML, styled by your own CSS. Children are never moved, so framework-managed content keeps working.

### Plain HTML (no build step)

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@scrollframe/element@0.12/dist/scroll-sequence.css" />
<script src="https://cdn.jsdelivr.net/npm/@scrollframe/element@0.12" defer></script>

<scroll-sequence src="/sequence/manifest.json" alt="Barista pouring latte art" scroll-length="400vh">
  <h1>Specialty coffee, roasted in Madrid</h1>
</scroll-sequence>
```

Load the stylesheet in `<head>`: it lays out the poster and the overlay before the script runs.

### Server-rendered poster (best LCP)

With only `src`, the poster appears once the manifest has been fetched. Render the stage on the server and the poster is painted with the HTML; the element adopts it instead of rendering its own:

```js
import { readFile } from "node:fs/promises";
import { parseManifest, renderStageMarkup } from "@scrollframe/core";

const alt = "Barista pouring latte art";
const manifest = parseManifest(JSON.parse(await readFile("public/sequence/manifest.json", "utf8")));
const html = `<scroll-sequence src="/sequence/manifest.json" alt="${alt}">
  ${renderStageMarkup(manifest, { alt })}
  <h1>Specialty coffee, roasted in Madrid</h1>
</scroll-sequence>`;
```

### With a bundler

```js
import "@scrollframe/element"; // registers <scroll-sequence>
import "@scrollframe/element/style.css";
```

The `manifest` property takes the imported JSON instead of fetching `src`.

**Angular** (standalone component; files in `public/` are served from the site root):

```ts
import { CUSTOM_ELEMENTS_SCHEMA, Component } from "@angular/core";
import "@scrollframe/element";

@Component({
  selector: "app-hero",
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <scroll-sequence src="/sequence/manifest.json" alt="Barista pouring latte art" (sf-progress)="onProgress($event)">
      <h1>Specialty coffee, roasted in Madrid</h1>
    </scroll-sequence>
  `,
})
export class HeroComponent {
  onProgress(event: Event) {
    const { progress, frame } = (event as CustomEvent<{ progress: number; frame: number }>).detail;
  }
}
```

Add `@scrollframe/element/style.css` to the `styles` array in `angular.json`. To pass the JSON instead of fetching `src`, import it with a path relative to the component (for `src/app/hero/hero.ts`: `import manifest from "../../../public/sequence/manifest.json"`) and bind `[manifest]="manifest"`.

**Vue** (tell the compiler the tag is a custom element):

```js
// vite.config.js
vue({ template: { compilerOptions: { isCustomElement: (tag) => tag === "scroll-sequence" } } });
```

```vue
<script setup>
import "@scrollframe/element";
import "@scrollframe/element/style.css";
import manifest from "../public/sequence/manifest.json";
</script>

<template>
  <scroll-sequence :manifest.prop="manifest" alt="Barista pouring latte art" @sf-progress="(e) => console.log(e.detail)">
    <h1>Specialty coffee, roasted in Madrid</h1>
  </scroll-sequence>
</template>
```

### Attributes, property and events

| Name | Description |
| --- | --- |
| `src` | URL of `manifest.json`. Ignored when the `manifest` property is set. |
| `manifest` (property) | The manifest object, e.g. an imported `manifest.json`. |
| `alt` | Describes the scene: the poster's alt text, the image search engines index. |
| `scroll-length` | Scroll distance of the section (default: the manifest's, or `300vh`). Longer = slower playback. |
| `full-width` | `false` follows the width of the parent. By default the element spans the page. |
| `base-url` | Overrides the manifest `baseUrl` (e.g. a CDN). |
| `priority="false"` | For a sequence below the fold: the poster loads lazily. |
| `sf-from`, `sf-to` (on children) | Show that child only in that stretch of the scroll. See [Texts that come and go](#texts-that-come-and-go). |
| `sf-effect` (here or on children) | How those texts come and go: `scroll` (default), `rise`, `fade`, `slide`, `zoom`, `blur`, `words` or `reveal`. |
| `sf-progress` event | `detail: { progress, frame }` while scrolling. `--sf-progress` is also set for CSS. |
| `sf-ready` event | The first frame is painted on the canvas. |
| `sf-error` event | `detail: { error }`: the manifest could not be loaded or is invalid. |

## Development

```bash
pnpm install
pnpm test        # vitest, including an end-to-end run with real ffmpeg
pnpm typecheck
pnpm build
pnpm lint        # Biome lint (errors fail; warnings are advisory)
pnpm coverage    # vitest with V8 coverage; fails below the floors in vitest.config.ts
pnpm size        # gzip size of the built entries against their budgets (run pnpm build first)
pnpm e2e         # packs the tarballs, installs them in a throwaway app and runs the CLI + Playwright (Chromium) suites
```

`pnpm e2e` builds the consumer project in your temp folder (`--work <dir>` to change it) and prints where the Playwright report and the recorded scroll video are.

### Quality gates

| Gate | Limit | Where it is set |
| --- | --- | --- |
| Coverage (all `packages/*/src`) | lines 98%, statements 98%, branches 93%, functions 99% | `vitest.config.ts` |
| `@scrollframe/core` `dist/index.js` | 8700 B gzip | `scripts/check-size.mjs` |
| `@scrollframe/core` `dist/internal.js` | 4800 B gzip | `scripts/check-size.mjs` |
| `@scrollframe/react` `dist/index.js` | 1250 B gzip | `scripts/check-size.mjs` |
| `@scrollframe/element` `dist/index.global.js` | 11800 B gzip | `scripts/check-size.mjs` |

`pnpm size` never builds, and fails when an entry is missing, empty or over budget. To check another checkout, pass its root: `node scripts/check-size.mjs <repo-root>`.

### CI

Every pull request and push to `main` runs:

| Job | What it proves |
| --- | --- |
| `unit` | Unit tests, typecheck and build on Node 22/24 (Linux) and Node 22 (macOS, Windows) |
| `quality` | Biome lint, coverage floors, build and size budgets on Node 24 (Linux) |
| `package` | The packed tarballs pass `publint` and `arethetypeswrong` |
| `cli e2e` | The tarballs install with plain npm on Linux (Node 22.12, the newest 22 and 24), macOS and Windows, and the CLI turns a synthetic ffmpeg video into a valid sequence |
| `cli e2e (npm 12, …)` | With install scripts blocked and no ffmpeg on PATH, the CLI explains the missing binary, also for `edit`, and the commands it prints work |
| `browser e2e` | A React app built from the tarballs scrubs the right frame for each scroll position in Chromium, Firefox and WebKit, loads only the set for the viewport, loads late, retries failed frames, respects reduced motion and causes no layout shift. With React 18 and 19, a server-rendered page hydrates without a warning |
| `CI passed` | Required check on `main`. Every job above must pass except the two advisory macOS jobs, which are required only during release verification. |

The macOS ARM64 unit and CLI jobs run on the maintainer's Mac, a self-hosted runner labelled `scrollframe-mac`: GitHub's hosted macOS ARM64 runners were often never assigned. The runner wipes its work folder and caches after every job, and it never runs pull requests from forks (those also need approval before any workflow runs). On pull requests and pushes to `main`, `CI passed` does not wait for the macOS jobs, so an offline Mac never blocks a merge. Release verification does need them, so publishing waits until the Mac is online. Runner setup and cleanup: [docs/mac-runner.md](docs/mac-runner.md). Their results stay visible on the job, but they never mark the run red (`continue-on-error`). The `macOS advisory report` job lists their real results in its summary and raises a warning annotation when one did not pass, saying whether no runner picked it up (the Mac is offline) or the job failed. Release verification (`release.yml` calling CI with `require-macos: true`) requires both macOS jobs, so npm is never published without them.

The `scroll-demo-video` artifact of each run is a recording of the scroll through the test sequence.

Releases use [Changesets](https://github.com/changesets/changesets): run `pnpm changeset` and merge to `main`. The release workflow opens a "chore: version packages" PR; merging it starts the publish job, which waits for the owner's approval on the protected `npm` environment before publishing to npm (requires the `NPM_TOKEN` secret). If that release run fails (for example a CI job never got a runner), run the Release workflow by hand on `main` (Actions → Release → Run workflow, or `gh workflow run release.yml --ref main`): the package names and versions must match the latest merged Changesets PR on `main`. Only unpublished versions are retried, after the same CI and approval. Registry errors other than a missing version stop the retry.

After publishing, the workflow creates one GitHub release for the version, `Scrollframe <version>` with the tag `v<version>`; each npm package also gets its own git tag. The text comes from `docs/releases/<version>.md` if you wrote one, or else from the package changelogs. If only this last job fails, the packages are already on npm: re-run that job. How to write the notes, preview them or redo a past release: [docs/releases/README.md](docs/releases/README.md).

## License

MIT
