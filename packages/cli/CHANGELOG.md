# @scrollframe/cli

## 0.14.0

### Minor Changes

- 9523f2d: When it ends, the command says how close each size is to the video, from 0 to 100: `desktop 1920x1080 22.6 MB quality 96/100`.

  `--4k` adds frames of up to 3840 px wide for the screens that have pixels for them, such as a MacBook or a 4K monitor. Without it, the frames are the same as before.

### Patch Changes

- Updated dependencies [27b20e5]
  - @scrollframe/core@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [6f4b1a4]
  - @scrollframe/core@0.13.0

## 0.12.1

### Patch Changes

- Updated dependencies [32cf61b]
- Updated dependencies [833805f]
  - @scrollframe/core@0.12.1

## 0.12.0

### Minor Changes

- f25601c: It needs Node.js 22.12 or later. Node 20 no longer gets fixes, and the first versions of Node 22 can hang when a command ends. With an older one the command stops and says so.

  **What to change:** update Node.js if `node --version` says less than 22.12.

  The videos that `scrollframe edit` saves have the names of the options that take them: `hero-mobile.mp4`, for `--mobile`, and `hero-tablet.mp4`. The first one was `hero-phone.mp4`. One you already have is left as it is.

  **What to change:** if something of yours looks for `hero-phone.mp4`, use the new name.

  Before replacing a cropped video that is already there, the editor now always asks, also with `--force`: `hero-mobile.mp4` may be the one you made yourself.

  It is only a command. The functions that could be imported from `@scrollframe/cli` are gone: they were never documented, and nothing else changes for whoever runs it.

  **What to change:** if you import something from `@scrollframe/cli`, run the command instead: `npx @scrollframe/cli hero.mp4`.

### Patch Changes

- Updated dependencies [f25601c]
  - @scrollframe/core@0.12.0

## 0.11.1

### Patch Changes

- 3c0edb5: The first run no longer stops when npm 12 has blocked the download of ffmpeg: in a terminal, the CLI asks whether to download it now and carries on with the same command, also for `edit`. Without a terminal it stops as before, and the command it prints is now the one to copy, with `edit` and the arguments given.
- 8849d95: `--force`, and Replace in `scrollframe edit`, no longer delete files of yours. The CLI used to take any folder called `mobile`, `tablet` or `desktop` in the output folder for its own, and any `manifest.json`: with `-o public --force`, for example, a `public/mobile` with your photos was deleted with everything inside, and the `public/manifest.json` of a web app was replaced. Next to a `manifest.json`, `large` and the `-light` folders could be lost too.

  Now it looks at what they have. Only frames and the manifest of a sequence are replaced. If the new frames need a name that something of yours has, it stops before writing anything, with or without `--force`, and says what is in the way. A previous sequence is replaced as before, and an empty folder no longer needs `--force`.

## 0.11.0

### Minor Changes

- a1d85ac: Choose what phones and tablets see on the video itself. `npx @scrollframe/cli edit hero.mp4` opens a page on your computer with the video and what each screen will show: drag the frame of each one, starting from a suggestion, and generate. The frames go straight into your project, the same ones `--focus` gives, and the terminal prints that command. It can also save the cropped videos, `hero-phone.mp4` and `hero-tablet.mp4`, ready for the web. It asks before replacing anything and nothing leaves your computer. Every other command works as before; `scrollframe edit` alone still means a video called "edit".
- 9802ff8: Phone and tablet crops can move while scrolling: `--focus 26%-74%` goes from one position to the other along the frames. They can also show a little more of the video: `--zoom-out 15%` continues the picture above or below, and never more than looks right in that video. The CLI checks it first and says when it lowers the value. Both are in the page of `scrollframe edit` too, off until you use them. Without them the frames are the same as before.

  The CLI also refuses to replace a folder that has the video inside, which used to delete the video. A run that fails removes the output folder it had just created, if it is empty. And the commands it prints now include file names with accents and letters of any language.

## 0.10.0

### Minor Changes

- 2a24823: Choose what phones and tablets see. `--focus 70%` centres their crops on that point of the video's width instead of on the middle, moved just enough to stay inside the video; `left`, `center` and `right` work too, and `--focus 70%,60%` gives phones and tablets their own. Light sets and posters follow. Desktop frames and videos given with `--mobile` or `--tablet` are used whole and ignore it, and the CLI says so when there is nothing to move. Without the flag nothing changes. It cannot be combined with `--widths`, whose sizes are not cropped.

## 0.9.0

### Patch Changes

- Updated dependencies [f473104]
  - @scrollframe/core@0.9.0

## 0.8.0

### Minor Changes

- 3885faa: Block the page bounce from the manifest. The CLI now always writes `"blockOverscroll": false` in `manifest.json`; change it to `true` and the page no longer bounces past its top or bottom on a fast scroll, which made the scene seem to jump. While a sequence is on the page, the engine sets `overscroll-behavior-y: none` on `<html>`, also with reduced motion or Save-Data, and gives back the inline value the page had when the last one stops. It is off by default because it affects the whole page and disables pull-to-refresh in some mobile browsers. Generating again with `--force` keeps a `true` you had set. Manifests without the field behave as before, and older cores ignore it.
- 690f26e: One video or one per screen: `scrollframe hero.mp4 --mobile hero-mobile.mp4 --tablet hero-tablet.mp4`. Both flags are optional. A screen with its own video uses it whole instead of a crop of the main one, and all of them share the number of frames, spread over each whole video. The CLI says when the lengths differ by more than 10% or a video is too wide for its screen. If a video has fewer frames than planned, all of them use that number; only an explicit `--frames` higher than a video has is an error, before anything is replaced. With a single video nothing changes. The flags cannot be combined with `--widths`.

### Patch Changes

- Updated dependencies [3885faa]
  - @scrollframe/core@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [0af1466]
  - @scrollframe/core@0.7.0

## 0.6.0

### Minor Changes

- d9c1ee5: Light frame sets for slow connections. The CLI now writes, next to each adaptive set, a light set at 60% of its width (`mobile-light`, `tablet-light`, `desktop-light`), listed in the manifest's new optional `lightSets` field; `--no-light-sets` turns them off, and `--widths` never makes them. The engine uses the light set only when the browser reports a slow connection (Network Information API: `effectiveType` 2G or 3G, or a `downlink` below 5 Mbps, so Chrome and Android today) and keeps it for the whole visit; the new `lightSets` option (`"auto"`, `"always"`, `"never"`) overrides that. Measured on a 5 Mbps phone link, the light set starts about 2 seconds sooner and keeps forward scrolling two to three times closer to the scroll position. Save-Data and reduced motion still show only the poster. Older cores ignore `lightSets` and keep choosing among `sets`.

### Patch Changes

- Updated dependencies [8b705cf]
- Updated dependencies [d9c1ee5]
  - @scrollframe/core@0.6.0

## 0.5.1

### Patch Changes

- 45619de: Ctrl+C while generating no longer leaves a `.scrollframe-new-*` folder behind now and then. The CLI used to remove the folder while frames were still being encoded on other threads, which could write into it afterwards. It now stops ffmpeg, waits for the frames in progress, removes the folder and then exits. A second Ctrl+C still exits at once.
- Updated dependencies [b339952]
  - @scrollframe/core@0.5.1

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

## 0.4.0

### Minor Changes

- af0707e: The CLI no longer decides how to set up a project: it suggests, and you confirm. It used to report success on WordPress, Django, Gatsby, Expo and other projects where the result could not work.

  **Breaking:** `--yes` alone now only generates the frames. To set up without questions pass `--yes --framework <name> -o <folder> --base-url <url>`; `--yes` with only some of them, including just `-o` or `--base-url`, exits 2 and changes nothing.

  - In a terminal you see the framework, the frames folder and its URL, and answer `y`, `e` (correct them) or `n` (frames only, which used to cancel: use Ctrl+C to cancel). Enter is a yes only for a standard project; anything unusual needs an explicit answer.
  - The last line reports what happened, with the poster and frame URLs to open. An incomplete set-up exits 1, also when it leaves a step to you (the Angular stylesheet).
  - A base URL used for a set-up (`--base-url` or typed) is now checked, because it is written into your code. Some values that 0.3.0 accepted exit 2 as `--base-url`, also if you only wanted the frames in a terminal:
    - with spaces (other than around it), commas, quotes, backslashes, backticks, control or invisible characters, or any of `< > { } | ^ ? #` (so no query string);
    - empty, only `/`, or starting with `//` without a host;
    - with a scheme other than lowercase `http:` or `https:`, or a relative path that has a `:` or starts with a dot other than `./` and `../` (write `./.frames`).
  - Plain HTML loads the released version of `@scrollframe/element` from the CDN, also when the CLI version differs.
  - `RunDeps.ask` replaces `RunDeps.confirm`, which still works but is deprecated: it can only confirm a standard suggestion, and otherwise confirms the frames alone.

## 0.3.0

### Minor Changes

- 889b2ea: `npx @scrollframe/cli hero.mp4` now sets up your project: in a terminal it detects Next.js, React, Angular, Vue or plain HTML, shows a plan and, after one confirmation, installs the matching scrollframe package with your package manager and writes a ready-to-use component (or a plain HTML snippet with the poster already rendered). It fixes `overflow-x: hidden` on `html`/`body` (as in the Next.js 16 starter), which stops the sequence from staying pinned. New flags: `--yes`, `--framework`, `--name`, `--no-install`. Without a terminal and without `--yes` it only generates the frames, as before.

  `@scrollframe/core` warns in the console when an ancestor's overflow stops the sequence from staying pinned, and exports `findStickyBlocker`.

### Patch Changes

- Updated dependencies [889b2ea]
  - @scrollframe/core@0.3.0

## 0.2.0

### Patch Changes

- Updated dependencies [6ca8263]
  - @scrollframe/core@0.2.0

## 0.1.1

### Patch Changes

- d97500a: Fix the npm release: `@scrollframe/react@0.1.0` shipped a `workspace:^` dependency and could not be installed, so 0.1.1 publishes it with a real `@scrollframe/core` range. The CLI is now published as `@scrollframe/cli` (npm rejects the unscoped `scrollframe` name as too similar to an existing package); the command is still `scrollframe`, run it with `npx @scrollframe/cli <video>`. Publishing with plain `npm publish` is now refused.
- Updated dependencies [d97500a]
  - @scrollframe/core@0.1.1

## 0.1.0

### Minor Changes

- 1261515: Initial release: `scrollframe` CLI (video to responsive WebP frames + manifest), `@scrollframe/core` canvas engine and `@scrollframe/react` `<ScrollSequence>` component.

### Patch Changes

- 7bbf7ed: Explain a missing bundled ffmpeg: when npm blocked ffmpeg-static's install script (npm 12+ default), the CLI now says so and prints the exact fixes (`npx --allow-scripts=ffmpeg-static scrollframe <video>`, or `npm install-scripts approve ffmpeg-static && npm rebuild ffmpeg-static`).
- Updated dependencies [1261515]
  - @scrollframe/core@0.1.0
