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

## Constrained connections (unit simulation)

`packages/core/test/sequence.test.ts` ("downloads on a constrained connection") simulates a link where each download arrives a fixed time after its request, six at a time, on a virtual clock advanced one animation frame per step. After 3 seconds of startup downloads, the scroll sweeps the section to the end and back in 2 seconds each, with the default smoothing, then rests for 1 second at each end. Each sweep records the median distance between the frame on the canvas and the engine's frame, the distinct frames shown, the endpoint, the most requests in flight and repeated requests.

With 400 ms downloads (15 frames per second) and 1,800 frames, 0.5.4 trailed by a median of 16 frames forward and 12 back and showed 60 and 63 frames. The test requires at most 10 frames in each direction, at least 65 distinct frames, exact endpoints, six requests in flight and no repeated download. With 240 frames, at 400 ms and 17 ms, it requires the 0.5.4 results or better.

The same startup then jumps a 1,200-frame sequence to frames 900, 150, 1100, 600 and 37, as in the browser comparison, staying 2 seconds on each. Per jump it records when the destination reaches the canvas, the distinct frames shown and the share of animation frames that show the engine's frame. At 400 ms and 800 ms, each jump must match 0.5.4 or do better on all three, with six requests in flight and no repeated download. Before the prediction was limited to where the scroll gets, the destination of the jump to 150 arrived at 1,117 ms instead of 717 ms (400 ms downloads), and the destination of the jump to 37 arrived at 1,983 ms instead of 1,167 ms (800 ms downloads). A further test jumps to frame 900 so the downloads in flight arrive after the scroll has stopped, while the engine still eases: the next six requests must be consecutive frames within 3 of the engine's frame, as in 0.5.4, not spaced out ahead of it.

The prediction now applies only while the scroll position itself moved on the last animation frame. In the slow-link browser benchmark (ABBA against 0.5.4, chromium, firefox and webkit, 12/12 passed), forward sweeps showed 114–126 distinct frames vs 72–75 (canvas-to-engine gap p95 4–10 vs 15–19 frames) and reverse sweeps 123–128 vs 104–112 (gap p95 4–7 vs 11–16 frames). Jumps showed 56–61 distinct frames vs 55–61, gap p50/p95 5–6/212–247 vs 4–11/227–262 frames and equal settle time; on-target samples stayed slightly lower, 37–47/108 vs 44–54/108.

The simulation fixes each download time and ignores shared bandwidth and decode cost. Confirm with the throttled browser benchmark above or a paired real-frame run.

## Two-minute sequence (all browsers)

In the same prepared fixture, run three samples sequentially to avoid competing for CPU. It runs in the `chromium`, `firefox` and `webkit` projects; pick one with `--project`:

```sh
npx playwright test tests/performance-long.spec.mjs --project=chromium --repeat-each=3 --workers=1
```

The test generates 120 seconds of `testsrc2` at 10 fps (1,200 distinct 640×360 WebPs, quality 70). It drives the packaged core at 1280×720, DPR 1, without network throttling. A loopback HTTP server serves the frames with `Content-Length` and `Cache-Control: no-store`. Intercepted Playwright responses can hide `encodedBodySize` in WebKit and cause artificial refetches. Two seconds of scrolling traverse the entire sequence, first forward and then backward. Five jumps target frames 900, 150, 1100, 600 and 37. This tests long-sequence scheduling, not real-world video compression or two minutes of playback.

Read `performance-long.json` in the Playwright report. Each animation frame produces one sample, taken first in the frame: the frame on the canvas (read from a binary marker painted into every frame), the frame the engine asks for (its last `onProgress`), the frame the scroll position implies now (from `scrollY`) and the time. `settleMs` ends when the recorded canvas and the engine agree on the endpoint. Seeing the final image early as a fallback does not count as arrival. Each phase records:

- **On target:** `framesOnTarget` is the share of samples where the canvas shows the frame the engine asks for. `offTarget` counts the mismatches (including frames ahead of the target, not necessarily stalls), how many frames away they are (`framesAway`) and the longest consecutive stretch in milliseconds (`longestMs`).
- **Easing lag:** `easingLag.frames` is how far the engine trails the scroll position; `framesAtRender` compares it with the scroll position it rendered against, which removes the one-frame order of the scroll driver. `easingLag.ms` is how long ago the scroll passed the frame the engine asks for. The engine eases on purpose (80 ms by default), so this lag is design, not a stall.
- **Frame changes:** `frameChangeMs` covers input to first change and the gaps between changes through the target. Each gap is split: a **stall** when, at some sample inside it, the engine asked for a frame the canvas did not show (`frameChangeStallMs`, `stallOver50Ms`); otherwise **easing**, because the engine asked for no other frame (`frameChangeEasingMs`, `easingOver50Ms`). The last frames of a jump arrive slowly because of easing, not decoding. Compare with `rafMs` and `rafOver50Ms` to tell a repeated image from a delayed browser callback.
- **Direction:** `changesAgainstDirection` counts visible changes back against the step's direction (flicker), and `shownNotAskedSamples` counts samples showing a frame outside the range from the starting frame to the furthest frame the engine has asked for. Backward flicker fails the test. The second count is diagnostic: the closest available frame can be ahead of the target.
- **Overhead:** after the other phases, the forward sweep runs again without canvas readback, checking only its endpoints. `overhead.instrumented` and `overhead.bare` give `rafMs` over the sweep span with and without readback. The bare pass is network-warm, so compare cadence only. A similar median does not prove that readback has no cost.
- **Memory:** `peakLiveBytes` estimates open decoded bitmaps (width × height × 4), not heap, GPU or process memory. `decoded` includes repeated decodes. Teardown must release every bitmap. `bitmaps` is `null` when the browser uses the image-element path instead of `ImageBitmap`. Memory assertions run in Chromium only.

Limit: a page cannot observe physical display timestamps. A sample is the canvas content the compositor receives for a frame, read in the next animation frame. A compositor or display delay after that point is not measured.
- **Transfer:** `requestedBytes` and `deliveredBytes` count compressed frame bodies requested and completed during each phase, including time for downloads to settle. They exclude HTTP overhead. Revisiting a frame downloads it again only after it was let go: frames within 600 of the position and the coarse pass are always kept, and up to 64 MB of further compressed frames (scaled down below 4 GB of device memory), nearest first.

Compare runs on the same host. Timing distributions are diagnostic, not CI limits. The test checks target frames, minimum visible changes, no backward flicker, bounded bitmap memory (Chromium), request invariants and cleanup.

### Slow link (all browsers)

`tests/performance-slow.spec.mjs` runs the same phases and checks on a phone profile (390×844, DPR 2, touch) over a slow link. The test's own HTTP server applies 100 ms before the first byte and paces every frame body through one shared 5 Mbps link, so it behaves the same in `chromium`, `firefox` and `webkit`. Its report, `performance-long-slow.json`, also records the link throughput per phase. To compare a published core on the same harness, set `SCROLLFRAME_CORE_FILE` to its `dist/index.js` and alternate runs (ABBA); see `e2e/README.md`.

## Acceptance criteria

- Reduce the first complete batch by more than 70% on the reference clip. Report later network totals separately: background refinement spends some of that saving.
- Retain at least 90% of baseline image changes in both directions for each test condition.
- Lower peak live decoded bytes for the reference sets without changing the source images. A simulated memory hint is not a physical low-memory device test.
