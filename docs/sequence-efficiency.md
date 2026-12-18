# Sequence efficiency: review and validation

Review the two changes in order. Compare each step with its immediate predecessor so that download savings are not attributed to the decoder.

| Change | Baseline | Check |
| --- | --- | --- |
| Progressive preload | 0.5.0 | Compare initial image bytes and image changes on rapid forward and reverse scroll. |
| Adaptive decode window | Progressive preload | Compare peak live decoded pixels and browser memory without changing image requests. |

## Reproduce the comparison

Use the same generated WebP files for both builds. The reference clip was 15.68 seconds of 4K footage, yielding 235 frames. Use a fresh browser context per run.

1. Test desktop (1440 × 810, DPR 1) and a mobile viewport (390 × 844, DPR 2). Count completed image responses and sum their encoded body sizes before scrolling.
2. On the local network, wait two seconds. Repeat at 5 Mbps with 100 ms latency, starting after two seconds and again after twelve seconds.
3. Scroll through the section in 1.5 seconds, hold for 900 ms and reverse in 1.5 seconds. Count distinct image changes in each direction, not just animation callbacks.
4. Compare the settled canvas with the first and last source frames. Check that leaving and returning to the preload margin does not duplicate successful downloads.
5. For Chromium's bitmap path, estimate live pixel bytes as width × height × 4 from bitmap creation until close. Record process memory separately and check teardown.

## Automated regression benchmark

`e2e/fixture/tests/performance.spec.mjs` runs with `npm run test:browser` in the packed e2e fixture (Chromium only; other engines skip it). It needs no files or network: it encodes 240 distinct 1280 × 720 WebP frames in the browser, serves them and the installed `@scrollframe/core` from the page's origin, and sets a 1 GB `navigator.deviceMemory` hint.

The clock is paused, so the startup batch and the 2.5-second refinement are measured as separate phases without racing real time. It then sweeps forward and back in 1.5 seconds each, reading the frame index from bars painted into every frame, so only frames that actually reach the canvas count. Bitmaps are counted from `createImageBitmap` until `close`, including teardown.

It fails when:

- the startup batch exceeds 35% of the frames or bytes, or the refined batch exceeds 60%;
- refinement downloads nothing, or a frame is downloaded twice;
- fewer than 24 distinct frames reach the screen in either direction, or a sweep does not settle on the first or last frame;
- live bitmaps ever exceed 16 frames (the 24-frame window ignoring the hint fails), or any bitmap stays open after `destroy()`.

A second, separate test repeats the sweep on a simulated slow link: every frame response waits 100 ms, then its bytes share one 5 Mbps budget with all other frame responses. It starts the sweep two seconds after start-up on real time, while the startup batch is still downloading, and fails when:

- a frame response arrives in under 100 ms or frames arrive at more than 5 Mbps in total, as measured by the browser's resource timing (so a throttle that silently stopped working fails);
- the startup share or more had already arrived when the sweep started, or no frame had;
- fewer than 24 distinct frames reach the screen in either direction, or a sweep does not settle on the first or last frame within 60 seconds;
- a frame is downloaded twice, live bitmaps exceed 16 frames, or any bitmap stays open after `destroy()`.

The slow-link report counts frame requests twice: `scrolled` at the end of the sweep and `afterCleanup` after teardown. A request can reach the test server between those points. Each snapshot compares its own total with its own unique count, so a new frame is allowed but a duplicate still fails.

The measurements and timings are attached to the Playwright report as `performance-benchmark.json` and `performance-slow-network.json`. Elapsed times include polling and are diagnostics only. Visible counts depend on runner speed; the 24-change floor catches severe stalls in both tests, not the relative 90% acceptance criterion below. Neither test compares one run against another; use the manual paired reference run above for that comparison. To run it alone in a prepared fixture:

```sh
npx playwright test tests/performance.spec.mjs --project=chromium
```

## Acceptance criteria

- Reduce the first complete batch by more than 70% on the reference clip. Report later network totals separately: background refinement spends some of that saving.
- Retain at least 90% of baseline image changes in both directions for each test condition.
- Lower peak live decoded bytes for the reference sets without changing the source images. A simulated memory hint is not a physical low-memory device test.
