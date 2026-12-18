// Long-sequence benchmark: two minutes of video (1200 frames) played by the published ScrollSequence
// (Chromium bitmap path) through a startup, a fast forward sweep, a fast reverse sweep and jumps.
// Per phase it records when the visible frame really changes (decoded from a marker painted into every
// frame) apart from the rAF cadence, the decoded-bitmap memory alive at once and the frame bytes moved.
// Times are reported, not asserted; the assertions are correctness, bounds the engine guarantees and cleanup.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const [SECONDS, FPS, WIDTH, HEIGHT] = [120, 10, 640, 360];
const FRAMES = SECONDS * FPS;
const FRAME_BYTES = WIDTH * HEIGHT * 4;
/** Scroll distance is (FRAMES - 1) * PX_PER_FRAME, so scrolling to PX_PER_FRAME * i stands exactly on frame i. */
const PX_PER_FRAME = 3;
const [SWEEP_MS, JANK_MS] = [2_000, 50];
const JUMPS = [900, 150, 1100, 600, 37];
/** Decoded frames kept (MAX_DECODED in core) plus decodes that can resolve together (DECODE_SLOTS). */
const DECODE_CEILING = 24 + 4;
/** A long sequence never starts by downloading every frame (EAGER_FRAMES in core). */
const STARTUP_MAX_REQUESTS = 300;
/** The coarse pass of a long sequence: every ceil(FRAMES / 60)-th frame and the last, never let go. */
const COARSE = [...Array(60).keys()].map((k) => k * Math.ceil(FRAMES / 60)).concat(FRAMES - 1);
/** Index marker: 16 bars of 40 px over the top 32 px; bar 0 white, bars 1-11 the index in binary, the rest black. */
const [BAR, BITS] = [40, 11];
const FRAME_RE = /\/__long\/sequence\/main\/frame-(\d{4})\.webp$/;
const CORE = readFileSync(fileURLToPath(import.meta.resolve("@scrollframe/core")), "utf8");

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
body { margin: 0; background: #000 } section { height: calc(100vh + ${(FRAMES - 1) * PX_PER_FRAME}px) } footer { height: 100vh }
.stage { position: sticky; top: 0; height: 100vh } canvas { display: block; width: 100%; height: 100% }
</style></head><body><section><div class="stage"><canvas></canvas></div></section><footer></footer>
<script type="module">
import { ScrollSequence, parseManifest } from "/__long/core.js";
const container = document.querySelector("section");
const canvas = document.querySelector("canvas");
const manifest = parseManifest({ version: 1, frameCount: ${FRAMES}, baseUrl: "/__long/sequence", pattern: "frame-{index}.webp",
  padding: 4, poster: "poster.webp", sets: [{ name: "main", maxViewportWidth: null, width: ${WIDTH}, height: ${HEIGHT}, dir: "main" }] });
let sequence;
const bench = (window.__long = {
  target: null, rafs: [], changes: [], invalid: 0,
  start() {
    const t0 = performance.now();
    sequence = new ScrollSequence({ container, canvas, manifest, onProgress: (_, frame) => (bench.target = frame) }).start();
    return t0;
  },
  destroy: () => sequence.destroy(),
  // The frame on screen: null while the canvas shows none, -1 for a garbled marker.
  shown() {
    const row = canvas.getContext("2d").getImageData(0, 16, ${WIDTH}, 1).data;
    const white = (bar) => row[(bar * ${BAR} + ${BAR / 2}) * 4] > 128;
    if (!white(0)) return null;
    for (let bar = ${BITS + 1}; bar < 16; bar++) if (white(bar)) return -1;
    let index = 0;
    for (let bit = 0; bit < ${BITS}; bit++) if (white(bit + 1)) index |= 1 << bit;
    return index < ${FRAMES} ? index : -1;
  },
  // Every rAF timestamp, and the timestamps at which the visible frame changed (read once per rAF).
  sample() {
    let last = null;
    const tick = () => {
      const now = performance.now();
      bench.rafs.push(now);
      const frame = bench.shown();
      if (frame === -1) bench.invalid++;
      else if (frame !== null && frame !== last) bench.changes.push({ t: now, frame: (last = frame) });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  },
  sweep(from, to, ms) {
    const t0 = performance.now();
    return new Promise((resolve) => {
      const step = (now) => {
        const t = Math.max(0, Math.min((now - t0) / ms, 1));
        scrollTo(0, Math.round((from + (to - from) * t) * ${PX_PER_FRAME}));
        if (t < 1) requestAnimationFrame(step);
        else resolve(t0);
      };
      requestAnimationFrame(step);
    });
  },
  jump(frame) {
    const t0 = performance.now();
    scrollTo(0, frame * ${PX_PER_FRAME});
    return t0;
  },
});
</script></body></html>`;

/** Two minutes of ffmpeg's testsrc2 at 10 fps with the index marker, as 1200 WebP files (ffmpeg-static). */
function generateFrames() {
  const ffmpeg = createRequire(import.meta.url)("ffmpeg-static");
  expect(ffmpeg, "ffmpeg-static binary installed with @scrollframe/cli").toBeTruthy();
  const bars = [`drawbox=x=0:y=0:w=${WIDTH}:h=32:color=black:t=fill`, `drawbox=x=0:y=0:w=${BAR}:h=32:color=white:t=fill`];
  for (let bit = 0; bit < BITS; bit++) {
    bars.push(`drawbox=x=${(bit + 1) * BAR}:y=0:w=${BAR}:h=32:color=white:t=fill:enable='mod(floor(n/${2 ** bit}),2)'`);
  }
  const dir = mkdtempSync(join(tmpdir(), "scrollframe-long-"));
  try {
    execFileSync(ffmpeg, [
      "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `testsrc2=size=${WIDTH}x${HEIGHT}:rate=${FPS}:duration=${SECONDS}`,
      "-vf", bars.join(","), "-frames:v", String(FRAMES), "-c:v", "libwebp", "-quality", "70", "-start_number", "0",
      join(dir, "frame-%04d.webp"),
    ]);
    const files = readdirSync(dir).sort();
    expect(files).toEqual([...Array(FRAMES).keys()].map((i) => `frame-${String(i).padStart(4, "0")}.webp`));
    return files.map((file) => readFileSync(join(dir, file)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const round = (value) => +value.toFixed(1);
const bytes = (entries) => entries.reduce((sum, r) => sum + r.bytes, 0);
const gaps = (times) => times.slice(1).map((t, i) => t - times[i]);
const percentile = (sorted, p) => round(sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]);
const dist = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? { count: sorted.length, p50: percentile(sorted, 50), p95: percentile(sorted, 95), max: round(sorted.at(-1)) } : { count: 0 };
};

test.use({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });

test("a two-minute sequence (1200 frames, 640x360) stays correct and bounded through sweeps and jumps", async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "measures Chromium's ImageBitmap decode path");
  test.setTimeout(240_000);
  const t = Date.now();
  const frames = generateFrames();
  const generateMs = Date.now() - t;
  expect(new Set(frames.map((frame) => createHash("sha1").update(frame).digest("hex"))).size).toBe(FRAMES);
  const totalBytes = bytes(frames.map((frame) => ({ bytes: frame.length })));

  // Frame requests as the engine makes them (route) and as the browser completes them.
  const [requests, delivered, inFlight] = [[], [], new Set()];
  let [overlaps, failed] = [0, 0];
  await page.route("**/__long/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/__long/") return route.fulfill({ contentType: "text/html", body: PAGE });
    if (pathname === "/__long/core.js") return route.fulfill({ contentType: "text/javascript", body: CORE });
    const match = pathname.match(FRAME_RE);
    if (!match) return route.fulfill({ status: 404 });
    const index = Number(match[1]);
    if (inFlight.has(index)) overlaps++;
    inFlight.add(index);
    requests.push({ index, bytes: frames[index].length });
    return route.fulfill({ contentType: "image/webp", body: frames[index] }).catch(() => {}); // page closed
  });
  const completed = (ok) => (request) => {
    const match = request.url().match(FRAME_RE);
    if (!match) return;
    inFlight.delete(Number(match[1]));
    if (ok) delivered.push({ index: Number(match[1]), bytes: frames[Number(match[1])].length });
    else failed++;
  };
  page.on("requestfinished", completed(true));
  page.on("requestfailed", completed(false));
  // Decoded bitmaps alive at once (width x height x 4 from creation until close); no deviceMemory hint.
  await page.addInitScript(() => {
    const stats = (window.__bitmaps = { live: 0, peak: 0, created: 0, closed: 0 });
    const [open, create, close] = [new Set(), window.createImageBitmap.bind(window), ImageBitmap.prototype.close];
    window.createImageBitmap = (...args) => create(...args).then((bitmap) => {
      open.add(bitmap);
      stats.created++;
      stats.peak = Math.max(stats.peak, (stats.live += bitmap.width * bitmap.height * 4));
      return bitmap;
    });
    ImageBitmap.prototype.close = function () {
      if (open.delete(this)) {
        stats.closed++;
        stats.live -= this.width * this.height * 4;
      }
      return close.call(this);
    };
  });

  /** Waits until no frame download is pending and none started across two polls. */
  const settle = async () => {
    let previous = -1;
    await expect.poll(() => {
      const stable = requests.length === previous && delivered.length + failed === requests.length;
      previous = requests.length;
      return stable;
    }, { intervals: [300], timeout: 30_000 }).toBe(true);
  };
  const shown = () => page.evaluate(() => window.__long.shown());
  const phases = {};
  const shownFrames = new Set();

  /** Runs steps of [action returning its page time, frame it must end on]; then the downloads it caused settle. */
  async function measure(name, steps) {
    const firstRequest = requests.length;
    const firstDelivery = delivered.length;
    const before = await page.evaluate(() => {
      const stats = window.__bitmaps;
      stats.peak = stats.live;
      return { ...stats };
    });
    const results = [];
    for (const [run, endpoint] of steps) {
      const from = await shown();
      const t0 = await run();
      await expect.poll(shown, { message: `${name}: frame ${endpoint} on screen` }).toBe(endpoint);
      expect(await page.evaluate(() => window.__long.target), `${name}: engine target`).toBe(endpoint);
      // The canvas can update between rAF samples. Wait for the marker in the
      // recording too, rather than silently using an earlier sample as the endpoint.
      await page.waitForFunction(([start, end]) => {
        const last = window.__long.changes.at(-1);
        return last?.frame === end && last.t >= start;
      }, [t0, endpoint]);
      const { rafs, changes } = await page.evaluate((start) => ({
        rafs: window.__long.rafs.filter((t) => t >= start),
        changes: window.__long.changes.filter((c) => c.t >= start),
      }), t0);
      const settledAt = changes.at(-1).t;
      let previous = from;
      const against = changes.filter(({ frame }) => {
        const back = previous !== null && Math.sign(frame - previous) === -Math.sign(endpoint - from);
        previous = frame;
        return back;
      }).length;
      results.push({ t0, settledAt, rafs: rafs.filter((r) => r <= settledAt), changes, against });
    }
    await settle();
    const after = await page.evaluate(() => ({ ...window.__bitmaps }));
    const asked = requests.slice(firstRequest);
    const earlier = new Set(requests.slice(0, firstRequest).map((r) => r.index));
    const visible = results.flatMap((r) => r.changes.map((c) => c.frame));
    visible.forEach((frame) => shownFrames.add(frame));
    // Time from the input to the first visible change, then between consecutive visible changes, until the endpoint.
    const intervals = results.flatMap((r) => gaps([r.t0, ...r.changes.map((c) => c.t)]));
    const rafs = results.flatMap((r) => gaps(r.rafs));
    return (phases[name] = {
      steps: results.length,
      settleMs: results.map((r) => round(r.settledAt - r.t0)),
      visibleChanges: visible.length,
      distinctFrames: new Set(visible).size,
      changesAgainstDirection: results.reduce((sum, r) => sum + r.against, 0),
      frameChangeMs: dist(intervals),
      jankOver50Ms: intervals.filter((v) => v > JANK_MS).length,
      rafMs: dist(rafs),
      rafOver50Ms: rafs.filter((v) => v > JANK_MS).length,
      network: {
        requests: asked.length, uniqueFrames: new Set(asked.map((r) => r.index)).size,
        refetchedFromEarlierPhases: new Set(asked.filter((r) => earlier.has(r.index)).map((r) => r.index)).size,
        requestedBytes: bytes(asked), deliveredBytes: bytes(delivered.slice(firstDelivery)),
      },
      bitmaps: {
        peakLiveBytes: after.peak, peakFrames: round(after.peak / FRAME_BYTES), liveAtEndFrames: round(after.live / FRAME_BYTES),
        decoded: after.created - before.created, closed: after.closed - before.closed,
      },
    });
  }

  await page.goto("/__long/");
  await page.waitForFunction(() => window.__long);
  await page.evaluate(() => window.__long.sample());
  const startup = await measure("startup", [[() => page.evaluate(() => window.__long.start()), 0]]);
  const sweep = (from, to) => () => page.evaluate(([a, b, ms]) => window.__long.sweep(a, b, ms), [from, to, SWEEP_MS]);
  const forward = await measure("forward", [[sweep(0, FRAMES - 1), FRAMES - 1]]);
  const reverse = await measure("reverse", [[sweep(FRAMES - 1, 0), 0]]);
  const jumps = await measure("jumps", JUMPS.map((frame) => [() => page.evaluate((f) => window.__long.jump(f), frame), frame]));

  const requestsBeforeDestroy = requests.length;
  await page.evaluate(() => window.__long.destroy());
  await expect.poll(() => page.evaluate(() => window.__bitmaps.live)).toBe(0);
  await page.waitForTimeout(500);
  const bitmaps = await page.evaluate(() => ({ ...window.__bitmaps }));
  const invalidMarkers = await page.evaluate(() => window.__long.invalid);
  const timesRequested = (index) => requests.filter((r) => r.index === index).length;

  const report = {
    video: { seconds: SECONDS, fps: FPS, frames: FRAMES, size: `${WIDTH}x${HEIGHT}`, totalBytes, generateMs },
    scroll: { pxPerFrame: PX_PER_FRAME, sweepMs: SWEEP_MS, jumps: JUMPS },
    units: {
      "*Ms": "milliseconds of page time (performance.now); frameChangeMs is the input to the first visible change, then between visible changes, until the endpoint; rafMs is the rAF cadence over the same span",
      "jankOver50Ms / rafOver50Ms": "count of those intervals above 50 ms",
      "network.*Bytes": "compressed WebP bodies of frame URLs requested (route) or completed (requestfinished) from the phase start until its downloads settle",
      "bitmaps.*": `decoded ImageBitmaps alive at once, bytes = width x height x 4; frames = bytes / ${FRAME_BYTES}; peak within the phase`,
    },
    phases,
    teardown: { ...bitmaps, requestsAfterDestroy: requests.length - requestsBeforeDestroy },
    invariants: { overlappingRequests: overlaps, failedRequests: failed, invalidMarkers, coarseRequestedOnce: COARSE.every((i) => timesRequested(i) === 1) },
  };
  await testInfo.attach("performance-long.json", { body: JSON.stringify(report, null, 2), contentType: "application/json" });
  console.log(`long sequence benchmark: ${JSON.stringify(report)}`);

  // Startup: the coarse pass and what is near, never the whole sequence.
  expect(COARSE.filter((i) => !requests.slice(0, startup.network.requests).some((r) => r.index === i))).toEqual([]);
  expect(startup.network.requests).toBeLessThanOrEqual(STARTUP_MAX_REQUESTS);
  // Sweeps animate (a smoke floor, not a fluency budget) and a monotonic sweep never asks for a frame twice.
  for (const phase of [forward, reverse]) {
    expect(phase.distinctFrames).toBeGreaterThanOrEqual(10);
    expect(phase.network.requests).toBe(phase.network.uniqueFrames);
  }
  expect(jumps.settleMs).toHaveLength(JUMPS.length);
  // Network: no frame is requested while its previous request is in flight; the coarse pass is kept.
  expect(report.invariants).toEqual({ overlappingRequests: 0, failedRequests: 0, invalidMarkers: 0, coarseRequestedOnce: true });
  expect([...shownFrames].filter((frame) => !requests.some((r) => r.index === frame))).toEqual([]);
  // Memory: decoded frames stay within the engine's window in every phase.
  for (const phase of Object.values(phases)) expect(phase.bitmaps.peakFrames).toBeLessThanOrEqual(DECODE_CEILING);
  expect(forward.bitmaps.decoded).toBeGreaterThan(0);
  // Teardown: every bitmap closed and nothing downloaded afterwards.
  expect(bitmaps.created).toBeGreaterThan(0);
  expect(bitmaps.closed).toBe(bitmaps.created);
  expect(report.teardown.requestsAfterDestroy).toBe(0);
});
