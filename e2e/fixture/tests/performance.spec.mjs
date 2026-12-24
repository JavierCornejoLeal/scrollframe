// Regression benchmark for progressive loading and the adaptive decode window (Chromium bitmap path).
// It drives the published @scrollframe/core on a self-contained page with synthetic WebP frames and
// measures transfers, retained pixels and visible changes per sweep, on the local route and on a
// simulated slow link. The change count depends on runner speed; elapsed times are diagnostics only.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { recordBenchmark } from "./baseline.mjs";

const FRAMES = 240;
const WIDTH = 1280;
const HEIGHT = 720;
const FRAME_BYTES = WIDTH * HEIGHT * 4;
/** navigator.deviceMemory hint, in GB: the decode window then fits 10 frames of 1280x720. */
const MEMORY_GB = 1;
const BUDGET = {
  /** Share of frames (and of their bytes) downloaded before the scroll moves. Eager loading is 100%. */
  initialShare: 0.35,
  /** Share once the visitor has stayed near the sequence without scrolling. */
  refinedShare: 0.6,
  /** Live decoded bitmaps at any moment: the 1 GB window plus decodes in flight, well under 24. */
  peakBitmaps: 16,
  /** Distinct frames that must reach the screen in each direction of a 1.5 s sweep. */
  minChanges: 24,
};
/** Slow scenario: one 5 Mbps link shared by every frame response, 100 ms latency each, sweep at 2 s. */
const SLOW = { bitsPerSecond: 5_000_000, latencyMs: 100, sweepAfterMs: 2_000 };
const FRAME_RE = /\/__bench\/sequence\/desktop\/frame-(\d{4})\.webp$/;
const CORE = readFileSync(fileURLToPath(import.meta.resolve("@scrollframe/core")), "utf8");

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
body { margin: 0; background: #000 } section { height: 400vh } footer { height: 100vh }
.stage { position: sticky; top: 0; height: 100vh } canvas { display: block; width: 100%; height: 100% }
</style></head><body><section><div class="stage"><canvas></canvas></div></section><footer></footer>
<script type="module">
import { ScrollSequence, parseManifest } from "/__bench/core.js";
const container = document.querySelector("section");
const canvas = document.querySelector("canvas");
const manifest = parseManifest({ version: 1, frameCount: ${FRAMES}, baseUrl: "/__bench/sequence", pattern: "frame-{index}.webp",
  padding: 4, poster: "poster.webp", sets: [{ name: "desktop", maxViewportWidth: null, width: ${WIDTH}, height: ${HEIGHT}, dir: "desktop" }] });
let sequence;
window.__bench = {
  start: () => void (sequence = new ScrollSequence({ container, canvas, manifest }).start()),
  destroy: () => sequence.destroy(),
  // The frame on screen, read from the bars painted into every frame: bar 0 is a white marker,
  // bars 1-8 the index in binary. null while the canvas shows no frame.
  shown() {
    const row = canvas.getContext("2d").getImageData(0, 32, ${WIDTH}, 1).data;
    const white = (bar) => row[(bar * 128 + 64) * 4] > 128;
    if (!white(0) || white(9)) return null;
    let index = 0;
    for (let bit = 0; bit < 8; bit++) if (white(bit + 1)) index |= 1 << bit;
    return index;
  },
  changes: { forward: 0, backward: 0, forwardFrames: new Set(), backwardFrames: new Set() },
  direction: "forward",
  sample() {
    let last = this.shown();
    const tick = () => {
      const now = this.shown();
      if (now !== null && last !== null && now !== last) {
        // A late or out-of-order draw cannot earn credit for the other sweep.
        const direction = now > last ? "forward" : "backward";
        if (direction === this.direction) {
          this.changes[direction]++;
          this.changes[direction + "Frames"].add(now);
        }
      }
      if (now !== null) last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  },
  sweep(from, to, ms) {
    this.direction = to > from ? "forward" : "backward";
    const distance = container.offsetHeight - innerHeight;
    const startedAt = performance.now();
    return new Promise((resolve) => {
      const step = (now) => {
        const t = Math.min((now - startedAt) / ms, 1);
        scrollTo(0, Math.round((from + (to - from) * t) * distance));
        if (t < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
  },
};
</script></body></html>`;

/** Distinct, realistic 1280x720 WebPs, encoded by the browser so the test needs no tool or file. */
async function generateFrames(page) {
  const encoded = await page.evaluate(
    async ({ frames, width, height }) => {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext("2d");
      const out = [];
      for (let i = 0; i < frames; i++) {
        const gradient = ctx.createLinearGradient(0, 0, width, height);
        gradient.addColorStop(0, `hsl(${(i * 1.5) % 360} 70% 35%)`);
        gradient.addColorStop(1, `hsl(${(i * 1.5 + 140) % 360} 60% 20%)`);
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);
        for (let k = 0; k < 40; k++) {
          ctx.fillStyle = `hsl(${(k * 37 + i * 3) % 360} 80% 60% / 0.5)`;
          ctx.beginPath();
          ctx.arc((k * 97 + i * 5) % width, 120 + ((k * 53 + i * 2) % (height - 160)), 20 + (k % 7) * 9, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = "#fff";
        ctx.font = "bold 160px sans-serif";
        ctx.fillText(String(i).padStart(3, "0"), 460, 460);
        // Frame index bars (see shown()): 10 bars of 128 px across the top 64 px.
        for (let bar = 0; bar < 10; bar++) {
          const on = bar === 0 || (bar <= 8 && (i >> (bar - 1)) & 1);
          ctx.fillStyle = on ? "#fff" : "#000";
          ctx.fillRect(bar * 128, 0, 128, 64);
        }
        const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.8 });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (let j = 0; j < bytes.length; j += 0x8000) binary += String.fromCharCode(...bytes.subarray(j, j + 0x8000));
        out.push({ type: blob.type, data: btoa(binary) });
      }
      return out;
    },
    { frames: FRAMES, width: WIDTH, height: HEIGHT },
  );
  expect(encoded.every((frame) => frame.type === "image/webp")).toBe(true);
  expect(new Set(encoded.map((frame) => frame.data)).size).toBe(FRAMES);
  return encoded.map((frame) => Buffer.from(frame.data, "base64"));
}

let cachedFrames;

/** Every response waits the latency, then its bytes take turns on one link at the aggregate rate. */
function slowLink({ bitsPerSecond, latencyMs }) {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
  let freeAt = 0;
  return async (bytes) => {
    await sleep(latencyMs);
    freeAt = Math.max(performance.now(), freeAt) + (bytes * 8 * 1000) / bitsPerSecond;
    await sleep(freeAt - performance.now());
  };
}

test.use({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });

/** Serves the page, the core and the frames (through `deliver` when given) and counts bitmaps. */
async function serve(page, frames, deliver) {
  const totalBytes = frames.reduce((sum, frame) => sum + frame.length, 0);
  const requests = [];
  let finished = 0;
  await page.route("**/__bench/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/__bench/") return route.fulfill({ contentType: "text/html", body: PAGE });
    if (pathname === "/__bench/core.js") return route.fulfill({ contentType: "text/javascript", body: CORE });
    const match = pathname.match(FRAME_RE);
    if (!match) return route.fulfill({ status: 404 });
    const index = Number(match[1]);
    requests.push({ index, bytes: frames[index].length });
    if (deliver) await deliver(frames[index].length);
    return route.fulfill({ contentType: "image/webp", body: frames[index] }).catch(() => {}); // page closed
  });
  page.on("requestfinished", (request) => FRAME_RE.test(new URL(request.url()).pathname) && finished++);

  // Memory hint and bitmap accounting (width x height x 4 from creation until close), before any script.
  await page.addInitScript((memory) => {
    performance.setResourceTimingBufferSize(1_000);
    Object.defineProperty(Navigator.prototype, "deviceMemory", { configurable: true, get: () => memory });
    const stats = (window.__bitmaps = { live: 0, peak: 0, created: 0, closed: 0 });
    const open = new Set();
    const create = window.createImageBitmap.bind(window);
    window.createImageBitmap = (...args) =>
      create(...args).then((bitmap) => {
        open.add(bitmap);
        stats.created++;
        stats.peak = Math.max(stats.peak, (stats.live += bitmap.width * bitmap.height * 4));
        return bitmap;
      });
    const close = ImageBitmap.prototype.close;
    ImageBitmap.prototype.close = function () {
      if (open.delete(this)) {
        stats.closed++;
        stats.live -= this.width * this.height * 4;
      }
      return close.call(this);
    };
  }, MEMORY_GB);

  /** Waits until no frame download is pending and none started across two polls. */
  const settle = async () => {
    let previous = -1;
    await expect
      .poll(() => {
        const stable = requests.length === previous && finished === requests.length;
        previous = requests.length;
        return stable;
      }, { intervals: [300], timeout: 30_000 })
      .toBe(true);
  };
  const phase = () => {
    const unique = new Set(requests.map((r) => r.index));
    const bytes = requests.reduce((sum, r) => sum + r.bytes, 0);
    return { requests: requests.length, unique: unique.size, bytes, byteShare: +(bytes / totalBytes).toFixed(3) };
  };
  return { totalBytes, requests, settle, phase, pending: () => requests.length - finished };
}

test("progressive loading and the decode window stay within budget (1280x720, 1 GB hint)", async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "measures Chromium's ImageBitmap decode path");
  test.setTimeout(180_000);
  const timings = {};
  const mark = (name, since) => (timings[name] = Date.now() - since);

  let t = Date.now();
  const frames = (cachedFrames ??= await generateFrames(page));
  mark("generateMs", t);
  const { totalBytes, settle, phase } = await serve(page, frames);

  // The clock is paused before the engine starts, so the 2.5 s refinement only runs when told to.
  await page.clock.install({ time: new Date("2025-01-01T00:00:00Z") });
  await page.goto("/__bench/");
  await page.waitForFunction(() => window.__bench);
  await page.clock.pauseAt(new Date("2025-01-01T00:01:00Z"));
  t = Date.now();
  await page.evaluate(() => window.__bench.start());
  await settle();
  mark("initialMs", t);
  const initial = phase();

  t = Date.now();
  await page.clock.fastForward(3_000);
  await settle();
  mark("refineMs", t);
  const refined = phase();

  // Scroll through in 1.5 s, hold 900 ms and reverse in 1.5 s, counting frames that reach the screen.
  await page.clock.resume();
  await expect.poll(() => page.evaluate(() => window.__bench.shown())).toBe(0);
  await page.evaluate(() => window.__bench.sample());
  t = Date.now();
  await page.evaluate(() => window.__bench.sweep(0, 1, 1500));
  await expect.poll(() => page.evaluate(() => window.__bench.shown())).toBe(FRAMES - 1);
  mark("forwardSettledMs", t);
  await page.waitForTimeout(900);
  t = Date.now();
  await page.evaluate(() => window.__bench.sweep(1, 0, 1500));
  await expect.poll(() => page.evaluate(() => window.__bench.shown())).toBe(0);
  mark("reverseSettledMs", t);
  const changes = await page.evaluate(() => {
    const { forward, backward, forwardFrames, backwardFrames } = window.__bench.changes;
    return { forward, backward, forwardFrames: forwardFrames.size, backwardFrames: backwardFrames.size };
  });
  const scrolled = phase();

  await page.evaluate(() => window.__bench.destroy());
  await expect.poll(() => page.evaluate(() => window.__bitmaps.live)).toBe(0);
  const bitmaps = await page.evaluate(() => window.__bitmaps);

  const report = {
    frames: FRAMES, size: `${WIDTH}x${HEIGHT}`, deviceMemoryGB: MEMORY_GB, totalBytes, budget: BUDGET,
    initial, refined, scrolled, changes,
    bitmaps: { ...bitmaps, peakFrames: +(bitmaps.peak / FRAME_BYTES).toFixed(2), peakMB: +(bitmaps.peak / 1e6).toFixed(1) },
    timings,
  };
  await testInfo.attach("performance-benchmark.json", { body: JSON.stringify(report, null, 2), contentType: "application/json" });
  console.log(`performance benchmark: ${JSON.stringify(report)}`);
  // Regression gate against the committed baseline (baseline.mjs), asserted after the budgets below.
  const gate = recordBenchmark({ testInfo, attachment: "performance-benchmark.json", browser: browserName, report });

  // No frame is downloaded twice.
  expect(scrolled.unique).toBe(scrolled.requests);
  // Progressive loading: a fraction first, more after the refinement, not the whole sequence.
  expect(initial.requests).toBeGreaterThan(0);
  expect(initial.requests).toBeLessThanOrEqual(FRAMES * BUDGET.initialShare);
  expect(initial.bytes / totalBytes).toBeLessThanOrEqual(BUDGET.initialShare);
  expect(refined.requests).toBeGreaterThan(initial.requests);
  expect(refined.requests).toBeLessThanOrEqual(FRAMES * BUDGET.refinedShare);
  expect(refined.bytes / totalBytes).toBeLessThanOrEqual(BUDGET.refinedShare);
  // Frames reach the screen in both directions.
  expect(changes.forwardFrames).toBeGreaterThanOrEqual(BUDGET.minChanges);
  expect(changes.backwardFrames).toBeGreaterThanOrEqual(BUDGET.minChanges);
  // The adaptive decode window: bounded peak, every bitmap closed by teardown.
  expect(bitmaps.created).toBeGreaterThan(0);
  expect(bitmaps.peak).toBeLessThanOrEqual(BUDGET.peakBitmaps * FRAME_BYTES);
  expect(bitmaps.closed).toBe(bitmaps.created);
  if (gate.enforced) expect(gate.failed, gate.message).toEqual([]);
});

test("on a slow 5 Mbps link a sweep started mid-download draws and settles (1280x720, 1 GB hint)", async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "measures Chromium's ImageBitmap decode path");
  test.setTimeout(180_000);
  const frames = (cachedFrames ??= await generateFrames(page));
  const { totalBytes, requests, phase, pending } = await serve(page, frames, slowLink(SLOW));
  const settled = (frame) => expect.poll(() => page.evaluate(() => window.__bench.shown()), { timeout: 60_000 }).toBe(frame);
  const timings = {};
  let t;

  await page.goto("/__bench/");
  await page.waitForFunction(() => window.__bench);
  await page.evaluate(() => window.__bench.start());
  await page.waitForTimeout(SLOW.sweepAfterMs);
  await settled(0);
  // The sweep starts on partial coverage, with downloads still in flight, as a visitor would.
  const atSweep = { ...phase(), finished: requests.length - pending(), pending: pending() };
  await page.evaluate(() => window.__bench.sample());
  t = Date.now();
  await page.evaluate(() => window.__bench.sweep(0, 1, 1500));
  await settled(FRAMES - 1);
  timings.forwardSettledMs = Date.now() - t;
  await page.waitForTimeout(900);
  t = Date.now();
  await page.evaluate(() => window.__bench.sweep(1, 0, 1500));
  await settled(0);
  timings.reverseSettledMs = Date.now() - t;
  const changes = await page.evaluate(() => {
    const { forward, backward, forwardFrames, backwardFrames } = window.__bench.changes;
    return { forward, backward, forwardFrames: forwardFrames.size, backwardFrames: backwardFrames.size };
  });
  // What the browser saw: each frame response from request start to its last byte.
  const seen = await page.evaluate((source) => performance.getEntriesByType("resource")
    .filter((entry) => new RegExp(source).test(new URL(entry.name).pathname) && entry.responseEnd > 0)
    .map((entry) => ({ index: Number(new URL(entry.name).pathname.slice(-9, -5)), start: entry.startTime, end: entry.responseEnd })), FRAME_RE.source);
  const seenBytes = seen.reduce((sum, entry) => sum + frames[entry.index].length, 0);
  const spanMs = Math.max(...seen.map((e) => e.end)) - Math.min(...seen.map((e) => e.start));
  const network = {
    responses: seen.length,
    minResponseMs: Math.round(Math.min(...seen.map((e) => e.end - e.start))),
    mbps: +((seenBytes * 8) / spanMs / 1000).toFixed(2),
  };
  const scrolled = phase();

  await page.evaluate(() => window.__bench.destroy());
  await expect.poll(() => page.evaluate(() => window.__bitmaps.live)).toBe(0);
  const bitmaps = await page.evaluate(() => window.__bitmaps);

  // Routes can arrive during teardown. Keep the end-of-scroll metrics and check
  // duplicates through cleanup using totals from the same observation.
  const afterCleanup = phase();
  const report = { profile: SLOW, frames: FRAMES, totalBytes, atSweep, scrolled, afterCleanup, network, changes, bitmaps: { ...bitmaps, peakFrames: +(bitmaps.peak / FRAME_BYTES).toFixed(2) }, timings };
  await testInfo.attach("performance-slow-network.json", { body: JSON.stringify(report, null, 2), contentType: "application/json" });
  console.log(`slow network benchmark: ${JSON.stringify(report)}`);
  const gate = recordBenchmark({ testInfo, attachment: "performance-slow-network.json", browser: browserName, report });

  // The throttle took effect: every response paid the latency, the aggregate stayed within 5 Mbps.
  expect(network.responses).toBeGreaterThan(0);
  expect(network.minResponseMs).toBeGreaterThanOrEqual(SLOW.latencyMs - 5);
  expect(network.mbps).toBeLessThanOrEqual((SLOW.bitsPerSecond / 1e6) * 1.02);
  // The sweep began on partial coverage: under the startup share delivered, nothing waited for the rest.
  expect(atSweep.finished).toBeGreaterThan(0);
  expect(atSweep.finished).toBeLessThan(FRAMES * BUDGET.initialShare);
  expect(scrolled.unique).toBe(scrolled.requests);
  expect(afterCleanup.unique).toBe(afterCleanup.requests);
  // Frames still reach the screen in both directions; the endpoints settled above.
  expect(changes.forwardFrames).toBeGreaterThanOrEqual(BUDGET.minChanges);
  expect(changes.backwardFrames).toBeGreaterThanOrEqual(BUDGET.minChanges);
  expect(bitmaps.peak).toBeLessThanOrEqual(BUDGET.peakBitmaps * FRAME_BYTES);
  expect(bitmaps.closed).toBe(bitmaps.created);
  if (gate.enforced) expect(gate.failed, gate.message).toEqual([]);
});
