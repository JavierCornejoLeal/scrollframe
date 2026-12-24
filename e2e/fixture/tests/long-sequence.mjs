// Long-sequence benchmark harness, shared by performance-long.spec.mjs (desktop, unthrottled loopback) and
// performance-slow.spec.mjs (mobile, 100 ms / 5 Mbps shared link). Two minutes of video (1200 frames) played by the
// published ScrollSequence through a startup, a fast forward sweep, a fast reverse sweep and jumps, in every
// browser project.
// On every animation frame it records the frame on the canvas (decoded from a marker painted into every frame),
// the frame the engine asks for (onProgress), the frame the scroll position implies, and the time. Per phase it
// reports how often the canvas shows what the engine asks for, how long it does not (decode stalls), how far the
// engine trails the scroll (easing), and splits the gaps between visible changes into easing and stalls. One extra,
// uninstrumented forward sweep measures what the per-frame canvas readback costs. Decoded-bitmap memory is
// reported where the engine decodes ImageBitmaps (Chromium). Times are reported, not asserted; the assertions are
// correctness, bounds the engine guarantees and cleanup.
// Limit: a page cannot see when the display physically shows a frame; a sample is the canvas content the
// compositor receives for the next frame, read at the start of an animation frame.
// Throttling lives in the test's own HTTP server (not CDP, which is Chromium-only), so it applies in every browser.
// SCROLLFRAME_CORE_FILE=<path to an index.js> serves that core bundle instead of the resolved @scrollframe/core,
// to compare a published version on the same harness (see e2e/README.md).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { recordBenchmark } from "./baseline.mjs";

/** The desktop profile of performance-long.spec.mjs. */
export const DESKTOP = { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 };
/**
 * A phone. No isMobile: Playwright documents it as unsupported in Firefox, and 1.65.1 accepts it there but turns on
 * meta-viewport emulation (this page has no viewport meta, so it lays out 980 px wide). Without it every browser
 * lays out at 390 px.
 */
export const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true };
/** A slow mobile link: 100 ms before the first byte of every response, then one shared 5 Mbps link. */
export const SLOW_LINK = { latencyMs: 100, mbps: 5 };

const [SECONDS, FPS, WIDTH, HEIGHT] = [120, 10, 640, 360];
const FRAMES = SECONDS * FPS;
const FRAME_BYTES = WIDTH * HEIGHT * 4;
/** Scroll distance is (FRAMES - 1) * PX_PER_FRAME, so scrolling to PX_PER_FRAME * i stands exactly on frame i. */
const PX_PER_FRAME = 3;
const [SWEEP_MS, SLOW_MS] = [2_000, 50];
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
const CORE_FILE = process.env.SCROLLFRAME_CORE_FILE
  ? resolve(process.env.SCROLLFRAME_CORE_FILE)
  : fileURLToPath(import.meta.resolve("@scrollframe/core"));
const CORE = readFileSync(CORE_FILE, "utf8");
const CORE_INFO = {
  source: process.env.SCROLLFRAME_CORE_FILE ? "SCROLLFRAME_CORE_FILE" : "@scrollframe/core",
  file: CORE_FILE,
  sha1: createHash("sha1").update(CORE).digest("hex"),
};
/** Bytes per paced write: a 640x360 frame (~8 KB) takes two or more, so concurrent responses interleave. */
const CHUNK = 4 * 1024;
/** Token bucket capacity in milliseconds of link time: absorbs timer lateness, too small to burst a frame. */
const BUCKET_MS = 1;
const NO_BITMAPS = "the engine decoded no ImageBitmap in this browser (it draws <img> frames outside Chromium), so decoded memory is not observable from the page";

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
// The frame the scroll position implies, as the engine computes it (the section starts at the top of the page).
const scrolled = () => Math.round(Math.min(Math.max(scrollY / ${(FRAMES - 1) * PX_PER_FRAME}, 0), 1) * ${FRAMES - 1});
let sequence;
const bench = (window.__long = {
  // target: the engine's frame at its last render; seen: the scroll frame it rendered against.
  target: null, seen: null, readback: true, rafs: [], samples: [], changes: [], invalid: 0, lastSweep: null,
  start() {
    const t0 = performance.now();
    sequence = new ScrollSequence({ container, canvas, manifest, onProgress: (_, frame) => {
      bench.target = frame;
      bench.seen = scrolled();
    } }).start();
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
  // Registered before the engine starts, so it runs first in every animation frame and reads the canvas and the
  // engine frame as the previous frame left them (what the compositor received). Without readback it only
  // records the rAF timestamp.
  sample() {
    let last = null;
    const tick = () => {
      const now = performance.now();
      bench.rafs.push(now);
      if (bench.readback) {
        const frame = bench.shown();
        bench.samples.push({ t: now, shown: frame, engine: bench.target, scroll: scrolled(), seen: bench.seen });
        if (frame === -1) bench.invalid++;
        else if (frame !== null && frame !== last) bench.changes.push({ t: now, frame: (last = frame) });
      }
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
        else {
          bench.lastSweep = { t0, end: performance.now() };
          resolve(t0);
        }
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
const share = (part, whole) => (whole ? +(part / whole).toFixed(3) : null);

/**
 * One shared link: every response waits `latencyMs` before its headers, then its body goes out in CHUNK writes
 * paced by a single token bucket of `mbps`, so concurrent responses split the bandwidth. `busyMs` counts the time
 * at least one body is being sent; `bytes / busyMs` is the effective throughput the link held.
 */
function createLink({ latencyMs, mbps }) {
  const bytesPerMs = (mbps * 1e6) / 8 / 1000;
  let [nextFree, active, busySince, busyMs, bytes] = [0, 0, 0, 0, 0];
  const begin = () => {
    if (active++ === 0) busySince = performance.now();
  };
  const end = () => {
    if (--active === 0) busyMs += performance.now() - busySince;
  };
  return {
    send(response, headers, body) {
      setTimeout(() => {
        if (response.destroyed) return;
        response.writeHead(200, headers);
        begin();
        let [offset, done] = [0, false];
        const finish = () => {
          if (done) return;
          done = true;
          end();
        };
        response.once("close", finish);
        const next = () => {
          if (response.destroyed) return finish();
          if (offset >= body.length) {
            finish();
            return response.end();
          }
          const chunk = body.subarray(offset, offset + CHUNK);
          const now = performance.now();
          // Token bucket of BUCKET_MS: the chunk is written once the link has carried every byte reserved before it
          // and the chunk itself.
          nextFree = Math.max(nextFree, now - BUCKET_MS) + chunk.length / bytesPerMs;
          setTimeout(() => {
            if (response.destroyed) return finish();
            response.write(chunk);
            [bytes, offset] = [bytes + chunk.length, offset + chunk.length];
            next();
          }, Math.max(0, nextFree - now));
        };
        next();
      }, latencyMs);
    },
    stats: () => {
      const at = performance.now();
      return { at, bytes, busyMs: busyMs + (active ? at - busySince : 0) };
    },
  };
}

const mbps = (bytesSent, ms) => (ms > 0 ? +((bytesSent * 8) / 1000 / ms).toFixed(2) : null);
const throughput = (from, to) => {
  const [bytesSent, busyMs, wallMs] = [to.bytes - from.bytes, to.busyMs - from.busyMs, to.at - from.at];
  return { bytesSent, busyMs: round(busyMs), wallMs: round(wallMs), effectiveMbps: mbps(bytesSent, busyMs), averageMbps: mbps(bytesSent, wallMs) };
};

/**
 * Reads one step's samples (rAF-ordered, from its input to the endpoint change) against what the engine and the
 * scroll asked for. `from` is the frame on screen before the input, `endpoint` the frame it must end on.
 */
function analyseStep(samples, { t0, from, endpoint }) {
  const direction = from === null ? 0 : Math.sign(endpoint - from);
  const drawn = samples.filter((s) => s.shown !== null && s.shown !== -1);
  const onTarget = drawn.filter((s) => s.shown === s.engine).length;
  const off = drawn.filter((s) => s.engine !== null && s.shown !== s.engine);
  // Longest stretch the canvas shows another frame than the engine asks for, until a sample shows it again.
  let [runStart, longestOffMs] = [null, 0];
  for (const s of samples) {
    const isOff = s.shown !== null && s.shown !== -1 && s.engine !== null && s.shown !== s.engine;
    if (isOff && runStart === null) runStart = s.t;
    if (!isOff && runStart !== null) [longestOffMs, runStart] = [Math.max(longestOffMs, s.t - runStart), null];
  }
  if (runStart !== null) longestOffMs = Math.max(longestOffMs, samples.at(-1).t - runStart);
  // Frames the engine never asked for in this step: outside [from, furthest engine frame so far] in its direction.
  let [low, high, unasked] = [from ?? Infinity, from ?? -Infinity, 0];
  for (const s of samples) {
    if (s.engine !== null) [low, high] = [Math.min(low, s.engine), Math.max(high, s.engine)];
    if (s.shown !== null && s.shown !== -1 && (s.shown < low || s.shown > high)) unasked++;
  }
  // Visible changes, and changes that move back against the step's direction (flicker).
  const changes = [];
  let [previous, against] = [from, 0];
  for (const s of drawn) {
    if (s.shown === previous) continue;
    if (previous !== null && direction !== 0 && Math.sign(s.shown - previous) === -direction) against++;
    changes.push(s);
    previous = s.shown;
  }
  // Gaps from the input to the first change, then between changes. A gap is a stall when at some sample inside it
  // the engine asked for a frame the canvas did not show; otherwise the engine was easing and asked for no other.
  const easing = [];
  const stall = [];
  const marks = [t0, ...changes.map((c) => c.t)];
  for (let i = 1; i < marks.length; i++) {
    const inside = samples.filter((s) => s.t >= marks[i - 1] && s.t < marks[i]);
    const stalled = inside.some((s) => s.engine !== null && s.shown !== null && s.shown !== -1 && s.shown !== s.engine);
    (stalled ? stall : easing).push(marks[i] - marks[i - 1]);
  }
  // Easing lag: how far the engine trails the scroll, in frames, and how long ago the scroll first passed the
  // frame the engine asks for now (0 while it has not; the scroll moves in the step's direction only).
  const lagFrames = [];
  const lagFramesAtRender = [];
  const lagMs = [];
  for (const [i, s] of samples.entries()) {
    if (s.engine === null) continue;
    lagFrames.push(Math.abs(s.scroll - s.engine));
    if (s.seen !== null) lagFramesAtRender.push(Math.abs(s.seen - s.engine));
    if (direction === 0) continue;
    const passed = samples.slice(0, i + 1).find((r) => direction * (r.scroll - s.engine) > 0);
    lagMs.push(passed ? s.t - passed.t : 0);
  }
  return { samples: samples.length, blank: samples.length - drawn.length, onTarget, off, longestOffMs, unasked, changes, against, easing, stall, lagFrames, lagFramesAtRender, lagMs };
}

/**
 * Runs the benchmark in `page` and attaches its report as `attachment`. `link` (latencyMs, mbps) throttles every
 * response of the server; null serves at loopback speed. `profile` only labels the report.
 */
export async function runLongSequence({ page, browserName, testInfo, attachment, profile, link: linkOptions = null }) {
  test.setTimeout(linkOptions ? 600_000 : 300_000);
  const link = linkOptions && createLink(linkOptions);
  const linkStats = () => (link ? link.stats() : null);
  const linkStart = linkStats();
  const settleTimeout = linkOptions ? 120_000 : 30_000;
  const t = Date.now();
  const frames = generateFrames();
  const generateMs = Date.now() - t;
  expect(new Set(frames.map((frame) => createHash("sha1").update(frame).digest("hex"))).size).toBe(FRAMES);
  const totalBytes = bytes(frames.map((frame) => ({ bytes: frame.length })));

  // Frame requests as the engine makes them (route) and as the browser completes them.
  const [requests, delivered, inFlight] = [[], [], new Set()];
  let [overlaps, failed] = [0, 0];
  // WebKit reports zero encodedBodySize for intercepted responses, which
  // changes the engine's retention policy. Use real same-origin HTTP instead.
  const server = createServer((request, response) => {
    const send = (type, body) => {
      const headers = { "Content-Type": type, "Content-Length": Buffer.byteLength(body), "Cache-Control": "no-store" };
      if (link) return link.send(response, headers, Buffer.from(body));
      response.writeHead(200, headers);
      response.end(body);
    };
    const path = request.url;
    if (path === "/__long/") return send("text/html", PAGE);
    if (path === "/__long/core.js") return send("text/javascript", CORE);
    const match = path.match(FRAME_RE);
    if (!match) return response.writeHead(404).end();
    const index = Number(match[1]);
    if (inFlight.has(index)) overlaps++;
    inFlight.add(index);
    requests.push({ index, bytes: frames[index].length });
    send("image/webp", frames[index]);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  page.once("close", () => server.close());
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
  // Counts only what goes through createImageBitmap: zero where the engine draws <img> frames.
  await page.addInitScript(() => {
    const stats = (window.__bitmaps = { live: 0, peak: 0, created: 0, closed: 0 });
    if (typeof window.createImageBitmap !== "function" || typeof ImageBitmap === "undefined") return;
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
    }, { intervals: [300], timeout: settleTimeout }).toBe(true);
  };
  const shown = () => page.evaluate(() => window.__long.shown());
  const target = () => page.evaluate(() => window.__long.target);
  const rafsBetween = (span) => page.evaluate(({ t0, end }) => window.__long.rafs.filter((r) => r >= t0 && r <= end), span);
  const phases = {};
  const shownFrames = new Set();

  /** Runs steps of [action returning its page time, frame it must end on]; then the downloads it caused settle. */
  async function measure(name, steps) {
    const firstRequest = requests.length;
    const firstDelivery = delivered.length;
    const linkBefore = linkStats();
    const before = await page.evaluate(() => {
      const stats = window.__bitmaps;
      stats.peak = stats.live;
      return { ...stats };
    });
    const results = [];
    for (const [run, endpoint] of steps) {
      const from = await shown();
      const t0 = await run();
      // A fallback can show the final frame before easing reaches it. Require
      // the canvas and engine to agree in the same recorded animation frame.
      await page.waitForFunction(([start, end]) => {
        const last = window.__long.samples.at(-1);
        return last?.shown === end && last.engine === end && last.t >= start;
      }, [t0, endpoint]);
      expect(await shown(), `${name}: frame on screen`).toBe(endpoint);
      expect(await target(), `${name}: engine target`).toBe(endpoint);
      const recorded = await page.evaluate((start) => ({
        rafs: window.__long.rafs.filter((r) => r >= start),
        samples: window.__long.samples.filter((s) => s.t >= start),
        settledAt: window.__long.samples.find((s) => s.t >= window.__long.changes.at(-1).t && s.shown === s.engine).t,
      }), t0);
      const { settledAt } = recorded;
      const step = analyseStep(recorded.samples.filter((s) => s.t <= settledAt), { t0, from, endpoint });
      expect(step.changes.at(-1)?.shown, `${name}: last recorded change is the endpoint`).toBe(endpoint);
      results.push({ t0, settledAt, rafs: recorded.rafs.filter((r) => r <= settledAt), ...step });
    }
    await settle();
    const linkAfter = linkStats();
    const after = await page.evaluate(() => ({ ...window.__bitmaps }));
    const asked = requests.slice(firstRequest);
    const earlier = new Set(requests.slice(0, firstRequest).map((r) => r.index));
    const visible = results.flatMap((r) => r.changes.map((c) => c.shown));
    visible.forEach((frame) => shownFrames.add(frame));
    const all = (key) => results.flatMap((r) => r[key]);
    const easing = all("easing");
    const stall = all("stall");
    const rafs = results.flatMap((r) => gaps(r.rafs));
    const samples = results.reduce((sum, r) => sum + r.samples, 0);
    const blank = results.reduce((sum, r) => sum + r.blank, 0);
    const off = all("off");
    return (phases[name] = {
      steps: results.length,
      settleMs: results.map((r) => round(r.settledAt - r.t0)),
      visibleChanges: visible.length,
      distinctFrames: new Set(visible).size,
      changesAgainstDirection: results.reduce((sum, r) => sum + r.against, 0),
      shownNotAskedSamples: results.reduce((sum, r) => sum + r.unasked, 0),
      samples: { total: samples, blank, onTarget: results.reduce((sum, r) => sum + r.onTarget, 0) },
      framesOnTarget: share(results.reduce((sum, r) => sum + r.onTarget, 0), samples - blank),
      offTarget: {
        samples: off.length,
        framesAway: dist(off.map((s) => Math.abs(s.engine - s.shown))),
        longestMs: round(Math.max(0, ...results.map((r) => r.longestOffMs))),
      },
      easingLag: { frames: dist(all("lagFrames")), framesAtRender: dist(all("lagFramesAtRender")), ms: dist(all("lagMs")) },
      frameChangeMs: dist([...easing, ...stall]),
      frameChangeEasingMs: dist(easing),
      frameChangeStallMs: dist(stall),
      easingOver50Ms: easing.filter((v) => v > SLOW_MS).length,
      stallOver50Ms: stall.filter((v) => v > SLOW_MS).length,
      rafMs: dist(rafs),
      rafOver50Ms: rafs.filter((v) => v > SLOW_MS).length,
      network: {
        requests: asked.length, uniqueFrames: new Set(asked.map((r) => r.index)).size,
        refetchedFromEarlierPhases: new Set(asked.filter((r) => earlier.has(r.index)).map((r) => r.index)).size,
        requestedBytes: bytes(asked), deliveredBytes: bytes(delivered.slice(firstDelivery)),
        ...(link && { link: throughput(linkBefore, linkAfter) }),
      },
      bitmaps: {
        peakLiveBytes: after.peak, peakFrames: round(after.peak / FRAME_BYTES), liveAtEndFrames: round(after.live / FRAME_BYTES),
        decoded: after.created - before.created, closed: after.closed - before.closed,
      },
    });
  }

  await page.goto(`http://127.0.0.1:${server.address().port}/__long/`);
  await page.waitForFunction(() => window.__long);
  await page.evaluate(() => window.__long.sample());
  const startup = await measure("startup", [[() => page.evaluate(() => window.__long.start()), 0]]);
  const sweep = (from, to) => () => page.evaluate(([a, b, ms]) => window.__long.sweep(a, b, ms), [from, to, SWEEP_MS]);
  const forward = await measure("forward", [[sweep(0, FRAMES - 1), FRAMES - 1]]);
  const forwardRafs = gaps(await rafsBetween(await page.evaluate(() => window.__long.lastSweep)));
  const reverse = await measure("reverse", [[sweep(FRAMES - 1, 0), 0]]);
  const jumps = await measure("jumps", JUMPS.map((frame) => [() => page.evaluate((f) => window.__long.jump(f), frame), frame]));

  // Instrumentation overhead: the forward sweep again with no canvas readback, checking only its endpoints.
  // It runs after the other phases, so downloads the engine kept make it network-warm.
  await page.evaluate(() => window.__long.jump(0));
  await expect.poll(shown, { message: "overhead pass: frame 0 on screen" }).toBe(0);
  await settle();
  await page.evaluate(() => (window.__long.readback = false));
  await sweep(0, FRAMES - 1)();
  await expect.poll(target, { message: "overhead pass: engine target" }).toBe(FRAMES - 1);
  await page.evaluate(() => (window.__long.readback = true));
  await expect.poll(shown, { message: "overhead pass: last frame on screen" }).toBe(FRAMES - 1);
  const bareRafs = gaps(await rafsBetween(await page.evaluate(() => window.__long.lastSweep)));
  await settle();

  const requestsBeforeDestroy = requests.length;
  await page.evaluate(() => window.__long.destroy());
  await expect.poll(() => page.evaluate(() => window.__bitmaps.live)).toBe(0);
  await page.waitForTimeout(500);
  const bitmaps = await page.evaluate(() => ({ ...window.__bitmaps }));
  const invalidMarkers = await page.evaluate(() => window.__long.invalid);
  const timesRequested = (index) => requests.filter((r) => r.index === index).length;
  const bitmapPath = bitmaps.created > 0;
  if (!bitmapPath) for (const phase of Object.values(phases)) phase.bitmaps = null;

  const report = {
    browser: browserName,
    profile: { ...profile, link: linkOptions },
    core: CORE_INFO,
    video: { seconds: SECONDS, fps: FPS, frames: FRAMES, size: `${WIDTH}x${HEIGHT}`, totalBytes, generateMs },
    scroll: { pxPerFrame: PX_PER_FRAME, sweepMs: SWEEP_MS, jumps: JUMPS },
    units: {
      sample: "one per animation frame, read first in the frame: the canvas marker (shown), the engine's frame at its last render (engine, onProgress), the frame the scroll position implies now (scroll, from scrollY) and performance.now(). It is what the compositor received, not a physical display timestamp",
      framesOnTarget: "share of samples with a frame on the canvas where shown === engine",
      "offTarget.*": "samples where the canvas shows another frame than the engine asks for (a decode stall); framesAway = |engine - shown|; longestMs = longest consecutive stretch of such samples, in milliseconds",
      "easingLag.*": "frames = |scroll - engine| per sample; framesAtRender = |scroll the engine rendered against - engine| (pure easing, without the one-frame order of the scroll driver); ms = time since the scroll first passed the frame the engine asks for (0 while it has not)",
      "frameChangeMs / frameChangeEasingMs / frameChangeStallMs": "milliseconds from the input to the first visible change, then between visible changes, until the endpoint; a gap is a stall when at some sample inside it the engine asked for a frame the canvas did not show, otherwise easing (the engine asked for no other frame)",
      "easingOver50Ms / stallOver50Ms": "count of easing / stall gaps longer than 50 milliseconds",
      "rafMs / rafOver50Ms": "milliseconds between animation frames over the same span, and the count above 50 milliseconds",
      changesAgainstDirection: "visible changes that move back against the step's direction (flicker)",
      shownNotAskedSamples: "samples showing a frame outside [frame before the input, furthest frame the engine asked for so far]",
      overhead: "rafMs of the forward sweep span (input to the last scroll) with per-frame canvas readback (instrumented) and without it (bare, a later network-warm pass)",
      "network.*Bytes": "compressed WebP bodies of frame URLs requested (HTTP server) or completed (requestfinished) from the phase start until its downloads settle",
      ...(link && {
        "network.link / link": `server-side pacing (${linkOptions.latencyMs} ms before the first byte, one shared ${linkOptions.mbps} Mbps token bucket): bytesSent = every response body written (page, core and frames), busyMs = time at least one body was being sent, wallMs = phase (or whole run) duration, effectiveMbps = bytesSent x 8 / busyMs (the rate the link held while sending), averageMbps = bytesSent x 8 / wallMs (how much of it the engine used)`,
      }),
      "bitmaps.*": bitmapPath ? `decoded ImageBitmaps alive at once, bytes = width x height x 4; frames = bytes / ${FRAME_BYTES}; peak within the phase` : `null: ${NO_BITMAPS}`,
    },
    phases,
    overhead: {
      instrumented: { rafMs: dist(forwardRafs), rafOver50Ms: forwardRafs.filter((v) => v > SLOW_MS).length },
      bare: { rafMs: dist(bareRafs), rafOver50Ms: bareRafs.filter((v) => v > SLOW_MS).length },
    },
    ...(link && { link: throughput(linkStart, link.stats()) }),
    teardown: { bitmaps: bitmapPath ? bitmaps : null, requestsAfterDestroy: requests.length - requestsBeforeDestroy },
    invariants: { overlappingRequests: overlaps, failedRequests: failed, invalidMarkers, coarseRequestedOnce: COARSE.every((i) => timesRequested(i) === 1) },
  };
  await testInfo.attach(attachment, { body: JSON.stringify(report, null, 2), contentType: "application/json" });
  console.log(`long sequence benchmark ${attachment} (${browserName}): ${JSON.stringify(report)}`);
  // Regression gate against the committed baseline (baseline.mjs), asserted after the invariants below.
  const gate = recordBenchmark({ testInfo, attachment, browser: browserName, report });

  // Startup: the coarse pass and what is near, never the whole sequence.
  expect(COARSE.filter((i) => !requests.slice(0, startup.network.requests).some((r) => r.index === i))).toEqual([]);
  expect(startup.network.requests).toBeLessThanOrEqual(STARTUP_MAX_REQUESTS);
  // Sweeps animate (a smoke floor, not a fluency budget) and a monotonic sweep never asks for a frame twice.
  for (const phase of [forward, reverse]) {
    expect(phase.distinctFrames).toBeGreaterThanOrEqual(10);
    expect(phase.network.requests).toBe(phase.network.uniqueFrames);
  }
  expect(jumps.settleMs).toHaveLength(JUMPS.length);
  // The canvas never flickers back against the step's direction. shownNotAskedSamples stays report-only:
  // when the asked frame is not decoded yet, the engine draws the nearest decoded one, which can lie
  // just outside the asked range (WebKit showed 1 such sample on jumps).
  for (const [name, phase] of Object.entries(phases)) {
    expect({ phase: name, against: phase.changesAgainstDirection }).toEqual({ phase: name, against: 0 });
  }
  // Network: no frame is requested while its previous request is in flight; the coarse pass is kept.
  expect(report.invariants).toEqual({ overlappingRequests: 0, failedRequests: 0, invalidMarkers: 0, coarseRequestedOnce: true });
  expect([...shownFrames].filter((frame) => !requests.some((r) => r.index === frame))).toEqual([]);
  expect(report.teardown.requestsAfterDestroy).toBe(0);
  // Memory (Chromium's ImageBitmap path): decoded frames stay within the engine's window in every phase, and
  // teardown closes every bitmap.
  if (browserName === "chromium") {
    expect(bitmapPath, "Chromium decodes ImageBitmaps").toBe(true);
    for (const phase of Object.values(phases)) expect(phase.bitmaps.peakFrames).toBeLessThanOrEqual(DECODE_CEILING);
    expect(forward.bitmaps.decoded).toBeGreaterThan(0);
    expect(bitmaps.closed).toBe(bitmaps.created);
  }
  if (gate.enforced) expect(gate.failed, gate.message).toEqual([]);
}
