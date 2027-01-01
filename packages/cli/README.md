# @scrollframe/cli

Installs the `scrollframe` command.

```bash
npx @scrollframe/cli hero.mp4
```

It needs Node.js 22.12 or later. It is only a command: there is nothing to import from it.

## One video or one per screen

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
- It takes `--focus` and `--zoom-out` (to start there), `--4k`, `-o`, `--base-url`, `--frames`, `--quality`, `--lossless`, `--no-light-sets`, `--ffmpeg` and `--force`. A cropped video that is already there is only replaced after asking, also with `--force`.

If you also have the scene filmed or edited for other screens, give each its own video. Both flags are optional:

```bash
npx @scrollframe/cli hero.mp4 --mobile hero-mobile.mp4 --tablet hero-tablet.mp4
```

- The first video is for desktop, and for any screen without a video of its own. The others are used whole, never cropped or upscaled.
- Portrait videos suit best: 9:16 for phones, 3:4 for tablets. The CLI warns when one is too wide for its screen.
- Every screen gets the same number of frames, spread over the whole of its video, so keep the same scenes and a similar length: the CLI says so when lengths differ by more than 10%. If one video has fewer frames than planned, all of them use that number and the CLI says which video set it. Only a `--frames` higher than a video has is an error.
- They cannot be combined with `--widths`, which makes three uncropped sizes of one video.

## How close to the video

When it ends, the command says how much each size looks like the video: `quality 96/100`, where 100 is identical. Most sizes of a good video are over 90. On a large screen, such as a MacBook or a 4K monitor, what helps is more pixels: `--4k` adds frames of up to 3840 px wide, if the video has them. [More about it](https://github.com/JavierCornejoLeal/scrollframe#how-close-to-the-video).

## Generating again

Generating again into the same folder needs `--force`, or **Replace** in `edit`. It replaces the whole previous sequence, also the sizes the new one no longer has, and only that: a folder with anything other than frames in it, or a `manifest.json` that is not a sequence's, such as a web app's, is yours. If the new frames need the name of something of yours, the CLI stops before writing anything and says what is in the way.

## Light sets

Besides one frame set per screen type, it writes a lighter set for each (`mobile-light/`, `tablet-light/`, ..., listed under `lightSets` in `manifest.json`). The player uses them only on a slow connection, as reported by the Network Information API (Chrome and Android); elsewhere nothing changes. `--no-light-sets` leaves them out, and `--widths` never makes them.

## More

[Every option and exit code](https://github.com/JavierCornejoLeal/scrollframe/blob/main/docs/reference.md#command-line). See the [scrollframe documentation](https://github.com/JavierCornejoLeal/scrollframe#readme).
