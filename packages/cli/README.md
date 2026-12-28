# @scrollframe/cli

Installs the `scrollframe` command.

```bash
npx @scrollframe/cli hero.mp4
```

## One video or one per screen

One video is enough: phones and tablets get a crop of its centre.

```bash
npx @scrollframe/cli hero.mp4
```

If you also have the scene filmed or edited for other screens, give each its own video. Both flags are optional:

```bash
npx @scrollframe/cli hero.mp4 --mobile hero-mobile.mp4 --tablet hero-tablet.mp4
```

- The first video is for desktop, and for any screen without a video of its own. The others are used whole, never cropped or upscaled.
- Portrait videos suit best: 9:16 for phones, 3:4 for tablets. The CLI warns when one is too wide for its screen.
- Every screen gets the same number of frames, spread over the whole of its video, so keep the same scenes and a similar length: the CLI says so when lengths differ by more than 10%. If one video has fewer frames than planned, all of them use that number and the CLI says which video set it. Only a `--frames` higher than a video has is an error.
- They cannot be combined with `--widths`, which makes three uncropped sizes of one video.

## Light sets

Besides one frame set per screen type, it writes a lighter set for each (`mobile-light/`, `tablet-light/`, ..., listed under `lightSets` in `manifest.json`). The player uses them only on a slow connection, as reported by the Network Information API (Chrome and Android); elsewhere nothing changes. `--no-light-sets` leaves them out, and `--widths` never makes them.

## More

See the [scrollframe documentation](https://github.com/JavierCornejoLeal/scrollframe#readme).
