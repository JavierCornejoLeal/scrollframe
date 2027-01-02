// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { ScrollSequence, parseManifest, type ScrollSequenceOptions } from "../src/index.js";
import { PROGRESS_CSS_VAR } from "../src/internal.js";

// These tests simulate many seconds of scrolling: about a second at most here, 15 times more on a slow Windows runner.
vi.setConfig({ testTimeout: 30_000 });

const manifest = parseManifest({
  version: 1,
  frameCount: 40,
  baseUrl: "/seq",
  pattern: "f-{index}.webp",
  padding: 2,
  poster: "poster.webp",
  sets: [
    { name: "mobile", maxViewportWidth: 767, width: 720, height: 405, dir: "m" },
    { name: "desktop", maxViewportWidth: null, width: 1920, height: 1080, dir: "d" },
  ],
});

/**
 * Fake <img>: setting src downloads (recorded once per url, like the browser's cache), decode()
 * waits for the download, and each test decides when and whether it arrives.
 */
class FakeImage {
  static requests: string[] = [];
  static pending = new Map<string, { resolve: () => void; reject: (e: Error) => void }>();
  static arrived = new Set<string>();
  static waiting = new Map<string, FakeImage[]>();
  static decoded: string[] = [];
  /** Every download of a frame (onload set before src), also of one the browser has cached. */
  static downloads: string[] = [];
  /** Downloads dropped before they ended. */
  static cancelled: string[] = [];
  decoding = "";
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private url = "";
  private settle: ((ok: boolean) => void)[] = [];

  get src() {
    return this.url;
  }
  set src(url: string) {
    if (!url) {
      FakeImage.cancelled.push(this.url);
      return;
    }
    this.url = url;
    if (this.onload) FakeImage.downloads.push(url);
    if (FakeImage.arrived.has(url)) {
      queueMicrotask(() => this.finish(true));
      return;
    }
    const waiting = FakeImage.waiting.get(url);
    if (waiting) {
      waiting.push(this);
      return;
    }
    const images: FakeImage[] = [this];
    FakeImage.waiting.set(url, images);
    FakeImage.requests.push(url);
    const end = (ok: boolean) => {
      FakeImage.waiting.delete(url);
      FakeImage.pending.delete(url);
      if (ok) FakeImage.arrived.add(url);
      for (const image of images) image.finish(ok);
    };
    FakeImage.pending.set(url, { resolve: () => end(true), reject: () => end(false) });
  }
  private finish(ok: boolean) {
    (ok ? this.onload : this.onerror)?.();
    for (const settle of this.settle.splice(0)) settle(ok);
  }
  decode(): Promise<void> {
    FakeImage.decoded.push(this.url);
    if (FakeImage.arrived.has(this.url)) return Promise.resolve();
    return new Promise((resolve, reject) => this.settle.push((ok) => (ok ? resolve() : reject(new Error("failed")))));
  }
}

class FakeObserver {
  static instances: FakeObserver[] = [];
  observed: Element[] = [];
  disconnected = false;
  constructor(
    readonly callback: (entries: { isIntersecting: boolean }[]) => void,
    readonly options: IntersectionObserverInit,
  ) {
    FakeObserver.instances.push(this);
  }
  observe(el: Element) {
    this.observed.push(el);
  }
  disconnect() {
    this.disconnected = true;
  }
  intersect() {
    this.callback([{ isIntersecting: true }]);
  }
}

let rafQueue: FrameRequestCallback[] = [];
/** Engines listen on the shared jsdom window, so every test destroys the ones it created. */
const live: ScrollSequence[] = [];
let drawImage: ReturnType<typeof vi.fn>;
let rect = { top: 0, height: 3000 };
let reducedMotion = false;

function setViewport(width: number, height = 1000) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
}

function flushFrames() {
  const queue = rafQueue;
  rafQueue = [];
  for (const cb of queue) cb(0);
}

/** A macrotask, so promise chains settle; under fake timers, the same without moving the fake clock. */
const tick = () => (vi.isFakeTimers() ? vi.advanceTimersByTimeAsync(0) : new Promise((resolve) => setTimeout(resolve, 0)));

async function load(url: string) {
  const entry = FakeImage.pending.get(url);
  if (!entry) throw new Error(`not requested: ${url}`);
  entry.resolve();
  await tick();
}

function create(extra: Partial<ScrollSequenceOptions> = {}) {
  const container = document.createElement("section");
  container.getBoundingClientRect = () => ({ top: rect.top, height: rect.height }) as DOMRect;
  const canvas = document.createElement("canvas");
  const engine = new ScrollSequence({ container, canvas, manifest, smoothing: 0, ...extra });
  live.push(engine);
  return { engine, container, canvas };
}

beforeEach(() => {
  FakeImage.requests = [];
  FakeImage.cancelled = [];
  FakeImage.pending = new Map();
  FakeImage.arrived = new Set();
  FakeImage.waiting = new Map();
  FakeImage.decoded = [];
  FakeImage.downloads = [];
  FakeObserver.instances = [];
  rafQueue = [];
  rect = { top: 0, height: 3000 };
  reducedMotion = false;
  drawImage = vi.fn();
  setViewport(375);
  vi.stubGlobal("Image", FakeImage);
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => rafQueue.push(cb));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") && reducedMotion }));
  HTMLCanvasElement.prototype.getContext = (() => ({ drawImage })) as never;
});

afterEach(() => {
  for (const engine of live.splice(0)) engine.destroy();
  vi.unstubAllGlobals();
});

describe("ScrollSequence engine", () => {
  it("sizes the canvas to the frame set of the current viewport", () => {
    expect(create().canvas).toMatchObject({ width: 720, height: 405 });
    setViewport(1440);
    expect(create().canvas).toMatchObject({ width: 1920, height: 1080 });
  });

  it("downloads nothing until the section approaches the viewport", async () => {
    create().engine.start();
    await tick();
    expect(FakeImage.requests).toEqual([]);
    expect(FakeObserver.instances[0]!.options.rootMargin).toBe("100% 0px");
  });

  it("then fetches only the matching set, coarse-to-fine, within the concurrency limit", async () => {
    create({ concurrency: 3 }).engine.start();
    FakeObserver.instances[0]!.intersect();
    await tick();
    expect(FakeImage.requests).toEqual(["/seq/m/f-00.webp", "/seq/m/f-16.webp", "/seq/m/f-32.webp"]);
    await load("/seq/m/f-00.webp");
    expect(FakeImage.requests[3]).toBe("/seq/m/f-39.webp");
    expect(FakeImage.requests.every((url) => url.startsWith("/seq/m/"))).toBe(true);
  });

  it("paints the nearest loaded frame and exposes progress to CSS and callbacks", async () => {
    const onProgress = vi.fn();
    const onReady = vi.fn();
    const { engine, container } = create({ onProgress, onReady });
    engine.start();
    FakeObserver.instances[0]!.intersect();
    await tick();
    await load("/seq/m/f-16.webp");

    rect.top = -1000; // halfway: (3000 - 1000) / 2
    window.dispatchEvent(new Event("scroll"));
    flushFrames();

    expect(container.style.getPropertyValue(PROGRESS_CSS_VAR)).toBe("0.5000");
    expect(onProgress).toHaveBeenLastCalledWith(0.5, 20);
    expect(drawImage).toHaveBeenCalledTimes(1);
    const [image, x, y, w, h] = drawImage.mock.calls[0]!;
    expect((image as FakeImage).src).toBe("/seq/m/f-16.webp");
    expect([x, y, w, h]).toEqual([0, 0, 720, 405]);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("does not repaint the same frame twice", async () => {
    const { engine } = create();
    engine.start();
    FakeObserver.instances[0]!.intersect();
    await tick();
    await load("/seq/m/f-00.webp");
    flushFrames();
    window.dispatchEvent(new Event("scroll"));
    flushFrames();
    expect(drawImage).toHaveBeenCalledTimes(1);
  });

  it("skips frames that fail to load and paints a neighbour", async () => {
    const { engine } = create({ concurrency: 1 });
    engine.start();
    FakeObserver.instances[0]!.intersect();
    await tick();
    FakeImage.pending.get("/seq/m/f-00.webp")!.reject(new Error("404"));
    await tick();
    await load("/seq/m/f-16.webp");
    flushFrames();
    expect((drawImage.mock.calls.at(-1)![0] as FakeImage).src).toBe("/seq/m/f-16.webp");
  });

  it.each([
    ["prefers-reduced-motion", () => (reducedMotion = true)],
    ["Save-Data", () => vi.stubGlobal("navigator", { connection: { saveData: true } })],
  ])("shows only the poster under %s", async (_, setup) => {
    setup();
    create().engine.start();
    await tick();
    expect(FakeObserver.instances).toHaveLength(0);
    expect(FakeImage.requests).toEqual([]);
  });

  it("switches frame set on resize across a breakpoint and ignores late frames of the old set", async () => {
    const { engine, canvas } = create({ concurrency: 1 });
    engine.start();
    FakeObserver.instances[0]!.intersect();
    await tick();

    setViewport(1440);
    window.dispatchEvent(new Event("resize"));
    await tick();
    expect(canvas).toMatchObject({ width: 1920, height: 1080 });
    expect(FakeImage.requests).toContain("/seq/d/f-00.webp");

    await load("/seq/m/f-00.webp"); // stale mobile frame arrives late
    flushFrames();
    expect(drawImage).not.toHaveBeenCalled();
  });

  it("does not start downloading on resize before the section was ever near", async () => {
    create().engine.start();
    setViewport(1440);
    window.dispatchEvent(new Event("resize"));
    await tick();
    expect(FakeImage.requests).toEqual([]);
  });

  it("does not start downloading when the browser comes back online before the section was ever near", async () => {
    create().engine.start();
    window.dispatchEvent(new Event("online"));
    await tick();
    expect(FakeImage.requests).toEqual([]);
  });

  it("start() is idempotent", async () => {
    const { engine } = create();
    engine.start();
    engine.start();
    expect(FakeObserver.instances).toHaveLength(1);
  });

  it("destroy() stops observing, listening and painting", async () => {
    const { engine } = create();
    engine.start();
    FakeObserver.instances[0]!.intersect();
    await tick();
    engine.destroy();
    expect(FakeObserver.instances[0]!.disconnected).toBe(true);

    await load("/seq/m/f-00.webp");
    window.dispatchEvent(new Event("scroll"));
    flushFrames();
    expect(drawImage).not.toHaveBeenCalled();
    expect(engine.start()).toBe(engine);
    expect(FakeObserver.instances).toHaveLength(1);
  });
});

describe("light sets on a slow connection", () => {
  const light = parseManifest({
    ...manifest,
    lightSets: [
      { name: "mobile-light", dir: "ml", width: 432, height: 243, base: "mobile" },
      { name: "desktop-light", dir: "dl", width: 1152, height: 648, base: "desktop" },
    ],
  });
  const connect = (connection: object) => vi.stubGlobal("navigator", { connection });

  async function startNear(extra: Partial<ScrollSequenceOptions>) {
    const result = create({ manifest: light, ...extra });
    result.engine.start();
    FakeObserver.instances[0]!.intersect();
    await tick();
    return result;
  }

  it.each([
    ["always", {}],
    ["auto", { effectiveType: "3g" }],
    ["auto", { effectiveType: "4g", downlink: 1.5 }],
  ] as const)("uses the light set with %s on %j", async (lightSets, connection) => {
    connect(connection);
    const { canvas } = await startNear({ lightSets });
    expect(canvas).toMatchObject({ width: 432, height: 243 });
    expect(FakeImage.requests.length).toBeGreaterThan(0);
    expect(FakeImage.requests.every((url) => url.startsWith("/seq/ml/"))).toBe(true);
  });

  it("defaults to auto: the full set on a fast connection or without the Network Information API", async () => {
    connect({ effectiveType: "4g", downlink: 10 });
    expect(create({ manifest: light }).canvas).toMatchObject({ width: 720, height: 405 });
    vi.stubGlobal("navigator", {});
    const { canvas } = await startNear({});
    expect(canvas).toMatchObject({ width: 720, height: 405 });
    expect(FakeImage.requests.every((url) => url.startsWith("/seq/m/"))).toBe(true);
  });

  it("never ignores the light sets, even on a slow connection", async () => {
    connect({ effectiveType: "2g" });
    const { canvas } = await startNear({ lightSets: "never" });
    expect(canvas).toMatchObject({ width: 720, height: 405 });
    expect(FakeImage.requests.every((url) => url.startsWith("/seq/m/"))).toBe(true);
  });

  it("keeps the mode decided at start across a resize, with the light set of the new viewport", async () => {
    connect({ effectiveType: "3g" });
    const { canvas } = await startNear({});
    connect({ effectiveType: "4g", downlink: 50 });
    setViewport(1440);
    window.dispatchEvent(new Event("resize"));
    await tick();
    expect(canvas).toMatchObject({ width: 1152, height: 648 });
    expect(FakeImage.requests).toContain("/seq/dl/f-00.webp");
    expect(FakeImage.requests.some((url) => url.startsWith("/seq/d/"))).toBe(false);
  });

  it("still shows only the poster under Save-Data", async () => {
    connect({ saveData: true, effectiveType: "2g" });
    create({ manifest: light, lightSets: "always" }).engine.start();
    await tick();
    expect(FakeObserver.instances).toHaveLength(0);
    expect(FakeImage.requests).toEqual([]);
  });

  it("changes nothing for a manifest without lightSets", async () => {
    connect({ effectiveType: "slow-2g" });
    const { engine, canvas } = create({ lightSets: "always", concurrency: 3 });
    engine.start();
    FakeObserver.instances[0]!.intersect();
    await tick();
    expect(canvas).toMatchObject({ width: 720, height: 405 });
    expect(FakeImage.requests).toEqual(["/seq/m/f-00.webp", "/seq/m/f-16.webp", "/seq/m/f-32.webp"]);
    setViewport(1440);
    window.dispatchEvent(new Event("resize"));
    await tick();
    expect(canvas).toMatchObject({ width: 1920, height: 1080 });
    expect(FakeImage.requests).toContain("/seq/d/f-00.webp");
  });
});

describe("ScrollSequence recovery", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const flush = () => vi.advanceTimersByTimeAsync(0);

  async function failEverything() {
    for (let i = 0; i < 100 && FakeImage.pending.size > 0; i++) {
      const entries = [...FakeImage.pending.values()];
      FakeImage.pending.clear();
      for (const entry of entries) entry.reject(new Error("offline"));
      await flush();
    }
  }

  async function startOffline() {
    const engine = create().engine.start();
    FakeObserver.instances[0]!.intersect();
    await flush();
    await failEverything();
    FakeImage.requests = [];
    return engine;
  }

  it("retries failed frames with backoff and paints once they arrive", async () => {
    await startOffline();
    await vi.advanceTimersByTimeAsync(999);
    expect(FakeImage.requests).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeImage.requests[0]).toBe("/seq/m/f-00.webp");

    FakeImage.pending.get("/seq/m/f-00.webp")!.resolve();
    await flush();
    flushFrames();
    expect((drawImage.mock.calls.at(-1)![0] as FakeImage).src).toBe("/seq/m/f-00.webp");
  });

  it("retries immediately when the browser comes back online", async () => {
    await startOffline();
    window.dispatchEvent(new Event("online"));
    await flush();
    expect(FakeImage.requests).toHaveLength(6);
  });

  it("only re-requests frames that are still missing", async () => {
    create({ concurrency: 1 }).engine.start();
    FakeObserver.instances[0]!.intersect();
    await flush();
    FakeImage.pending.get("/seq/m/f-00.webp")!.resolve();
    await flush();
    await failEverything();
    FakeImage.requests = [];
    window.dispatchEvent(new Event("online"));
    await flush();
    expect(FakeImage.requests).toEqual(["/seq/m/f-16.webp"]);
  });

  it("gives up after a bounded number of automatic retries", async () => {
    await startOffline();
    for (let attempt = 0; attempt < 3; attempt++) {
      await vi.advanceTimersByTimeAsync(60_000);
      await failEverything();
    }
    FakeImage.requests = [];
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(FakeImage.requests).toEqual([]);
  });

  it("keeps the backoff while scrolling a long sequence that keeps failing", async () => {
    const timers = vi.spyOn(globalThis, "setTimeout");
    create({ manifest: parseManifest({ ...manifest, frameCount: 1800, padding: 4 }) }).engine.start();
    FakeObserver.instances[0]!.intersect();
    for (let step = 1; step <= 30; step++) {
      rect.top = -60 * step;
      window.dispatchEvent(new Event("scroll"));
      flushFrames();
      await failEverything();
      await vi.advanceTimersByTimeAsync(100);
    }
    const delays = timers.mock.calls.map(([, ms]) => ms ?? 0).filter((ms) => ms >= 1000);
    timers.mockRestore();
    // Three seconds of scrolling while offline: only the first retry has come due.
    expect(delays).toEqual([1000, 2000]);
  });

  it("a frame that failed to decode is tried again, not left as a hole", async () => {
    create({ concurrency: 1 }).engine.start();
    FakeObserver.instances[0]!.intersect();
    await flush();
    const decode = FakeImage.prototype.decode;
    let failures = 0;
    // Downloaded fine, but its first decode fails (memory pressure, an evicted cache entry).
    FakeImage.prototype.decode = function (this: FakeImage) {
      if (this.src.endsWith("f-00.webp") && failures++ === 0) return Promise.reject(new Error("decode"));
      return decode.call(this);
    };
    try {
      for (let i = 0; i < 400 && FakeImage.pending.size > 0; i++) {
        for (const entry of [...FakeImage.pending.values()]) entry.resolve();
        await flush();
      }
      flushFrames();
      await vi.advanceTimersByTimeAsync(1000);
      for (let i = 0; i < 20; i++) {
        for (const entry of [...FakeImage.pending.values()]) entry.resolve();
        await flush();
        flushFrames();
      }
      expect(failures).toBeGreaterThan(1);
      expect((drawImage.mock.calls.at(-1)![0] as FakeImage).src).toBe("/seq/m/f-00.webp");
    } finally {
      FakeImage.prototype.decode = decode;
    }
  });

  it("after an outage longer than the retries, what failed is asked again once downloads work", async () => {
    create({ manifest: parseManifest({ ...manifest, frameCount: 1800, padding: 4 }) }).engine.start();
    FakeObserver.instances[0]!.intersect();
    // A 10 s outage: every download fails and the three retries (1, 2 and 4 s) are spent.
    for (let i = 0; i < 12; i++) {
      await failEverything();
      await vi.advanceTimersByTimeAsync(1000);
    }
    await failEverything();
    FakeImage.requests = [];
    // The server is back: the reader scrolls on, and those new downloads work.
    rect.top = -400;
    window.dispatchEvent(new Event("scroll"));
    flushFrames();
    for (let i = 0; i < 40; i++) {
      for (const entry of [...FakeImage.pending.values()]) entry.resolve();
      await vi.advanceTimersByTimeAsync(200);
      flushFrames();
    }
    // 1799 belongs to the coarse pass and failed during the outage.
    expect(FakeImage.requests).toContain("/seq/m/f-1799.webp");
  });

  it("a frame that is never there is not asked for faster than the backoff while scrolling", async () => {
    create({ manifest: parseManifest({ ...manifest, frameCount: 1800, padding: 4 }) }).engine.start();
    FakeObserver.instances[0]!.intersect();
    const missing = "/seq/m/f-0000.webp";
    // A minute of reading: everything loads except one frame, which always answers 404.
    for (let second = 0; second < 60; second++) {
      rect.top = -30 * second;
      window.dispatchEvent(new Event("scroll"));
      for (let step = 0; step < 5; step++) {
        for (const [url, entry] of [...FakeImage.pending.entries()]) (url === missing ? entry.reject : entry.resolve)(new Error("404"));
        await vi.advanceTimersByTimeAsync(200);
        flushFrames();
      }
    }
    // The backoff (1, 2, 4 s, then again once downloads work) allows about 26 a minute; one a second would be 60.
    expect(FakeImage.requests.filter((url) => url === missing).length).toBeLessThan(35);
  });

  it("cancels pending retries on destroy", async () => {
    const engine = await startOffline();
    engine.destroy();
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeImage.requests).toEqual([]);
  });
});

describe("sticky blockers", () => {
  /** Puts a fresh section inside `wrapper` (in the document) and starts an engine on it. */
  function startInside(wrapper: HTMLElement) {
    const container = document.createElement("section");
    container.getBoundingClientRect = () => ({ top: 0, height: 3000 }) as DOMRect;
    wrapper.append(container);
    const engine = new ScrollSequence({ container, canvas: document.createElement("canvas"), manifest }).start();
    live.push(engine);
    return engine;
  }

  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
    document.documentElement.removeAttribute("style");
    document.body.removeAttribute("style");
    document.body.replaceChildren();
  });

  it("warns once when an ancestor's overflow stops the sequence from staying pinned", () => {
    const wrapper = document.createElement("div");
    wrapper.className = "page";
    wrapper.style.overflowX = "hidden";
    document.body.append(wrapper);
    startInside(wrapper);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toBe(
      'scrollframe: div.page has "overflow-x: hidden", so the sequence cannot stay pinned while scrolling. Use "overflow-x: clip" instead: it hides the overflow the same way without creating a scroll container.',
    );
  });

  it("warns for body when html also has overflow (the Next.js 16 default globals.css)", () => {
    document.documentElement.style.overflowX = "hidden";
    document.body.style.overflowX = "hidden";
    startInside(document.body);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toMatch(/^scrollframe: body has "overflow-x: hidden"/);
  });

  it("does not warn when only body has overflow (it applies to the viewport) or with overflow: clip", () => {
    document.body.style.overflowX = "hidden";
    startInside(document.body);
    const wrapper = document.createElement("div");
    wrapper.style.overflowX = "clip";
    document.body.append(wrapper);
    startInside(wrapper);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("sticky blockers: scrolling containers", () => {
  it("does not recommend clip for a container that is meant to scroll", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const shell = document.createElement("div");
    shell.className = "shell";
    shell.style.overflowY = "auto";
    document.body.append(shell);
    const container = document.createElement("section");
    container.getBoundingClientRect = () => ({ top: 0, height: 3000 }) as DOMRect;
    shell.append(container);
    live.push(new ScrollSequence({ container, canvas: document.createElement("canvas"), manifest }).start());
    expect(warn.mock.calls[0]![0]).toBe(
      'scrollframe: div.shell scrolls its own content ("overflow-y: auto"), but the sequence follows the page scroll. Place the sequence outside that scrolling container.',
    );
    warn.mockRestore();
    shell.remove();
  });
});

describe("sticky blockers: one hidden axis", () => {
  it("recommends clip for the hidden axis even when the other one computes to auto", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const wrapper = document.createElement("div");
    wrapper.className = "page";
    // Browsers compute overflow-x: auto when only overflow-y is hidden.
    wrapper.style.overflowX = "auto";
    wrapper.style.overflowY = "hidden";
    document.body.append(wrapper);
    const container = document.createElement("section");
    container.getBoundingClientRect = () => ({ top: 0, height: 3000 }) as DOMRect;
    wrapper.append(container);
    live.push(new ScrollSequence({ container, canvas: document.createElement("canvas"), manifest }).start());
    expect(warn.mock.calls[0]![0]).toMatch(/^scrollframe: div\.page has "overflow-y: hidden".*Use "overflow-y: clip" instead/);
    warn.mockRestore();
    wrapper.remove();
  });
});

describe("fluid scrolling", () => {
  const long = parseManifest({ ...manifest, frameCount: 1800, padding: 4 });
  const at = (url: string) => Number(/f-(\d+)/.exec(url)![1]);

  async function downloadAll(limit = 5000) {
    for (let i = 0; i < limit && FakeImage.pending.size > 0; i++) {
      for (const entry of [...FakeImage.pending.values()]) entry.resolve();
      await tick();
    }
  }
  function scrollTo(progress: number) {
    rect.top = -2000 * progress;
    window.dispatchEvent(new Event("scroll"));
  }
  async function settle(times = 30) {
    for (let i = 0; i < times; i++) {
      flushFrames();
      await tick();
    }
  }

  it("eases towards the scroll position instead of jumping to it", async () => {
    const onProgress = vi.fn();
    const { engine } = create({ smoothing: 80, onProgress });
    engine.start();
    flushFrames();
    scrollTo(1);
    flushFrames();
    const [first] = onProgress.mock.calls.at(-1)!;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.5);
    await settle(80);
    expect(onProgress).toHaveBeenLastCalledWith(1, 39);
  });

  it("starts at the scroll position of a restored page without easing to it", () => {
    const onProgress = vi.fn();
    rect.top = -1000;
    create({ smoothing: 80, onProgress }).engine.start();
    flushFrames();
    expect(onProgress).toHaveBeenLastCalledWith(0.5, 20);
  });

  describe("adaptive smoothing by default", () => {
    const long = () => parseManifest({ ...manifest, frameCount: 300, padding: 4 });
    /** One engine with the default smoothing and one with an explicit 80, both started at the top. */
    function pair() {
      const adaptive = vi.fn();
      const fixed = vi.fn();
      create({ manifest: long(), smoothing: undefined, onProgress: adaptive }).engine.start();
      create({ manifest: long(), smoothing: 80, onProgress: fixed }).engine.start();
      flushFrames();
      const last = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.at(-1)![0] as number;
      return { adaptive: () => last(adaptive), fixed: () => last(fixed) };
    }
    /** Frames each engine still needs to reach the end once the scroll is there; both run on every frame. */
    function framesToArrive(adaptive: () => number, fixed: () => number, trail: number[] = []) {
      let adaptiveFrames = 0;
      let fixedFrames = 0;
      while ((adaptive() !== 1 || fixed() !== 1) && fixedFrames < 500) {
        flushFrames();
        trail.push(adaptive());
        if (adaptive() !== 1) adaptiveFrames++;
        if (fixed() !== 1) fixedFrames++;
      }
      return { adaptiveFrames, fixedFrames };
    }

    it("lags a fast sweep by fewer frames than an explicit 80 ms, still easing", () => {
      const { adaptive, fixed } = pair();
      let adaptiveLag = 0;
      let fixedLag = 0;
      for (let i = 1; i <= 40; i++) {
        scrollTo(i / 40);
        flushFrames();
        adaptiveLag = (i / 40 - adaptive()) * 300;
        fixedLag = (i / 40 - fixed()) * 300;
      }
      expect(adaptiveLag).toBeGreaterThan(1);
      expect(adaptiveLag).toBeLessThan(fixedLag * 0.6);
      const { adaptiveFrames, fixedFrames } = framesToArrive(adaptive, fixed);
      expect(adaptiveFrames).toBeLessThan(fixedFrames);
    });

    it("reaches the end of a long jump sooner than an explicit 80 ms, without snapping", () => {
      const adaptiveTrail: number[] = [];
      const { adaptive, fixed } = pair();
      scrollTo(1);
      flushFrames();
      expect(adaptive()).toBeGreaterThan(fixed());
      expect(adaptive()).toBeLessThan(1);
      adaptiveTrail.push(adaptive());
      const { adaptiveFrames, fixedFrames } = framesToArrive(adaptive, fixed, adaptiveTrail);
      expect(adaptiveFrames).toBeLessThan(fixedFrames * 0.8);
      for (let i = 1; i < adaptiveTrail.length; i++) expect(adaptiveTrail[i]).toBeGreaterThanOrEqual(adaptiveTrail[i - 1]!);
    });

    it("eases a slow scroll like 80 ms", () => {
      const { adaptive, fixed } = pair();
      for (let i = 1; i <= 60; i++) {
        scrollTo((i * 0.4) / 300);
        flushFrames();
        expect(Math.abs(adaptive() - fixed()) * 300).toBeLessThan(0.1);
      }
      expect((0.08 - adaptive()) * 300).toBeGreaterThan(1.5);
    });

    it("keeps an explicit smoothing exactly exponential", () => {
      const step = (smoothing: number) => 1 - Math.exp(-1000 / 60 / smoothing);
      for (const smoothing of [0, 20, 80, 200]) {
        const onProgress = vi.fn();
        create({ manifest: long(), smoothing, onProgress }).engine.start();
        flushFrames();
        scrollTo(1);
        flushFrames();
        expect(onProgress.mock.calls.at(-1)![0]).toBeCloseTo(smoothing ? step(smoothing) : 1, 10);
        flushFrames();
        const expected = smoothing ? 1 - (1 - step(smoothing)) ** 2 : 1;
        expect(onProgress.mock.calls.at(-1)![0]).toBeCloseTo(expected, 10);
        scrollTo(0);
        for (let i = 0; i < 200; i++) flushFrames();
      }
    });
  });

  it("stops asking for animation frames once it has arrived", async () => {
    create({ smoothing: 80 }).engine.start();
    flushFrames();
    scrollTo(0.5);
    await settle(80);
    expect(rafQueue).toEqual([]);
  });

  it("decodes only a window of frames around the scroll position", async () => {
    create({ manifest: parseManifest({ ...manifest, frameCount: 240, padding: 4 }) }).engine.start();
    FakeObserver.instances[0]!.intersect();
    await downloadAll();
    await settle();
    expect(new Set(FakeImage.decoded).size).toBeLessThan(40);
    scrollTo(0.5);
    await settle();
    await downloadAll();
    await settle();
    expect(at((drawImage.mock.calls.at(-1)![0] as FakeImage).src)).toBe(120);
  });

  it("a long sequence downloads a coarse pass and what is near, not every frame", async () => {
    create({ manifest: long }).engine.start();
    FakeObserver.instances[0]!.intersect();
    await downloadAll();
    await settle();
    const wanted = FakeImage.requests.map(at);
    expect(wanted.length).toBeLessThan(400);
    expect(wanted).toContain(1799); // the end is never blank
    expect(wanted).toContain(100); // near the start
    expect(wanted).not.toContain(901); // far, and not in the coarse pass
  });

  it("a long sequence downloads what the scroll reaches and shows that exact frame", async () => {
    create({ manifest: long }).engine.start();
    FakeObserver.instances[0]!.intersect();
    await downloadAll();
    scrollTo(901 / 1799);
    for (let i = 0; i < 4; i++) {
      await settle();
      await downloadAll();
    }
    await settle();
    expect(FakeImage.requests.map(at)).toContain(901);
    expect(at((drawImage.mock.calls.at(-1)![0] as FakeImage).src)).toBe(901);
  });

  const short = (frameCount: number) => parseManifest({ ...manifest, frameCount, padding: 4 });
  /** Every `stride`-th frame, the last and the one at `from`. */
  const startup = (frameCount: number, from = 0, stride = 4) =>
    [...Array(frameCount).keys()].filter((i) => i % stride === 0 || i === frameCount - 1 || i === from);
  const sorted = (urls: string[]) => urls.map(at).sort((a, b) => a - b);
  const drawn = () => at((drawImage.mock.calls.at(-1)![0] as FakeImage).src);
  /**
   * For a test that expects only the startup downloads: the 2.5 s refinement and the retry backoff run
   * on a clock that does not move, so a slow runner cannot reach them, and real time between a request
   * and its answer measures no slow link.
   */
  const freezeClock = () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
  };

  it.each([61, 120, 240, 300])("a sequence of %i frames downloads every 4th frame, the last and the start until the scroll moves", async (frameCount) => {
    freezeClock();
    create({ manifest: short(frameCount) }).engine.start();
    FakeObserver.instances[0]!.intersect();
    await downloadAll();
    await settle();
    await downloadAll();
    expect({ frameCount, requests: FakeImage.requests.length }).toEqual({ frameCount, requests: startup(frameCount).length });
    expect(sorted(FakeImage.requests)).toEqual(startup(frameCount));
    expect(drawn()).toBe(0);
  });

  it("once the scroll moves, a short sequence downloads where it goes first, then every frame", async () => {
    freezeClock();
    create({ manifest: short(240) }).engine.start();
    FakeObserver.instances[0]!.intersect();
    await downloadAll();
    await settle();
    const before = FakeImage.requests;
    FakeImage.requests = [];
    scrollTo(0.5);
    flushFrames();
    // 120 came with the startup frames: the first missing ones around it come first.
    expect(FakeImage.requests.map(at)).toEqual([121, 119, 122, 118, 123, 117]);
    for (let i = 0; i < 4; i++) {
      await downloadAll();
      await settle();
    }
    expect(sorted([...before, ...FakeImage.requests])).toEqual([...Array(240).keys()]);
    expect(drawn()).toBe(120);
  });

  it("a short sequence restored halfway down downloads around where it stands and shows that exact frame", async () => {
    freezeClock();
    rect.top = -1010; // frame 121, between the startup frames
    create({ manifest: short(240) }).engine.start();
    FakeObserver.instances[0]!.intersect();
    await downloadAll();
    await settle();
    expect(sorted(FakeImage.requests)).toEqual(startup(240, 121));
    expect(drawn()).toBe(121);
  });

  it("a sequence of up to 60 frames still downloads every frame without waiting for the scroll", async () => {
    create({ manifest: short(60) }).engine.start();
    FakeObserver.instances[0]!.intersect();
    await downloadAll();
    expect(sorted(FakeImage.requests)).toEqual([...Array(60).keys()]);
  });

  it("a short sequence keeps the same startup frames across a resize and a retry", async () => {
    freezeClock();
    create({ manifest: short(240) }).engine.start();
    FakeObserver.instances[0]!.intersect();
    setViewport(1440);
    window.dispatchEvent(new Event("resize"));
    for (let i = 0; i < 100 && FakeImage.pending.size > 0; i++) {
      for (const entry of [...FakeImage.pending.values()]) entry.reject(new Error("offline"));
      await tick();
    }
    const desktop = FakeImage.requests.filter((url) => url.startsWith("/seq/d/"));
    expect(sorted(desktop)).toEqual(startup(240));
    FakeImage.requests = [];
    window.dispatchEvent(new Event("online"));
    await downloadAll();
    expect(sorted(FakeImage.requests)).toEqual(startup(240));
  });

  describe("progressive preload of 61–300 frames", () => {
    beforeEach(() => {
      // performance too: the engine times downloads with it, and real time between a request and its
      // answer (a slow runner) would measure a slow link and aim a fast scroll's downloads ahead.
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const flush = () => vi.advanceTimersByTimeAsync(0);
    async function settleAll(answer: "resolve" | "reject" = "resolve") {
      for (let i = 0; i < 5000 && FakeImage.pending.size > 0; i++) {
        for (const entry of [...FakeImage.pending.values()]) entry[answer](new Error("offline"));
        await flush();
        flushFrames();
      }
    }
    const observer = () => FakeObserver.instances[0]!;
    // The latest entry wins, also when the observer queued an older one.
    const leave = () => observer().callback([{ isIntersecting: true }, { isIntersecting: false }]);
    const count = (index: number) => FakeImage.requests.filter((url) => at(url) === index).length;

    it("refines to every 2nd frame after 2.5 s near, then downloads every frame once on scroll", async () => {
      create({ manifest: short(240) }).engine.start();
      observer().intersect();
      await settleAll();
      expect(sorted(FakeImage.requests)).toEqual(startup(240));
      await vi.advanceTimersByTimeAsync(2499);
      expect(FakeImage.requests).toHaveLength(startup(240).length);
      await vi.advanceTimersByTimeAsync(1);
      await settleAll();
      expect(sorted(FakeImage.requests)).toEqual(startup(240, 0, 2));
      scrollTo(0.5);
      flushFrames();
      await settleAll();
      expect(sorted(FakeImage.requests)).toEqual([...Array(240).keys()]);
      expect(drawn()).toBe(120);
    });

    it("keeps every 4th frame ahead of the frames around a slow scroll", async () => {
      create({ manifest: short(240) }).engine.start();
      observer().intersect();
      await flush();
      scrollTo(0.5);
      flushFrames();
      await settleAll();
      const first = startup(240).length;
      expect(sorted(FakeImage.requests.slice(0, first))).toEqual(startup(240));
      expect(FakeImage.requests.slice(first, first + 3).map(at)).toEqual([121, 119, 122]);
      expect(sorted(FakeImage.requests)).toEqual([...Array(240).keys()]);
    });

    it("keeps filling evenly, not around the position, while the scroll moves fast", async () => {
      create({ manifest: short(240), smoothing: 80 }).engine.start();
      observer().intersect();
      await settleAll();
      flushFrames();
      FakeImage.requests = [];
      scrollTo(1);
      flushFrames();
      expect(FakeImage.requests.map(at)).toEqual([2, 6, 10, 14, 18, 22]);
    });

    it("starts no download out of the preload margin, then resumes without asking twice", async () => {
      create({ manifest: short(240) }).engine.start();
      observer().intersect();
      await flush();
      expect(FakeImage.requests).toHaveLength(6);
      leave();
      await settleAll(); // in flight when it left: they still arrive
      await vi.advanceTimersByTimeAsync(10_000);
      expect(FakeImage.requests).toHaveLength(6);
      observer().intersect();
      await settleAll();
      expect(sorted(FakeImage.requests)).toEqual(startup(240));
      await vi.advanceTimersByTimeAsync(2500);
      await settleAll();
      expect(sorted(FakeImage.requests)).toEqual(startup(240, 0, 2));
    });

    it("neither online nor a resize starts downloads out of the preload margin", async () => {
      create({ manifest: short(240) }).engine.start();
      observer().intersect();
      await flush();
      await settleAll("reject");
      leave();
      FakeImage.requests = [];
      window.dispatchEvent(new Event("online"));
      setViewport(1440);
      window.dispatchEvent(new Event("resize"));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(FakeImage.requests).toEqual([]);
      observer().intersect();
      await settleAll();
      expect(FakeImage.requests.every((url) => url.startsWith("/seq/d/"))).toBe(true);
      expect(sorted(FakeImage.requests)).toEqual(startup(240));
    });

    it("does not spend the retry backoff out of the preload margin", async () => {
      create({ manifest: short(240) }).engine.start();
      observer().intersect();
      await flush();
      await settleAll("reject"); // a retry in 1 s is pending
      leave();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(count(0)).toBe(1);
      observer().intersect();
      for (let second = 0; second < 60; second++) {
        await settleAll("reject");
        await vi.advanceTimersByTimeAsync(1000);
      }
      // The three retries (1, 2 and 4 s) all ran after coming back.
      expect(count(0)).toBe(4);
    });

    it("leaves no timer behind on destroy", async () => {
      const { engine } = create({ manifest: short(240) });
      engine.start();
      observer().intersect();
      await settleAll();
      engine.destroy();
      expect(vi.getTimerCount()).toBe(0);
      FakeImage.requests = [];
      await vi.advanceTimersByTimeAsync(10_000);
      expect(FakeImage.requests).toEqual([]);
    });

    it.each([60, 301])("a sequence of %i frames keeps downloading out of the preload margin, with no refinement timer", async (frameCount) => {
      create({ manifest: short(frameCount) }).engine.start();
      observer().intersect();
      await flush();
      leave();
      await settleAll();
      expect(vi.getTimerCount()).toBe(0);
      expect(FakeImage.requests.length).toBe(frameCount === 60 ? 60 : new Set(FakeImage.requests).size);
      expect(FakeImage.requests.length).toBeGreaterThan(6);
    });
  });

  describe("without connection", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    });
    const flush = () => vi.advanceTimersByTimeAsync(0);
    async function settleAll() {
      for (let i = 0; i < 5000 && FakeImage.pending.size > 0; i++) {
        for (const entry of [...FakeImage.pending.values()]) entry.resolve();
        await flush();
        flushFrames();
      }
    }
    const count = (index: number) => FakeImage.requests.filter((url) => at(url) === index).length;
    const duplicates = () => FakeImage.requests.filter((url, i) => FakeImage.requests.indexOf(url) !== i);
    const connection = (online: boolean): void => {
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
      if (online) window.dispatchEvent(new Event("online"));
    };
    const failAll = async (): Promise<void> => {
      for (let i = 0; i < 400 && FakeImage.pending.size > 0; i++) {
        [...FakeImage.pending.values()][0]!.reject(new Error("offline"));
        await flush();
      }
    };
    const begin = async (): Promise<void> => {
      create({ manifest: short(235) }).engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      flushFrames();
      await settleAll();
      FakeImage.requests = [];
    };

    it("after a few failures in a row, stops asking for the rest, also at each of the three retries", async () => {
      await begin();
      connection(false);
      scrollTo(118 / 234);
      flushFrames();
      await failAll();
      const round = FakeImage.requests.length;
      expect(round).toBeLessThanOrEqual(12);
      for (const delay of [1000, 2000, 4000]) {
        const before = FakeImage.requests.length;
        await vi.advanceTimersByTimeAsync(delay - 1);
        flushFrames();
        expect(FakeImage.requests).toHaveLength(before);
        await vi.advanceTimersByTimeAsync(1);
        expect(FakeImage.requests.length).toBeGreaterThan(before);
        await failAll();
        expect(FakeImage.requests.length - before).toBeLessThanOrEqual(12);
      }
      const total = FakeImage.requests.length;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(FakeImage.requests).toHaveLength(total);
    });

    it("cut before the first pass ends: once back, downloads the frame where the scroll is first, once, and shows it", async () => {
      create({ manifest: short(235) }).engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      await load(FakeImage.requests[0]!);
      flushFrames();
      connection(false);
      scrollTo(118 / 234);
      flushFrames();
      await failAll();
      FakeImage.requests = [];
      connection(true);
      expect(at(FakeImage.requests[0]!)).toBe(118);
      for (let i = 0; i < 100 && FakeImage.pending.size > 0; i++) {
        await settleAll();
        flushFrames();
        await flush();
      }
      expect(drawn()).toBe(118);
      expect(count(118)).toBe(1);
      expect(duplicates()).toEqual([]);
    });

    it("with a resize to another set meanwhile, once back the frame where the scroll is goes first too", async () => {
      create({ manifest: short(235) }).engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      connection(false);
      await failAll();
      setViewport(1440);
      window.dispatchEvent(new Event("resize"));
      scrollTo(118 / 234);
      flushFrames();
      await failAll();
      expect(FakeImage.requests.length).toBeLessThanOrEqual(30);
      FakeImage.requests = [];
      connection(true);
      expect(FakeImage.requests[0]).toBe("/seq/d/f-0118.webp");
    });

    it("while it waits, shows the nearest frame there is, also past the scroll", async () => {
      create({ manifest: short(235), smoothing: 80 }).engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      for (const url of FakeImage.requests.slice(0, 6)) await load(url); // 0, 16 ... 80
      flushFrames();
      await flush();
      connection(false);
      await failAll();
      scrollTo(77 / 234);
      for (let i = 0; i < 200; i++) {
        flushFrames();
        await failAll();
        await flush();
      }
      expect(drawn()).toBe(80);
    });

    it("with one download at a time, one missing frame does not stop those a service worker has", async () => {
      connection(false);
      create({ manifest: short(235), concurrency: 1 }).engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      for (let i = 0; i < 300 && FakeImage.pending.size > 0; i++) {
        const [url, download] = [...FakeImage.pending][0]!;
        if (at(url) === 0) download.reject(new Error("not cached"));
        else download.resolve();
        await flush();
      }
      expect(FakeImage.arrived.size).toBeGreaterThan(50);
    });

    it("with half of the frames in a service worker, shows each of them the scroll reaches", async () => {
      connection(false);
      create({ manifest: short(235) }).engine.start();
      FakeObserver.instances[0]!.intersect();
      const answer = async (): Promise<void> => {
        for (let i = 0; i < 400 && FakeImage.pending.size > 0; i++) {
          const [url, download] = [...FakeImage.pending][0]!;
          if (at(url) > 116) download.reject(new Error("not cached"));
          else download.resolve();
          await flush();
        }
      };
      await flush();
      await answer();
      await vi.advanceTimersByTimeAsync(60_000); // the retries run out
      const shown: number[] = [];
      for (const index of [200, 77, 78, 91, 43]) {
        scrollTo(index / 234);
        for (let i = 0; i < 5; i++) {
          flushFrames();
          await answer();
        }
        shown.push(drawn());
      }
      expect(shown).toEqual([116, 77, 78, 91, 43]);
    });

    it("when the first downloads once back still fail, asks for the frame where the scroll is again after 1 s, with others in progress", async () => {
      await begin();
      connection(false);
      scrollTo(118 / 234);
      flushFrames();
      await failAll();
      FakeImage.requests = [];
      connection(true);
      const [first] = FakeImage.requests;
      expect(at(first!)).toBe(118);
      FakeImage.pending.get(first!)!.reject(new Error("no route yet"));
      await flush();
      expect(FakeImage.pending.size).toBe(6);
      await vi.advanceTimersByTimeAsync(1000);
      await load([...FakeImage.pending.keys()][0]!);
      expect(count(118)).toBe(2);
    });

    it("goes on while downloads work, as with a service worker", async () => {
      await begin();
      connection(false);
      scrollTo(118 / 234);
      flushFrames();
      for (let i = 0; i < 400 && FakeImage.pending.size > 0; i++) {
        const [, download] = [...FakeImage.pending][0]!;
        if (i % 3) download.reject(new Error("not cached"));
        else download.resolve();
        await flush();
      }
      expect(FakeImage.requests.length).toBeGreaterThan(150);
    });

    it("with connection, frames that are always missing are asked for four times at most while the others load", async () => {
      await begin();
      scrollTo(118 / 234);
      flushFrames();
      const missing = (index: number) => index >= 113 && index <= 123 && index % 4 !== 0;
      for (let i = 0; i < 400 && FakeImage.pending.size > 0; i++) {
        for (const [url, download] of [...FakeImage.pending]) if (missing(at(url))) download.reject(new Error("404"));
        await flush();
        const next = [...FakeImage.pending].find(([url]) => !missing(at(url)));
        next?.[1].resolve();
        await vi.advanceTimersByTimeAsync(250);
        flushFrames();
      }
      await vi.advanceTimersByTimeAsync(60_000);
      expect(Math.max(count(117), count(118), count(119))).toBeLessThanOrEqual(4);
    });

    it("with connection, failures do not stop the other frames, as before", async () => {
      await begin();
      scrollTo(118 / 234);
      flushFrames();
      await failAll();
      expect(FakeImage.requests.length).toBeGreaterThan(150);
    });
  });

  describe("downloads in progress", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const flush = () => vi.advanceTimersByTimeAsync(0);

    it("with fetch, a resize to another set and destroy cancel them", async () => {
      const signals: (AbortSignal | undefined)[] = [];
      vi.stubGlobal("navigator", { userAgentData: { brands: [{ brand: "Chromium", version: "142" }] } });
      vi.stubGlobal("createImageBitmap", async () => ({ close() {} }));
      vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => {
        signals.push(init?.signal ?? undefined);
        return new Promise(() => {});
      });
      const { engine } = create({ manifest: short(235) });
      engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      expect(signals).toHaveLength(6);
      setViewport(1440);
      window.dispatchEvent(new Event("resize"));
      expect(signals.map((signal) => signal?.aborted)).toEqual([...Array(6).fill(true), ...Array(6).fill(false)]);
      engine.destroy();
      expect(signals.map((signal) => signal?.aborted)).toEqual(Array(12).fill(true));
    });

    it("with <img>, destroy cancels them and leaves the downloaded ones alone", async () => {
      const { engine } = create({ manifest: short(235) });
      engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      await load(FakeImage.requests[0]!);
      const pending = [...FakeImage.pending.keys()];
      expect(pending).toHaveLength(6);
      expect(FakeImage.cancelled).toEqual([]);
      engine.destroy();
      expect(FakeImage.cancelled).toEqual(pending);
    });

    it("with <img>, the late error of a cancelled download is not a failure: nothing is asked for again", async () => {
      create({ manifest: short(235) }).engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      const old = [...FakeImage.pending.values()];
      expect(old).toHaveLength(6);
      setViewport(1440);
      window.dispatchEvent(new Event("resize"));
      const requests = FakeImage.requests.length;
      expect(requests).toBe(12);
      for (const download of old) download.reject(new Error("cancelled"));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(FakeImage.requests).toHaveLength(requests);
    });
  });

  describe("while the document is hidden", () => {
    let visibility: DocumentVisibilityState = "visible";
    beforeEach(() => {
      visibility = "visible";
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    });
    afterEach(() => {
      Reflect.deleteProperty(document, "visibilityState");
      vi.useRealTimers();
    });
    const setVisibility = (state: DocumentVisibilityState) => {
      visibility = state;
      document.dispatchEvent(new Event("visibilitychange"));
    };
    const flush = () => vi.advanceTimersByTimeAsync(0);
    async function settleAll(answer: "resolve" | "reject" = "resolve") {
      for (let i = 0; i < 5000 && FakeImage.pending.size > 0; i++) {
        for (const entry of [...FakeImage.pending.values()]) entry[answer](new Error("offline"));
        await flush();
        flushFrames();
      }
    }
    const count = (index: number) => FakeImage.requests.filter((url) => at(url) === index).length;
    const duplicates = () => FakeImage.requests.filter((url, i) => FakeImage.requests.indexOf(url) !== i);

    it("lets the downloads in flight finish, starts no new one, then resumes on return without asking twice", async () => {
      create({ manifest: short(240) }).engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      const inFlight = [...FakeImage.requests];
      expect(inFlight).toHaveLength(6);
      setVisibility("hidden");
      await settleAll(); // not aborted: they still arrive
      expect(inFlight.every((url) => FakeImage.arrived.has(url))).toBe(true);
      await vi.advanceTimersByTimeAsync(10_000); // the 2.5 s refinement runs meanwhile
      flushFrames();
      expect(FakeImage.requests).toEqual(inFlight);
      setVisibility("visible");
      flushFrames();
      await settleAll();
      expect(sorted(FakeImage.requests)).toEqual(startup(240, 0, 2));
      expect(duplicates()).toEqual([]);
      expect(drawn()).toBe(0);
    });

    it.each([40, 240, 1800])("a sequence of %i frames started in a hidden tab downloads nothing until it is shown", async (frameCount) => {
      visibility = "hidden";
      create({ manifest: short(frameCount) }).engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      flushFrames();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(FakeImage.requests).toEqual([]);
      setVisibility("visible");
      flushFrames();
      await flush();
      expect(FakeImage.requests).toHaveLength(6);
      expect(FakeImage.requests[0]).toBe("/seq/m/f-0000.webp");
    });

    it("with fetch, starts no download while hidden either", async () => {
      const fetched: string[] = [];
      const answers: (() => void)[] = [];
      const answerAll = async () => {
        for (const answer of answers.splice(0)) answer();
        for (let i = 0; i < 10; i++) await flush();
      };
      vi.stubGlobal("navigator", { userAgentData: { brands: [{ brand: "Chromium", version: "142" }] } });
      vi.stubGlobal("fetch", (url: string) => {
        fetched.push(url);
        return new Promise((resolve) => answers.push(() => resolve({ ok: true, blob: async () => ({ url, size: 1000 }) })));
      });
      vi.stubGlobal("createImageBitmap", async () => ({ close() {} }));
      visibility = "hidden";
      create({ manifest: short(240) }).engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      expect(fetched).toEqual([]);
      setVisibility("visible");
      flushFrames();
      await flush();
      expect(fetched).toHaveLength(6);
      setVisibility("hidden");
      await answerAll(); // in flight when hidden: they still arrive
      expect(fetched).toHaveLength(6);
      setVisibility("visible");
      flushFrames();
      await flush();
      expect(fetched).toHaveLength(12);
      expect(new Set(fetched).size).toBe(fetched.length);
    });

    it("on return, downloads around where the scroll went while hidden and shows that frame", async () => {
      create({ manifest: short(240) }).engine.start();
      FakeObserver.instances[0]!.intersect();
      await settleAll();
      flushFrames();
      setVisibility("hidden");
      FakeImage.requests = [];
      scrollTo(0.5);
      flushFrames();
      await flush();
      expect(FakeImage.requests).toEqual([]);
      setVisibility("visible");
      flushFrames();
      expect(FakeImage.requests.map(at)).toEqual([121, 119, 122, 118, 123, 117]);
      await settleAll();
      expect(drawn()).toBe(120);
    });

    it("on return before the first pass is complete, downloads the missing frame the scroll went to first, once, and shows it", async () => {
      create({ manifest: short(235), smoothing: undefined }).engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      flushFrames();
      expect(FakeImage.requests).toHaveLength(6);
      setVisibility("hidden");
      await settleAll(); // in flight when hidden; no animation frame runs in a hidden tab
      FakeImage.requests = [];
      scrollTo(118 / 234);
      await flush();
      expect(FakeImage.requests).toEqual([]);
      setVisibility("visible");
      flushFrames();
      expect(FakeImage.requests.map(at)[0]).toBe(118);
      expect(FakeImage.requests).toHaveLength(6); // within the concurrency
      for (let i = 0; i < 100 && drawn() !== 118; i++) {
        await settleAll();
        flushFrames();
        await flush();
      }
      expect(drawn()).toBe(118);
      expect(count(118)).toBe(1);
      expect(duplicates()).toEqual([]);
    });

    it.each(["before the next render", "after it", "after leaving the margin", "while it downloads"])(
      "on return with every slot busy, only the latest place of the scroll goes first: a slot frees %s",
      async (when) => {
        create({ manifest: short(235) }).engine.start();
        const observer = FakeObserver.instances[0]!;
        observer.intersect();
        await flush();
        flushFrames();
        const freeSlot = async (): Promise<void> => {
          [...FakeImage.pending.values()][0]!.resolve();
          await flush();
        };
        for (const index of [87, 118]) {
          setVisibility("hidden");
          scrollTo(index / 234);
          setVisibility("visible");
          if (when !== "before the next render") flushFrames();
        }
        expect(FakeImage.requests).toHaveLength(6);

        if (when === "after leaving the margin") {
          observer.callback([{ isIntersecting: false }]);
          await freeSlot();
          expect(FakeImage.requests).toHaveLength(6);
          scrollTo(0);
          flushFrames();
          observer.intersect();
          expect(FakeImage.requests).toHaveLength(7);
          expect(count(118)).toBe(0);
          return;
        }
        await freeSlot();
        flushFrames();
        expect(FakeImage.requests.map(at).slice(6)).toEqual([118]);
        if (when === "while it downloads") {
          setVisibility("hidden");
          await freeSlot();
          setVisibility("visible");
          flushFrames();
          expect(count(118)).toBe(1);
          expect(duplicates()).toEqual([]);
        }
      },
    );

    it("hidden again before the render, then shown: downloads resume at the scroll", async () => {
      create({ manifest: short(235) }).engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      flushFrames();
      setVisibility("hidden");
      await settleAll();
      setVisibility("visible");
      window.dispatchEvent(new Event("online"));
      setVisibility("hidden");
      flushFrames();
      expect(FakeImage.requests).toHaveLength(6);
      scrollTo(118 / 234);
      setVisibility("visible");
      flushFrames();
      expect(FakeImage.requests).toHaveLength(12);
      expect(at(FakeImage.requests[6]!)).toBe(118);
    });

    it("neither online nor a resize starts downloads while hidden", async () => {
      create({ manifest: short(240) }).engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      await settleAll("reject");
      setVisibility("hidden");
      FakeImage.requests = [];
      window.dispatchEvent(new Event("online"));
      setViewport(1440);
      window.dispatchEvent(new Event("resize"));
      flushFrames();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(FakeImage.requests).toEqual([]);
      setVisibility("visible");
      flushFrames();
      await settleAll();
      expect(FakeImage.requests.every((url) => url.startsWith("/seq/d/"))).toBe(true);
      expect(sorted(FakeImage.requests)).toEqual(startup(240, 0, 2));
    });

    it("a retry due while hidden waits for the return and keeps its attempts", async () => {
      create({ manifest: short(240) }).engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      await settleAll("reject"); // a retry in 1 s is pending
      setVisibility("hidden");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(count(0)).toBe(1);
      setVisibility("visible");
      flushFrames();
      for (let second = 0; second < 60; second++) {
        await settleAll("reject");
        await vi.advanceTimersByTimeAsync(1000);
      }
      // The three retries (1, 2 and 4 s): the one due while hidden ran on return.
      expect(count(0)).toBe(4);
    });

    it("destroyed while hidden, it starts nothing on return and leaves no timer", async () => {
      const { engine } = create({ manifest: short(240) });
      engine.start();
      FakeObserver.instances[0]!.intersect();
      await flush();
      setVisibility("hidden");
      engine.destroy();
      await settleAll(); // completions after destroy are ignored
      FakeImage.requests = [];
      setVisibility("visible");
      flushFrames();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(FakeImage.requests).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});

describe("full width", () => {
  it.each([
    ["the parent", "block"],
    ["an inline host, as Angular writes", "inline"],
  ])("spans the page from %s without moving it out of the flow", (_name, display) => {
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1200 });
    const parent = document.createElement("div");
    parent.style.padding = "0 10px";
    Object.defineProperty(parent, "clientWidth", { value: 1000 });
    parent.getBoundingClientRect = () => ({ left: 40 }) as DOMRect;
    const host = document.createElement("app-hero");
    host.style.display = display;
    const container = document.createElement("section");
    // Content box of the parent: from 50 to 1030.
    container.getBoundingClientRect = () =>
      ({ top: 0, height: 3000, left: 50 + (parseFloat(container.style.marginLeft) || 0) }) as DOMRect;
    if (display === "inline") parent.append(host), host.append(container);
    else parent.append(container);
    document.body.append(parent);
    const engine = new ScrollSequence({ container, canvas: document.createElement("canvas"), manifest, fullWidth: true }).start();
    live.push(engine);

    const { width, left, marginLeft, marginRight } = container.style;
    // Width and margins add up to the parent's 980, so Firefox sees nothing sticking out.
    expect([width, left, marginLeft, marginRight]).toEqual(["1200px", "", "-50px", "-170px"]);
    engine.destroy();
    expect([container.style.width, container.style.marginLeft]).toEqual(["", ""]);
    parent.remove();
    delete (document.documentElement as { clientWidth?: number }).clientWidth;
  });

  it("follows the page when its width changes without a window resize (a scrollbar appears)", () => {
    const observers: { callback: () => void; targets: Element[] }[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        targets: Element[] = [];
        constructor(callback: () => void) {
          observers.push({ callback, targets: this.targets });
        }
        observe(target: Element) {
          this.targets.push(target);
        }
        disconnect() {
          this.targets.length = 0;
        }
      },
    );
    let pageWidth = 1280;
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, get: () => pageWidth });
    const container = document.createElement("section");
    container.getBoundingClientRect = () => ({ top: 0, height: 3000, left: parseFloat(container.style.marginLeft) || 0 }) as DOMRect;
    document.body.append(container);
    const engine = new ScrollSequence({ container, canvas: document.createElement("canvas"), manifest, fullWidth: true }).start();
    expect(container.style.width).toBe("1280px");
    expect(observers.flatMap((o) => o.targets)).toContain(document.documentElement);

    pageWidth = 1265; // the content grew and a 15 px scrollbar appeared
    for (const observer of observers) observer.callback();
    expect(container.style.width).toBe("1265px");

    engine.destroy();
    expect(observers.flatMap((o) => o.targets)).toEqual([]);
    container.remove();
    delete (document.documentElement as { clientWidth?: number }).clientWidth;
  });

  it.each([
    ["is on by default", {}, "1280px"],
    ["is on when a wrapper passes undefined", { fullWidth: undefined }, "1280px"],
    ["is off with false", { fullWidth: false }, ""],
  ])("%s", (_name, options, width) => {
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1280 });
    onTestFinished(() => void delete (document.documentElement as { clientWidth?: number }).clientWidth);
    const { engine, container } = create(options);
    engine.start();
    expect(container.style.width).toBe(width);
    engine.destroy();
    expect(container.getAttribute("style") ?? "").not.toContain("width");
  });
});

describe("blockOverscroll", () => {
  const blocking = parseManifest({ ...manifest, blockOverscroll: true });
  const root = document.documentElement;
  const inline = () => root.style.getPropertyValue("overscroll-behavior-y");
  afterEach(() => root.removeAttribute("style"));

  it("blocks the page's bounce only while a started sequence is alive", () => {
    const { engine } = create({ manifest: blocking });
    expect(root.hasAttribute("style")).toBe(false);
    engine.start();
    expect(inline()).toBe("none");
    engine.destroy();
    expect(inline()).toBe("");
  });

  it.each([
    ["prefers-reduced-motion", () => (reducedMotion = true)],
    ["Save-Data", () => vi.stubGlobal("navigator", { connection: { saveData: true } })],
  ])("also with only the poster under %s, however many times it is started", (_name, enable) => {
    enable();
    const { engine } = create({ manifest: blocking });
    engine.start().start();
    expect(FakeObserver.instances).toHaveLength(0);
    expect(inline()).toBe("none");
    engine.destroy();
    expect(inline()).toBe("");
  });

  it("gives back the inline value the page had, with its priority", () => {
    root.style.setProperty("overscroll-behavior-y", "contain", "important");
    const { engine } = create({ manifest: blocking });
    engine.start();
    expect(inline()).toBe("none");
    engine.destroy();
    expect(inline()).toBe("contain");
    expect(root.style.getPropertyPriority("overscroll-behavior-y")).toBe("important");
  });

  it("with several sequences the last one to stop restores it, and stopping one twice counts once", () => {
    root.style.setProperty("overscroll-behavior-y", "contain");
    const first = create({ manifest: blocking }).engine.start();
    const second = create({ manifest: blocking }).engine.start();
    first.destroy();
    first.destroy();
    expect(inline()).toBe("none");
    second.destroy();
    expect(inline()).toBe("contain");
  });

  it.each([
    ["without the field", manifest],
    ["with false", parseManifest({ ...manifest, blockOverscroll: false })],
  ])("never touches <html> %s", async (_name, given) => {
    const setProperty = vi.spyOn(root.style, "setProperty");
    onTestFinished(() => setProperty.mockRestore());
    const { engine } = create({ manifest: given });
    engine.start();
    FakeObserver.instances[0]!.intersect();
    await tick();
    expect(FakeImage.requests).toHaveLength(6); // it plays as before
    engine.destroy();
    expect(setProperty).not.toHaveBeenCalled();
    expect(root.hasAttribute("style")).toBe(false);
  });
});

describe("off-thread decoding in Chromium", () => {
  const fetched: string[] = [];
  const bitmaps: { url: string; closed: boolean }[] = [];
  beforeEach(() => {
    fetched.length = 0;
    bitmaps.length = 0;
    vi.stubGlobal("navigator", { userAgentData: { brands: [{ brand: "Chromium", version: "142" }] } });
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(url);
      return { ok: true, blob: async () => ({ url }) };
    });
    vi.stubGlobal("createImageBitmap", async (blob: { url: string }) => {
      const bitmap = { url: blob.url, closed: false, close() { this.closed = true; } };
      bitmaps.push(bitmap);
      return bitmap;
    });
  });

  it("fetches same-origin frames and paints ImageBitmaps, without <img>", async () => {
    create().engine.start();
    FakeObserver.instances[0]!.intersect();
    for (let i = 0; i < 20; i++) await tick();
    flushFrames();
    expect(FakeImage.requests).toEqual([]);
    expect(fetched[0]).toBe("/seq/m/f-00.webp");
    expect((drawImage.mock.calls.at(-1)![0] as { url: string }).url).toBe("/seq/m/f-00.webp");
  });

  it("frees the bitmaps it lets go of", async () => {
    const { engine } = create({ manifest: parseManifest({ ...manifest, frameCount: 240, padding: 4 }) });
    engine.start();
    FakeObserver.instances[0]!.intersect();
    for (let i = 0; i < 200; i++) await tick();
    for (let k = 1; k <= 10; k++) {
      rect.top = -200 * k;
      window.dispatchEvent(new Event("scroll"));
      for (let i = 0; i < 6; i++) {
        flushFrames();
        await tick();
      }
    }
    const open = bitmaps.filter((bitmap) => !bitmap.closed).length;
    expect(bitmaps.length).toBeGreaterThan(30);
    expect(open).toBeLessThanOrEqual(24);
    engine.destroy();
    expect(bitmaps.every((bitmap) => bitmap.closed)).toBe(true);
  });

  it("uses <img> for frames on another origin, which need no CORS that way", async () => {
    create({ baseUrl: "https://cdn.example.com/seq" }).engine.start();
    FakeObserver.instances[0]!.intersect();
    await tick();
    expect(fetched).toEqual([]);
    expect(FakeImage.requests[0]).toBe("https://cdn.example.com/seq/m/f-00.webp");
  });

  it("retries a frame whose download failed", async () => {
    let fail = true;
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(url);
      if (fail && url.endsWith("f-00.webp")) throw new TypeError("network");
      return { ok: true, blob: async () => ({ url }) };
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      create().engine.start();
      FakeObserver.instances[0]!.intersect();
      for (let i = 0; i < 100; i++) await vi.advanceTimersByTimeAsync(0);
      fail = false;
      await vi.advanceTimersByTimeAsync(1000);
      for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(0);
      expect(fetched.filter((url) => url.endsWith("f-00.webp"))).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});


describe("decoded memory", () => {
  /** 1296x2160 (11.2 MB decoded) below 768 px, 3840x2160 (33.2 MB) above. */
  const tall = (frameCount = 60) =>
    parseManifest({
      ...manifest,
      frameCount,
      padding: 4,
      sets: [
        { name: "mobile", maxViewportWidth: 767, width: 1296, height: 2160, dir: "m" },
        { name: "desktop", maxViewportWidth: null, width: 3840, height: 2160, dir: "d" },
      ],
    });
  const index = (url: string) => Number(/f-(\d+)/.exec(url)![1]);
  type Bitmap = { index: number; set: string; ahead: number; closed: boolean; close(): void };
  let bitmaps: Bitmap[];
  let peak: number;
  let target: number;
  let allow: (frame: number) => boolean;
  const open = () => bitmaps.filter((bitmap) => !bitmap.closed);
  const drawn = () => drawImage.mock.calls.at(-1)![0] as Bitmap;
  const device = (deviceMemory?: unknown) =>
    vi.stubGlobal("navigator", { userAgentData: { brands: [{ brand: "Chromium", version: "142" }] }, deviceMemory });

  beforeEach(() => {
    bitmaps = [];
    peak = 0;
    target = -1;
    allow = () => true;
    device(undefined);
    vi.stubGlobal("fetch", async (url: string) =>
      allow(index(url)) ? { ok: true, blob: async () => ({ url }) } : { ok: false, status: 404 },
    );
    vi.stubGlobal("createImageBitmap", async (blob: { url: string }) => {
      const frame = index(blob.url);
      const bitmap: Bitmap = { index: frame, set: blob.url.split("/")[2]!, ahead: frame - target, closed: false, close() { this.closed = true; } };
      bitmaps.push(bitmap);
      peak = Math.max(peak, open().length);
      return bitmap;
    });
  });

  function start(extra: Partial<ScrollSequenceOptions> = {}) {
    const { engine } = create({ manifest: tall(), onProgress: (_progress, frame) => (target = frame), ...extra });
    engine.start();
    FakeObserver.instances[0]!.intersect();
    return engine;
  }
  async function settle(times = 60) {
    for (let i = 0; i < times; i++) {
      flushFrames();
      await tick();
    }
  }
  function scrollTo(progress: number) {
    rect.top = -2000 * progress;
    window.dispatchEvent(new Event("scroll"));
  }

  it.each([
    [undefined, 14],
    [8, 14],
    [0, 14],
    ["unknown", 14],
    [2, 7],
    [0.5, 6],
  ])("with deviceMemory %s keeps %i decoded 1296x2160 frames and frees the rest", async (memory, limit) => {
    device(memory);
    const engine = start();
    await settle();
    for (let step = 1; step <= 10; step++) {
      scrollTo(step / 10);
      await settle(10);
      expect(open().length).toBeLessThanOrEqual(limit);
    }
    await settle();
    expect(open().length).toBe(limit);
    expect(peak).toBeLessThanOrEqual(limit + 4); // four decodes in flight at most
    expect(drawn().index).toBe(target); // the exact frame, not a neighbour
    expect(drawn().closed).toBe(false);
    engine.destroy();
    expect(open()).toEqual([]);
  });

  it("decodes a shorter lookahead at rest than while the scroll moves", async () => {
    start({ smoothing: 0 });
    await settle();
    const before = bitmaps.length;
    scrollTo(0.5); // jumps there: no speed
    await settle();
    const resting = bitmaps.slice(before);
    expect(resting.length).toBeGreaterThan(0);
    expect(resting.every(({ ahead }) => ahead >= -3 && ahead <= 5)).toBe(true);
    expect(drawn().index).toBe(target);
  });

  /** Milliseconds between animation frames in these tests, and the decode time every bitmap measures. */
  const FRAME_MS = 1000 / 60;
  const DECODE_MS = 20;
  /**
   * Bitmaps are held until `complete()`, which finishes all of them at once after exactly DECODE_MS,
   * so the engine's decode cost stays DECODE_MS. Records each decode with the frame on screen then.
   */
  function holdDecodes(cost = DECODE_MS) {
    let clock = 0;
    const held: (() => void)[] = [];
    const requests: { index: number; ahead: number }[] = [];
    const now = vi.spyOn(performance, "now").mockImplementation(() => clock);
    onTestFinished(() => now.mockRestore());
    const make = createImageBitmap as unknown as (blob: { url: string }) => Promise<Bitmap>;
    vi.stubGlobal("createImageBitmap", (blob: { url: string }) => {
      requests.push({ index: index(blob.url), ahead: index(blob.url) - target });
      return new Promise((resolve) => held.push(() => resolve(make(blob))));
    });
    const complete = async () => {
      clock += cost;
      for (const finish of held.splice(0)) finish();
      await tick();
    };
    return { requests, complete };
  }

  it("decodes past the six-frame resting window, measured from where the moving window starts", async () => {
    const { requests, complete } = holdDecodes();
    start({ smoothing: 80 });
    for (let i = 0; i < 20; i++) {
      await complete();
      flushFrames();
    }
    requests.length = 0;
    let previous = target;
    let step = 0; // the most frames the scroll moved in one animation frame
    for (let k = 1; k <= 120; k++) {
      scrollTo(Math.min(k / 118, 1)); // about half a frame per animation frame
      flushFrames();
      step = Math.max(step, Math.abs(target - previous));
      previous = target;
      await complete();
    }
    // The window starts where the scroll is predicted after one decode: at most `lead` frames ahead.
    const lead = Math.round((step / FRAME_MS) * DECODE_MS);
    expect(step).toBe(1);
    expect(Math.max(...requests.map(({ ahead }) => ahead))).toBeGreaterThanOrEqual(lead + 6);
    for (let i = 0; i < 40; i++) {
      await complete();
      flushFrames();
    }
    expect(open().length).toBeLessThanOrEqual(14);
    expect(drawn().index).toBe(59);
  });

  it("draws its way forward and back with delayed bitmaps, and settles on each end", async () => {
    const { complete } = holdDecodes();
    start({ smoothing: 80 });
    for (let i = 0; i < 20; i++) {
      await complete();
      flushFrames();
    }
    async function trace(from: number, to: number) {
      const first = drawImage.mock.calls.length;
      for (let k = 1; k <= 40; k++) {
        scrollTo(from + ((to - from) * k) / 40);
        flushFrames();
        if (k % 3 === 0) await complete(); // bitmaps land three animation frames late
        else await tick();
      }
      for (let i = 0; i < 40; i++) {
        await complete();
        flushFrames();
      }
      const indices = drawImage.mock.calls.slice(first).map(([bitmap]) => (bitmap as Bitmap).index);
      return { distinct: new Set(indices).size, end: drawn().index };
    }
    const forward = await trace(0, 1);
    const reverse = await trace(1, 0);
    // Each direction shows two thirds of the 60 frames on the way, not a few jumps, and ends on its last frame.
    expect(forward.distinct).toBeGreaterThanOrEqual(40);
    expect(reverse.distinct).toBeGreaterThanOrEqual(40);
    expect(forward.end).toBe(59);
    expect(reverse.end).toBe(0);
  });

  it("on a fast sweep with warm decodes, shows the engine's frame as often going back as forward", async () => {
    const { complete } = holdDecodes(5); // decoded well within one animation frame
    start({ manifest: tall(300), smoothing: 80 });
    scrollTo(0.01); // scrolled: every frame downloads
    for (let i = 0; i < 120; i++) {
      await complete();
      flushFrames();
    }
    async function sweep(from: number, to: number) {
      const shown: boolean[] = [];
      let previous = target;
      for (let k = 1; k <= 60; k++) {
        scrollTo(from + ((to - from) * Math.min(k, 30)) / 30); // 10 frames per animation frame, then rests
        flushFrames();
        if (Math.abs(target - previous) >= 5) shown.push(drawn().index === target);
        previous = target;
        await complete();
      }
      for (let i = 0; i < 60; i++) {
        await complete();
        flushFrames();
      }
      return { fast: shown.length, onFrame: shown.filter(Boolean).length / shown.length };
    }
    const forward = await sweep(0.01, 1);
    const reverse = await sweep(1, 0);
    expect(forward.fast).toBeGreaterThanOrEqual(20);
    expect(reverse.fast).toBeGreaterThanOrEqual(20);
    expect(forward.onFrame).toBeGreaterThanOrEqual(0.9);
    expect(reverse.onFrame).toBeGreaterThanOrEqual(0.9);
    expect(open().length).toBeLessThanOrEqual(14);
    expect(drawn().index).toBe(0);
  });

  it("on a fast sweep with slow decodes, decodes the engine's frame when it is not on screen", async () => {
    const { requests, complete } = holdDecodes(); // slower than the frames the scroll moves
    start({ manifest: tall(300), smoothing: 80 });
    scrollTo(0.01); // scrolled: every frame downloads
    for (let i = 0; i < 120; i++) {
      await complete();
      flushFrames();
    }
    const asked = new Set(requests.map(({ index }) => index));
    const missed: number[] = []; // engine frames not on screen and not asked for in that render
    for (const [from, to] of [[0.01, 1], [1, 0]] as const) {
      for (let k = 1; k <= 30; k++) {
        const before = requests.length;
        scrollTo(from + ((to - from) * k) / 30); // 10 frames per animation frame
        flushFrames();
        const fresh = requests.slice(before).map(({ index }) => index);
        if (drawn().index !== target && !asked.has(target) && !fresh.includes(target)) missed.push(target);
        for (const index of fresh) asked.add(index);
        await complete();
      }
      for (let i = 0; i < 60; i++) {
        await complete();
        flushFrames();
      }
      for (const { index } of requests) asked.add(index);
    }
    expect(missed).toEqual([]);
    expect(drawn().index).toBe(0);
  });

  it.each([5, 20])(
    "with %i ms decodes, never draws past the engine's frame on the way to a jump, so it never goes back, and lands on it",
    async (cost) => {
      const { complete } = holdDecodes(cost);
      start({ manifest: tall(300), smoothing: 80 });
      scrollTo(0.01); // scrolled: every frame downloads
      for (let i = 0; i < 120; i++) {
        await complete();
        flushFrames();
      }
      for (const to of [0.6, 0.1, 0.9, 0.4, 0.45, 0.35]) {
        const from = target;
        const sign = Math.sign(Math.round(to * 299) - from);
        const past: number[] = []; // how far each draw on the way is past the engine's frame
        const shown: number[] = [];
        scrollTo(to);
        for (let k = 1; k <= 90; k++) {
          const before = drawImage.mock.calls.length;
          flushFrames();
          if (drawImage.mock.calls.length > before && target !== Math.round(to * 299)) {
            past.push((drawn().index - target) * sign);
          }
          if (drawImage.mock.calls.length > before) shown.push(drawn().index);
          if (k % 3 === 0) await complete(); // bitmaps land three animation frames late
          else await tick();
        }
        expect(Math.max(0, ...past)).toBe(0);
        expect(shown).toEqual([...shown].sort((a, b) => (a - b) * sign));
        expect(target).toBe(Math.round(to * 299));
        expect(drawn().index).toBe(target);
      }
    },
  );

  it.each([
    ["forward", 0.1, 0.9],
    ["back", 0.9, 0.1],
  ])(
    "going %s, still draws nothing past the engine's frame after the scroll stops until that frame decodes",
    async (_, from, to) => {
      start({ manifest: tall(300), smoothing: 80 });
      scrollTo(from); // scrolled: every frame downloads
      await settle(200);
      const destination = Math.round(to * 299);
      const sign = Math.sign(to - from);
      // The destination and the frame before it decode late, the ones past it at once.
      const late = new Set([destination, destination - sign]);
      const held: (() => void)[] = [];
      const make = createImageBitmap as unknown as (blob: { url: string }) => Promise<Bitmap>;
      vi.stubGlobal("createImageBitmap", (blob: { url: string }) =>
        late.has(index(blob.url)) ? new Promise((resolve) => held.push(() => resolve(make(blob)))) : make(blob),
      );
      const first = drawImage.mock.calls.length;
      scrollTo(to);
      await settle(200); // the scroll has stopped: no animation frame is pending
      expect(rafQueue).toEqual([]);
      expect(target).toBe(destination);
      expect(held.length).toBeGreaterThan(0);
      expect(bitmaps.some(({ index, closed }) => (index - destination) * sign > 0 && !closed)).toBe(true);
      for (const finish of held.splice(0)) finish();
      await settle(60);
      const shown = drawImage.mock.calls.slice(first).map(([bitmap]) => (bitmap as Bitmap).index);
      expect(Math.max(0, ...shown.map((index) => (index - destination) * sign))).toBe(0);
      expect(shown).toEqual([...shown].sort((a, b) => (a - b) * sign));
      expect(drawn().index).toBe(destination);
    },
  );

  it("allows a neighbour when the destination download fails after settling", async () => {
    let fail!: () => void;
    vi.stubGlobal("fetch", async (url: string) => {
      const frame = index(url);
      if (frame === 269) return new Promise((resolve) => {
        fail = () => resolve({ ok: false, status: 404 });
      });
      if (frame === 268) return { ok: false, status: 404 };
      return { ok: true, blob: async () => ({ url }) };
    });
    start({ manifest: tall(300), smoothing: 80 });
    scrollTo(0.1);
    await settle(200);
    scrollTo(0.9);
    await settle(200);
    expect(target).toBe(269);
    expect(rafQueue).toEqual([]);
    expect(drawn().index).toBeLessThan(269);
    expect(open().some((bitmap) => bitmap.index === 270)).toBe(true);
    fail();
    await settle(10);
    expect(drawn().index).toBe(270);
  });

  it("frees every bitmap of the old frame set and keeps fewer of a larger one", async () => {
    start();
    await settle();
    scrollTo(0.3);
    await settle();
    expect(open().length).toBeGreaterThan(6);
    setViewport(1440);
    window.dispatchEvent(new Event("resize"));
    await settle();
    expect(bitmaps.filter(({ set }) => set === "m").every(({ closed }) => closed)).toBe(true);
    scrollTo(0.6);
    await settle();
    expect(open().every(({ set }) => set === "d")).toBe(true);
    expect(open().length).toBeLessThanOrEqual(6); // 160 MB / 33.2 MB, but never under 6
    expect(drawn()).toMatchObject({ set: "d", index: target });
  });

  it("keeps far neighbours of a sparse sequence through reversals instead of decoding them again", async () => {
    device(0.5); // at most 6 decoded
    allow = (frame) => frame < 8 || frame >= 52; // nothing between 8 and 51 arrives
    start();
    await settle();
    for (const progress of [0.5, 0.2, 0.8, 0.5]) {
      scrollTo(progress); // rapid: one animation frame each
      flushFrames();
      await tick();
    }
    await settle();
    const decodes = bitmaps.length;
    for (let i = 0; i < 20; i++) {
      window.dispatchEvent(new Event("scroll"));
      await settle(5);
    }
    expect(bitmaps.length).toBe(decodes); // no decode-and-evict loop
    expect(open().length).toBeLessThanOrEqual(6);
    expect(open().map(({ index }) => index)).toEqual(expect.arrayContaining([7, 52]));
    expect(drawn().index).toBe(52); // the nearest that arrived, at 22 from frame 30
  });
});

describe("downloaded memory of a long sequence", () => {
  const long = parseManifest({ ...manifest, frameCount: 1800, padding: 4 });
  const at = (url: string) => Number(/f-(\d+)/.exec(url)![1]);
  /** Frames downloaded more than once: let go of, then needed again. */
  const again = (downloads: number[]) => [...new Set(downloads.filter((frame, i) => downloads.indexOf(frame) !== i))];

  /** Scrolls from frame `from` to `to` in steps of about 120 frames, letting each step download. */
  async function sweep(from: number, to: number, settle: () => Promise<void>) {
    const steps = Math.ceil(Math.abs(to - from) / 120);
    for (let k = 1; k <= steps; k++) {
      rect.top = (-2000 * (from + ((to - from) * k) / steps)) / 1799;
      window.dispatchEvent(new Event("scroll"));
      await settle();
    }
  }
  async function visit(stops: number[], settle: () => Promise<void>) {
    create({ manifest: long }).engine.start();
    FakeObserver.instances[0]!.intersect();
    await settle();
    let from = 0;
    for (const stop of stops) {
      await sweep(from, stop, settle);
      from = stop;
    }
  }

  describe("in Chromium (Blob.size)", () => {
    let fetched: number[];
    let bytes: number;
    const device = (deviceMemory?: unknown) =>
      vi.stubGlobal("navigator", { userAgentData: { brands: [{ brand: "Chromium", version: "142" }] }, deviceMemory });
    beforeEach(() => {
      fetched = [];
      bytes = 1000;
      device(undefined);
      vi.stubGlobal("fetch", async (url: string) => {
        fetched.push(at(url));
        return { ok: true, blob: async () => ({ url, size: bytes }) };
      });
      vi.stubGlobal("createImageBitmap", async () => ({ close() {} }));
    });
    async function settle() {
      let seen = -1;
      for (let i = 0, still = 0; i < 2000 && still < 3; i++) {
        flushFrames();
        await tick();
        still = fetched.length === seen ? still + 1 : 0;
        seen = fetched.length;
      }
    }

    it("keeps every light frame of a whole sweep, so going back downloads nothing again", async () => {
      await visit([1799, 0], settle);
      expect(fetched).toContain(900);
      expect(again(fetched)).toEqual([]);
    });

    it("keeps heavy frames within 600 of the position, as before the budget", async () => {
      bytes = 1_000_000; // 64 fit in 64 MB
      await visit([540, 0], settle);
      expect(fetched).toContain(700);
      expect(again(fetched)).toEqual([]);
    });

    it("lets go of heavy frames further than 600 past the budget, except the coarse pass, and downloads them again", async () => {
      bytes = 1_000_000;
      await visit([1200, 0], settle);
      expect(again(fetched)).toContain(1);
      expect(again(fetched).filter((frame) => frame % 30 === 0)).toEqual([]); // the coarse pass stays
    });

    it.each([
      [undefined, false],
      [0, false],
      [8, false],
      [1, true],
    ])("with deviceMemory %s, 50 KB frames of a sweep to frame 1500 are downloaded again: %s", async (memory, refetches) => {
      device(memory);
      bytes = 50_000; // the 900 frames further than 600 from frame 1500: 45 MB, under 64 MB, over 16 MB
      await visit([1500, 0], settle);
      expect(again(fetched).length > 0).toBe(refetches);
    });
  });

  describe("with <img>", () => {
    async function settle() {
      for (let i = 0; i < 5000 && (i < 3 || FakeImage.pending.size > 0); i++) {
        for (const entry of [...FakeImage.pending.values()]) entry.resolve();
        flushFrames();
        await tick();
      }
    }
    const downloads = () => FakeImage.downloads.map(at);

    it("without any known size, still lets go of frames further than 600", async () => {
      await visit([1200, 0], settle);
      expect(again(downloads())).toContain(1);
    });

    it("without Resource Timing, still lets go of frames further than 600", async () => {
      const original = Object.getOwnPropertyDescriptor(performance, "getEntriesByName");
      Object.defineProperty(performance, "getEntriesByName", { configurable: true, value: undefined });
      onTestFinished(() => {
        if (original) Object.defineProperty(performance, "getEntriesByName", original);
        else delete (performance as { getEntriesByName?: unknown }).getEntriesByName;
      });
      await visit([1200, 0], settle);
      expect(downloads()).toContain(900);
      expect(again(downloads())).toContain(1);
    });

    it("measures frames with their resource timing and keeps light ones", async () => {
      const original = Object.getOwnPropertyDescriptor(performance, "getEntriesByName");
      Object.defineProperty(performance, "getEntriesByName", {
        configurable: true,
        value: (name: string, type?: string) => (type === "resource" && /f-\d+/.test(name) ? [{ encodedBodySize: 1000 }] : []),
      });
      onTestFinished(() => {
        if (original) Object.defineProperty(performance, "getEntriesByName", original);
        else delete (performance as { getEntriesByName?: unknown }).getEntriesByName;
      });
      await visit([1200, 0], settle);
      expect(downloads()).toContain(900);
      expect(again(downloads())).toEqual([]);
    });
  });
});

describe("downloads on a constrained connection", () => {
  const at = (url: string) => Number(/f-(\d+)/.exec(url)![1]);
  const FRAME_MS = 1000 / 60;
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

  /**
   * Every download arrives `latency` ms after it is requested (six at a time: 15 frames a second at
   * 400 ms), on a clock that advances one animation frame per step. From the top, the startup downloads
   * run for 3 s before `step` and `drawn` are handed over.
   */
  async function connect(frameCount: number, latency: number) {
    let clock = 0;
    let target = 0;
    let inFlight = 0;
    const since = new Map<string, number>();
    const now = vi.spyOn(performance, "now").mockImplementation(() => clock);
    onTestFinished(() => now.mockRestore());
    const stamp = () => {
      for (const url of FakeImage.pending.keys()) if (!since.has(url)) since.set(url, clock);
      inFlight = Math.max(inFlight, FakeImage.pending.size);
    };
    const drawn = () => at((drawImage.mock.calls.at(-1)![0] as FakeImage).src);
    async function step(progress?: number) {
      clock += FRAME_MS;
      for (const [url, entry] of [...FakeImage.pending]) if (clock - since.get(url)! >= latency) entry.resolve();
      stamp();
      if (progress !== undefined) {
        rect.top = -2000 * progress;
        window.dispatchEvent(new Event("scroll"));
      }
      flushFrames();
      stamp();
      await tick();
      stamp();
    }
    create({
      manifest: parseManifest({ ...manifest, frameCount, padding: 4 }),
      smoothing: undefined,
      onProgress: (_progress, frame) => (target = frame),
    }).engine.start();
    FakeObserver.instances[0]!.intersect();
    stamp();
    for (let k = 0; k < 180; k++) await step();
    return { step, drawn, target: () => target, inFlight: () => inFlight };
  }

  /**
   * After the startup, the scroll sweeps to the end and back in 2 s each, resting 1 s at each end.
   * Records how far the canvas is from the engine's frame on the way and the distinct frames it shows.
   */
  async function simulate(frameCount: number, latency: number) {
    const { step, drawn, target: engine, inFlight } = await connect(frameCount, latency);
    async function sweep(from: number, to: number) {
      const target = () => engine();
      const gaps: number[] = [];
      const shown = new Set<number>();
      for (let k = 1; k <= 120; k++) {
        await step(from + ((to - from) * k) / 120);
        gaps.push(Math.abs(drawn() - target()));
        shown.add(drawn());
      }
      for (let k = 0; k < 60; k++) await step();
      return { gap: median(gaps), shown: shown.size, end: drawn() === target() ? target() : -1 };
    }
    const forward = await sweep(0, 1);
    const reverse = await sweep(1, 0);
    const requested = FakeImage.requests.map(at);
    return { forward, reverse, inFlight: inFlight(), repeated: requested.length - new Set(requested).size };
  }

  /**
   * After the startup, the scroll jumps to each frame of `jumps` at once, staying 2 s on each, as in the
   * browser comparison (L6). Per jump: the milliseconds until the canvas shows the destination, the
   * distinct frames it shows up to the destination, the share of animation frames it shows the engine's
   * frame and every frame it shows past the destination, in the direction the engine moves.
   */
  async function jump(frameCount: number, latency: number, jumps: number[]) {
    const { step, drawn, target, inFlight } = await connect(frameCount, latency);
    const results = [];
    for (const destination of jumps) {
      const shown = new Set<number>();
      const crossed: number[] = [];
      let arrived = -1;
      let onTarget = 0;
      let heading = 0; // the way the engine last stepped
      for (let k = 1; k <= 120; k++) {
        const from = target();
        await step(k === 1 ? destination / (frameCount - 1) : undefined);
        heading = Math.sign(target() - from) || heading;
        if ((drawn() - destination) * heading > 0) crossed.push(drawn());
        else shown.add(drawn());
        if (drawn() === target()) onTarget++;
        if (arrived === -1 && drawn() === destination) arrived = Math.round(k * FRAME_MS);
      }
      results.push({ destination, arrived, shown: shown.size, onTarget: onTarget / 120, crossed });
    }
    const requested = FakeImage.requests.map(at);
    return { results, inFlight: inFlight(), repeated: requested.length - new Set(requested).size };
  }


  it(
    "when downloads fall behind a sweep of a long sequence, fetches where the scroll will be when they arrive",
    async () => {
      const { forward, reverse, inFlight, repeated } = await simulate(1800, 400);
      // 0.5.4: the canvas trailed by a median of 16 frames forward and 12 back, showing 60 and 63 frames.
      expect(forward.gap).toBeLessThanOrEqual(10);
      expect(reverse.gap).toBeLessThanOrEqual(10);
      expect(forward.shown).toBeGreaterThanOrEqual(65);
      expect(reverse.shown).toBeGreaterThanOrEqual(65);
      expect([forward.end, reverse.end]).toEqual([1799, 0]);
      expect(inFlight).toBe(6);
      expect(repeated).toBe(0);
    },
  );

  it.each([
    [400, 1, 59, 96],
    [17, 0, 117, 120],
  ])(
    "with %i ms downloads, a short sequence keeps its coverage first, as close and as many frames on the way",
    async (latency, gap, forwardShown, reverseShown) => {
      const { forward, reverse, inFlight, repeated } = await simulate(240, latency);
      // As in 0.5.4.
      expect(forward.gap).toBeLessThanOrEqual(gap);
      expect(reverse.gap).toBeLessThanOrEqual(gap);
      expect(forward.shown).toBeGreaterThanOrEqual(forwardShown);
      expect(reverse.shown).toBeGreaterThanOrEqual(reverseShown);
      expect([forward.end, reverse.end]).toEqual([239, 0]);
      expect(inFlight).toBe(6);
      expect(repeated).toBe(0);
    },
  );

  it.each([
    // 0.5.4 per jump: milliseconds until the destination is on the canvas (-1: not within the 2 s),
    // distinct frames shown up to the destination (on the way to 150, 0.5.4 also showed 140, past it,
    // and went back) and share of animation frames on the engine's frame.
    [400, [367, 717, 367, 350, 867], [7, 9, 9, 7, 8], [0.82, 0.65, 0.82, 0.83, 0.58]],
    [800, [-1, -1, 1083, 350, 1167], [8, 8, 7, 6, 8], [0, 0, 0.47, 0.83, 0.43]],
  ])(
    "with %i ms downloads, long jumps show the destination and the frames on the way as early as 0.5.4",
    async (latency, arrived, shown, onTarget) => {
      const { results, inFlight, repeated } = await jump(1200, latency, [900, 150, 1100, 600, 37]);
      const late = (ms: number) => (ms === -1 ? Infinity : ms);
      for (const [k, result] of results.entries()) {
        expect(late(result.arrived), `arrival at ${result.destination}`).toBeLessThanOrEqual(late(arrived[k]!));
        expect(result.shown, `frames shown on the way to ${result.destination}`).toBeGreaterThanOrEqual(shown[k]!);
        expect(result.onTarget, `on target at ${result.destination}`).toBeGreaterThanOrEqual(onTarget[k]! - 0.005);
        expect(result.crossed, `frames past ${result.destination}`).toEqual([]);
      }
      expect(inFlight).toBe(6);
      expect(repeated).toBe(0);
    },
  );

  it(
    "once the scroll rests after a long jump, fetches densely around the engine while it still eases",
    async () => {
      const { step, target } = await connect(1200, 400);
      for (let k = 0; k < 120; k++) await step();
      // Jumps so the downloads in flight arrive about 10 frames later: the scroll at rest, the engine easing.
      const idle = FakeImage.requests.length;
      while (FakeImage.requests.length === idle) await step();
      for (let k = 0; k < 13; k++) await step();
      await step(900 / 1199);
      // The first requests after it, the frame the engine was on when they went out and the frames since.
      let [engine, eased, frames] = [target(), [] as number[], 0];
      while (eased.length === 0 && frames < 60) {
        const [before, from] = [FakeImage.requests.length, target()];
        await step();
        [engine, eased, frames] = [from, FakeImage.requests.slice(before).map(at), frames + 1];
      }
      // The scroll stopped at least one animation frame earlier; the engine has not arrived yet.
      expect(frames).toBeGreaterThanOrEqual(3);
      expect(engine).toBeLessThan(900);
      // Without a stride: consecutive frames around the engine's (0.5.4), not spaced out ahead of it.
      const sorted = [...eased].sort((a, b) => a - b);
      expect(sorted).toHaveLength(6);
      expect(sorted.slice(1).map((frame, k) => frame - sorted[k]!)).toEqual([1, 1, 1, 1, 1]);
      for (const frame of eased) expect(Math.abs(frame - engine), `frame ${frame}`).toBeLessThanOrEqual(3);
    },
  );
});

describe("sharp at rest", () => {
  const sets = [
    { name: "mobile", maxViewportWidth: 767, maxAspectRatio: 0.6, width: 720, height: 1200, dir: "m" },
    { name: "desktop", maxViewportWidth: 1920, width: 1920, height: 1080, dir: "d" },
    { name: "large", maxViewportWidth: 2560, width: 2560, height: 1440, dir: "l" },
    { name: "4k", maxViewportWidth: null, width: 3840, height: 2160, dir: "w" },
  ];
  const lightSets = [
    { name: "mobile-light", dir: "ml", width: 433, height: 720, base: "mobile" },
    { name: "desktop-light", dir: "dl", width: 1152, height: 648, base: "desktop" },
  ];
  const paired = (frameCount = 40) => parseManifest({ ...manifest, frameCount, padding: 4, sets, lightSets });
  const url = (dir: string, index: number) => `/seq/${dir}/f-${String(index).padStart(4, "0")}.webp`;
  const asked = (dir: string) => FakeImage.requests.filter((u) => u.startsWith(`/seq/${dir}/`));
  const flush = () => vi.advanceTimersByTimeAsync(0);
  let visibility: DocumentVisibilityState;
  let online: boolean;
  let saveData: boolean;
  /** The picture on the canvas and the size it was drawn at; null when setting its size emptied it. */
  let shown: { src: string; size: number[] } | null;

  beforeEach(() => {
    visibility = "visible";
    online = true;
    saveData = false;
    shown = null;
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
    vi.stubGlobal("navigator", {
      get onLine() {
        return online;
      },
      get connection() {
        return { saveData };
      },
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    setViewport(1440);
  });
  afterEach(() => {
    Reflect.deleteProperty(document, "visibilityState");
    vi.useRealTimers();
  });

  /** Answers every pending download except those of the sets in `hold`. */
  async function settle(hold: string[] = [], answer: "resolve" | "reject" = "resolve") {
    for (let i = 0; i < 2000; i++) {
      const pending = [...FakeImage.pending].filter(([u]) => !hold.some((dir) => u.startsWith(`/seq/${dir}/`)));
      for (const [, entry] of pending) entry[answer](new Error("failed"));
      await flush();
      flushFrames();
      await flush();
      if (!pending.length && !rafQueue.length) return;
    }
  }
  function begin(extra: Partial<ScrollSequenceOptions> = {}) {
    const result = create({ manifest: paired(), lightSets: "always", ...extra });
    const { canvas } = result;
    // Like a real canvas: setting its size empties it.
    for (const side of ["width", "height"] as const) {
      let value = canvas[side];
      Object.defineProperty(canvas, side, {
        get: () => value,
        set: (next: number) => {
          value = next;
          shown = null;
        },
      });
    }
    drawImage.mockImplementation((image: FakeImage, _x: number, _y: number, ...size: number[]) => {
      shown = { src: image.src, size };
      expect(size).toEqual([canvas.width, canvas.height]);
    });
    result.engine.start();
    FakeObserver.instances.at(-1)!.intersect();
    return result;
  }
  function scrollTo(progress: number) {
    rect = { top: -2000 * progress, height: 2000 + window.innerHeight };
    window.dispatchEvent(new Event("scroll"));
  }
  const setVisibility = (state: DocumentVisibilityState) => {
    visibility = state;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const leave = () => FakeObserver.instances.at(-1)!.callback([{ isIntersecting: false }]);
  /** Everything downloaded, stopped on frame 20, and the wide picture not asked for yet. */
  async function stopped(extra: Partial<ScrollSequenceOptions> = {}) {
    const result = begin(extra);
    await settle(["d", "w"]);
    scrollTo(0.5);
    await settle(["d", "w"]);
    return result;
  }

  it("150 ms after it stops, asks for the frame on screen of the full set, only that one, and shows it at its size", async () => {
    const { canvas } = await stopped();
    FakeImage.requests = [];
    expect(shown).toEqual({ src: url("dl", 20), size: [1152, 648] });
    await vi.advanceTimersByTimeAsync(149);
    expect(FakeImage.requests).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeImage.requests).toEqual([url("d", 20)]);
    expect(canvas).toMatchObject({ width: 1152, height: 648 });
    await settle();
    expect(shown).toEqual({ src: url("d", 20), size: [1920, 1080] });
    expect(canvas).toMatchObject({ width: 1920, height: 1080 });
    await vi.advanceTimersByTimeAsync(60_000);
    await settle();
    expect(FakeImage.requests).toEqual([url("d", 20)]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits until the engine has eased to where the scroll is", async () => {
    begin({ smoothing: 80 });
    await settle(["d"]);
    await vi.advanceTimersByTimeAsync(150);
    FakeImage.requests = [];
    scrollTo(0.5);
    for (let i = 0; i < 5; i++) {
      flushFrames();
      await vi.advanceTimersByTimeAsync(200);
    }
    expect(rafQueue.length).toBe(1); // still easing
    expect(asked("d")).toEqual([]);
    await settle();
    await vi.advanceTimersByTimeAsync(150);
    expect(asked("d")).toEqual([url("d", 20)]);
  });

  it("a vertical video, which needs no crops, also stops on the full frame of its light set", async () => {
    const vertical = parseManifest({ ...manifest, padding: 4, sets: sets.slice(1), lightSets: [lightSets[1]] });
    const { canvas } = await stopped({ manifest: vertical });
    await vi.advanceTimersByTimeAsync(150);
    await settle();
    expect(asked("dl")).toHaveLength(40);
    expect(asked("d")).toHaveLength(1);
    expect([canvas.width, canvas.height]).toEqual([1920, 1080]);
  });

  it.each(["auto", "never", undefined] as const)("on a screen for a set over 2560 px wide, with lightSets %s, moves with the next one and stops on it", async (mode) => {
    setViewport(3840, 2160);
    const { canvas } = await stopped({ lightSets: mode });
    expect(asked("w")).toEqual([]);
    expect(shown).toEqual({ src: url("l", 20), size: [2560, 1440] });
    await vi.advanceTimersByTimeAsync(150);
    await settle();
    expect(asked("w")).toEqual([url("w", 20)]);
    expect(shown).toEqual({ src: url("w", 20), size: [3840, 2160] });
    scrollTo(0.6);
    flushFrames();
    expect(shown).toEqual({ src: url("l", 23), size: [2560, 1440] });
    expect(canvas).toMatchObject({ width: 2560, height: 1440 });
  });

  it("without a narrower full set, a set over 2560 px wide is used on its own", async () => {
    setViewport(3840, 2160);
    const only = parseManifest({ ...manifest, padding: 4, sets: [sets[0], sets[3]] });
    await stopped({ manifest: only, lightSets: "never" });
    await settle();
    expect(asked("w")).toHaveLength(40);
    expect(asked("m")).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["lightSets never on other screens", 1440, { lightSets: "never" }, "d"],
    ["a fast link on other screens", 1440, { lightSets: "auto" }, "d"],
    ["sets picked by width, on a wide screen", 3840, { manifest: parseManifest({ ...manifest, padding: 4, sets: sets.slice(1) }) }, "w"],
  ] as const)("with %s, nothing changes: no request or timer more", async (_, width, extra, dir) => {
    setViewport(width, width === 3840 ? 2160 : 1000);
    begin(extra);
    await settle();
    scrollTo(0.5);
    await settle();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    await settle();
    expect(FakeImage.requests).toHaveLength(40);
    expect(asked(dir)).toHaveLength(40);
    expect(shown!.src).toBe(url(dir, 20));
  });

  it("before the first scroll, only when no other download is in progress", async () => {
    begin({ manifest: paired(240) });
    await flush();
    await load(url("dl", 0));
    await settle(["dl", "d"]);
    expect(shown!.src).toBe(url("dl", 0));
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked("d")).toEqual([]);
    await settle(["d"]);
    await vi.advanceTimersByTimeAsync(150);
    expect(asked("d")).toEqual([url("d", 0)]);
    // After 2.5 s near, the other frames start: it makes room for them, and comes after.
    FakeImage.requests = [];
    await vi.advanceTimersByTimeAsync(2500);
    expect(FakeImage.cancelled).toEqual([url("d", 0)]);
    expect(asked("dl")).toHaveLength(6);
    await settle(["d"]);
    FakeImage.waiting.delete(url("d", 0));
    await vi.advanceTimersByTimeAsync(150);
    expect(asked("d")).toEqual([url("d", 0)]);
  });

  it("once the visitor has scrolled, does not wait for the other downloads", async () => {
    begin({ manifest: paired(240) });
    await settle(["d"]);
    scrollTo(0.5);
    flushFrames();
    await settle(["d", "dl"]);
    expect(asked("dl").length).toBeLessThan(240);
    await vi.advanceTimersByTimeAsync(150);
    expect(asked("d")).toEqual([url("d", 120)]);
  });

  it("does nothing while a neighbour stands in for the frame", async () => {
    begin({ concurrency: 1 });
    await load(url("dl", 0));
    await settle(["dl", "d"]);
    scrollTo(0.5);
    await settle(["dl", "d"]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(shown!.src).toBe(url("dl", 0));
    expect(asked("d")).toEqual([]);
  });

  it("moving again cancels it at once and the next frame is drawn; one that arrives late is ignored", async () => {
    const { canvas } = await stopped();
    await vi.advanceTimersByTimeAsync(150);
    const late = FakeImage.pending.get(url("d", 20))!;
    scrollTo(0.6);
    flushFrames();
    expect(FakeImage.cancelled).toEqual([url("d", 20)]);
    expect(shown).toEqual({ src: url("dl", 23), size: [1152, 648] });
    late.resolve();
    await settle(["d"]);
    expect(shown!.src).toBe(url("dl", 23));
    expect(canvas.width).toBe(1152);
  });

  it("a scroll the engine has not followed yet counts as moving", async () => {
    await stopped();
    rect.top = -1200;
    await vi.advanceTimersByTimeAsync(150);
    expect(asked("d")).toEqual([]);
    rect.top = -1000;
    scrollTo(0.5);
    await settle(["d"]);
    await vi.advanceTimersByTimeAsync(150);
    rect.top = -1200;
    await load(url("d", 20));
    expect(shown!.src).toBe(url("dl", 20));
  });

  it("goes back to the lighter frame in the task it moves in, also within the same frame, and not before", async () => {
    const { canvas } = await stopped();
    await vi.advanceTimersByTimeAsync(150);
    await settle();
    const draws = drawImage.mock.calls.length;
    window.dispatchEvent(new Event("scroll")); // the scroll is where it was
    flushFrames();
    expect(drawImage).toHaveBeenCalledTimes(draws);
    expect(shown!.src).toBe(url("d", 20));
    scrollTo(0.501);
    flushFrames();
    expect(drawImage).toHaveBeenCalledTimes(draws + 1);
    expect(shown).toEqual({ src: url("dl", 20), size: [1152, 648] });
    expect(canvas).toMatchObject({ width: 1152, height: 648 });
  });

  it("a failure is silent and is not tried again until the next stop, nor counted for the other frames", async () => {
    await stopped();
    FakeImage.requests = [];
    await vi.advanceTimersByTimeAsync(150);
    await settle([], "reject");
    await vi.advanceTimersByTimeAsync(60_000);
    window.dispatchEvent(new Event("scroll"));
    setVisibility("hidden");
    setVisibility("visible");
    await settle();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeImage.requests).toEqual([url("d", 20)]);
    expect(shown!.src).toBe(url("dl", 20));
    expect(vi.getTimerCount()).toBe(0);
    scrollTo(0.6);
    await settle(["d"]);
    await vi.advanceTimersByTimeAsync(150);
    expect(FakeImage.requests).toEqual([url("d", 20), url("d", 23)]);
  });

  it("stopped without connection, asks for it once it is back", async () => {
    await stopped();
    online = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked("d")).toEqual([]);
    online = true;
    window.dispatchEvent(new Event("online"));
    await settle();
    await vi.advanceTimersByTimeAsync(150);
    await settle();
    expect(asked("d")).toEqual([url("d", 20)]);
    expect(shown).toEqual({ src: url("d", 20), size: [1920, 1080] });
  });

  it.each([
    ["without connection", () => (online = false)],
    ["under Save-Data", () => (saveData = true)],
    ["under reduced motion", () => (reducedMotion = true)],
  ])("asks for nothing %s", async (_, change) => {
    await stopped();
    change();
    await vi.advanceTimersByTimeAsync(1000);
    scrollTo(0.6);
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked("d")).toEqual([]);
  });

  it("hidden, cancels it and asks for nothing; on return, asks once more", async () => {
    await stopped();
    setVisibility("hidden");
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked("d")).toEqual([]);
    setVisibility("visible");
    await settle(["d"]);
    await vi.advanceTimersByTimeAsync(150);
    expect(asked("d")).toEqual([url("d", 20)]);
    setVisibility("hidden");
    expect(FakeImage.cancelled).toEqual([url("d", 20)]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("hidden and shown again, keeps the sharp picture and asks for nothing", async () => {
    await stopped();
    await vi.advanceTimersByTimeAsync(150);
    await settle();
    const requests = FakeImage.requests.length;
    setVisibility("hidden");
    setVisibility("visible");
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    expect(shown!.src).toBe(url("d", 20));
    expect(FakeImage.requests).toHaveLength(requests);
  });

  it.each([40, 240])("with %i frames, asks for nothing out of the preload margin, and cancels what was in progress", async (frameCount) => {
    await stopped({ manifest: paired(frameCount) });
    const wide = url("d", frameCount / 2);
    leave();
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked("d")).toEqual([]);
    FakeObserver.instances.at(-1)!.intersect();
    await vi.advanceTimersByTimeAsync(150);
    expect(asked("d")).toEqual([wide]);
    leave();
    expect(FakeImage.cancelled).toEqual([wide]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a resize cancels it; to another set, the next stop uses the pair of that one", async () => {
    const { canvas } = await stopped();
    await vi.advanceTimersByTimeAsync(150);
    setViewport(500);
    window.dispatchEvent(new Event("resize"));
    expect(FakeImage.cancelled).toContain(url("d", 20));
    expect(canvas).toMatchObject({ width: 433, height: 720 });
    await settle(["m"]);
    await vi.advanceTimersByTimeAsync(150);
    await settle();
    expect(shown).toEqual({ src: url("m", 20), size: [720, 1200] });
  });

  it("a resize that only loses the wide set goes back to the one it moves with, without downloading it again", async () => {
    setViewport(3840, 2160);
    const { canvas } = await stopped({ lightSets: "never" });
    await vi.advanceTimersByTimeAsync(150);
    await settle();
    expect(canvas.width).toBe(3840);
    const requests = FakeImage.requests.length;
    setViewport(2560, 1440);
    rect = { top: -1000, height: 2000 + 1440 };
    window.dispatchEvent(new Event("resize"));
    expect(shown).not.toBeNull();
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    expect(shown).toEqual({ src: url("l", 20), size: [2560, 1440] });
    expect(FakeImage.requests).toHaveLength(requests);
  });

  it.each([0, 150])("destroy %i ms after stopping leaves no timer and no download", async (ms) => {
    const { engine } = await stopped();
    await vi.advanceTimersByTimeAsync(ms);
    FakeImage.requests = [];
    engine.destroy();
    expect(vi.getTimerCount()).toBe(0);
    expect(FakeImage.cancelled).toEqual(ms ? [url("d", 20)] : []);
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeImage.requests).toEqual([]);
    expect(shown!.src).toBe(url("dl", 20));
  });

  it("the progress and ready callbacks are not called for it", async () => {
    const onProgress = vi.fn();
    const onReady = vi.fn();
    const { container } = await stopped({ onProgress, onReady });
    const calls = onProgress.mock.calls.length;
    await vi.advanceTimersByTimeAsync(150);
    await settle();
    expect(shown!.src).toBe(url("d", 20));
    expect(onProgress).toHaveBeenCalledTimes(calls);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(container.style.getPropertyValue(PROGRESS_CSS_VAR)).toBe("0.5000");
  });

  it("in Chromium, downloads with fetch, aborts it on moving and keeps no bitmap of it", async () => {
    const fetched: { url: string; signal: AbortSignal }[] = [];
    const bitmaps: { src: string; closed: boolean }[] = [];
    vi.stubGlobal("navigator", { onLine: true, userAgentData: { brands: [{ brand: "Chromium", version: "142" }] } });
    vi.stubGlobal("fetch", async (src: string, { signal }: { signal: AbortSignal }) => {
      fetched.push({ url: src, signal });
      return { ok: true, blob: async () => ({ src }) };
    });
    vi.stubGlobal("createImageBitmap", async ({ src }: { src: string }) => {
      const bitmap = { src, closed: false, close() { this.closed = true; } };
      bitmaps.push(bitmap);
      return bitmap;
    });
    const spin = async () => {
      for (let i = 0; i < 100; i++) {
        await flush();
        flushFrames();
      }
    };
    begin();
    await spin();
    scrollTo(0.5);
    await spin();
    const wide = () => fetched.filter((f) => f.url.startsWith("/seq/d/"));
    await vi.advanceTimersByTimeAsync(150);
    await spin();
    expect(wide().map((f) => f.url)).toEqual([url("d", 20)]);
    expect(shown).toEqual({ src: url("d", 20), size: [1920, 1080] });
    expect(bitmaps.find((b) => b.src === url("d", 20))!.closed).toBe(true);

    vi.stubGlobal("fetch", (src: string, { signal }: { signal: AbortSignal }) => {
      fetched.push({ url: src, signal });
      return new Promise(() => {});
    });
    scrollTo(0.6);
    await spin();
    await vi.advanceTimersByTimeAsync(150);
    expect(wide().map((f) => f.url)).toEqual([url("d", 20), url("d", 23)]);
    expect(wide()[1]!.signal.aborted).toBe(false);
    scrollTo(0.7);
    flushFrames();
    expect(wide()[1]!.signal.aborted).toBe(true);
  });
});
