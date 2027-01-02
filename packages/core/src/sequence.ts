import { frameUrl, lightVariant, selectFrameSet, type FrameSet, type SequenceManifest } from "./manifest.js";
import { blockOverscroll } from "./overscroll.js";
import { spanPage } from "./span.js";
import { clamp, coarseToFineOrder, frameIndexFromProgress, nearestLoaded, progressFromRect } from "./math.js";

export interface ScrollSequenceOptions {
  /** Tall element that defines the scroll distance (its height = scroll length). */
  container: HTMLElement;
  canvas: HTMLCanvasElement;
  manifest: SequenceManifest;
  /** Overrides `manifest.baseUrl` (useful with a CDN). */
  baseUrl?: string;
  /** Parallel image requests while preloading. Default 6. */
  concurrency?: number;
  /**
   * Milliseconds the sequence takes to catch up with the scroll (easing); 0 follows it exactly. Default:
   * 80, shortened down to 32 as the sequence falls behind a fast scroll or a long jump.
   */
  smoothing?: number;
  /** Stretch the container across the page, whatever the width of the element it is in; `false` leaves its width alone. Default true. */
  fullWidth?: boolean;
  /** How far before the viewport preloading starts (IntersectionObserver rootMargin). Default "100% 0px". */
  preloadMargin?: string;
  /**
   * When to use the manifest's `lightSets`: "auto" on a slow connection reported by the Network
   * Information API, "always" or "never". Decided once, at construction. Default "auto".
   */
  lightSets?: "auto" | "always" | "never";
  onProgress?: (progress: number, frameIndex: number) => void;
  /** Called once the first sequence frame is painted on the canvas. */
  onReady?: () => void;
}

/** Automatic retries after failed frames: 1s, 2s, 4s. A later `online` event always retries. */
const RETRY_DELAYS_MS = [1000, 2000, 4000];

/** Up to this many frames are all downloaded; a longer sequence only a coarse pass and what is near. */
const EAGER_FRAMES = 300;
const COARSE_FRAMES = 60;
const NEAR_AHEAD = 180;
const NEAR_BEHIND = 60;
/** Failed downloads in a row, without connection, after which only the frame to show is asked for. */
const OFFLINE_FAILURES = 6;
/** A long sequence always keeps downloaded frames within this distance of the position, and the coarse pass. */
const KEEP_DOWNLOADED = 600;
/**
 * Compressed bytes of further downloaded frames a long sequence also keeps with 4 GB or more (scaled
 * down like DECODED_BYTES), nearest to the position first. None when no frame size is known.
 */
const DOWNLOADED_BYTES = 64_000_000;
/**
 * Until the scroll moves, a sequence of more than COARSE_FRAMES (and up to EAGER_FRAMES) frames only
 * downloads every STARTUP_STRIDE-th frame, the last and where it stands, then every REFINED_STRIDE-th
 * once it has been near for REFINE_AFTER_MS: a visitor who never scrolls through it does not pay for
 * every frame. Afterwards, every frame; once every STARTUP_STRIDE-th one is there, what is around a
 * slow scroll (under NEAR_SPEED frames/ms) first. Out of the preload margin, it starts no download.
 */
// A quarter of the frames (gaps of 3) is enough to scrub before the visitor scrolls.
const STARTUP_STRIDE = 4;
// Half the frames (gaps of 1) once the visitor lingers, still half the bytes of every frame.
const REFINED_STRIDE = 2;
/**
 * The first pass of the coarse-to-fine order (every 16th frame and the last): what a long scroll or a
 * quick reversal can always find nearby, so it is downloaded before refining near the position.
 */
const COVERAGE_STRIDE = 16;
const REFINE_AFTER_MS = 2500;
const NEAR_SPEED = 0.025;
const STARTUP_AHEAD = 32;
const STARTUP_BEHIND = 8;

// Decoded frames are what costs memory (width x height x 4 bytes: 11.2 MB at 1296x2160), so only a
// window of them is kept, aimed ahead of the scroll. Four at a time is what stayed fluid in Chromium,
// WebKit and Firefox.
const DECODE_SLOTS = 4;
/** Frames decoded ahead at rest, and the most ahead while the scroll moves. */
const IDLE_AHEAD = 6;
const DECODE_AHEAD = 10;
/** Milliseconds of scroll the lookahead grows by while moving. */
const LOOKAHEAD_MS = 100;
const DECODE_BEHIND = 3;
/**
 * At most 1/REVERSAL_SHARE of the decode window is kept behind the scroll: enough for a reversal to
 * find a decoded neighbour, while most of a small memory budget still goes ahead.
 */
const REVERSAL_SHARE = 4;
/** Bytes of decoded frames kept with 4 GB or more (navigator.deviceMemory, or when it is unknown). */
const DECODED_BYTES = 160_000_000;
const FULL_MEMORY_GB = 4;
const MIN_DECODED = 6;
const MAX_DECODED = 24;
/** Skipping more than this many frames per decode slot, or between downloads, would no longer read as motion. */
const MAX_STRIDE = 64;
/** Slots kept free for the frame on screen and its neighbours when the scroll outruns decoding. */
const STRIDE_HEADROOM = 0.6;
/** Weight of the newest scroll movement in the speed estimate. */
const VELOCITY_WEIGHT = 0.4;
/** A first guess of the milliseconds a frame takes to decode, until one is measured. */
const FIRST_DECODE_COST = 20;
/** Weight of the newest measurement in the decode cost, and the most one measurement may count. */
const COST_WEIGHT = 0.2;
const MAX_DECODE_COST = 200;

/** A full frame set wider than this is only for the picture at rest: the next one is used while moving. */
const WIDE = 2560;
/** Milliseconds without moving after which the frame on screen is shown in full quality. */
const REST_MS = 150;

type Frame = HTMLImageElement | ImageBitmap;

/**
 * Chromium decodes an ImageBitmap off the main thread, which kept a 1296x2160 sequence fluid on a
 * phone-speed CPU where <img> dropped frames. WebKit and Firefox did worse with it, and fetching
 * frames from another origin would need CORS, so they keep <img>.
 */
function decodesOffThread(url: string): boolean {
  const brands = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData?.brands;
  if (!brands?.some(({ brand }) => brand === "Chromium")) return false;
  if (typeof fetch !== "function" || typeof createImageBitmap !== "function") return false;
  try {
    return new URL(url, location.href).origin === location.origin;
  } catch {
    return false;
  }
}

const release = (frame?: Frame) => (frame as ImageBitmap | undefined)?.close?.();

/** Share of the full memory budgets this device gets: deviceMemory over 4 GB, or all of it when unknown. */
function memoryCapacity(): number {
  const memory = (navigator as Navigator & { deviceMemory?: unknown }).deviceMemory;
  return typeof memory === "number" && memory > 0 ? Math.min(memory / FULL_MEMORY_GB, 1) : 1;
}

/**
 * Compressed bytes of a downloaded frame: Blob.size, or for <img> the resource timing of its url
 * (0 when unknown: no Resource Timing, another origin without Timing-Allow-Origin, or a full timing buffer).
 */
function compressedBytes(frame: HTMLImageElement | Blob): number {
  if (!("src" in frame)) return frame.size || 0;
  // Without Resource Timing, the call throws.
  try {
    const entries = performance.getEntriesByName(new URL(frame.src, location.href).href, "resource");
    return (entries[entries.length - 1] as PerformanceResourceTiming | undefined)?.encodedBodySize || 0;
  } catch {
    return 0;
  }
}

/** Progress is exposed to CSS so overlays can animate without re-rendering any framework. */
export const PROGRESS_CSS_VAR = "--sf-progress";

function prefersStaticMedia(): boolean {
  if (typeof window === "undefined") return true;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || connection?.saveData === true;
}

/**
 * A connection reported slow by the Network Information API: `effectiveType` slow-2g, 2g or 3g, or a
 * `downlink` (Mbps) over 0 and under 5. Without the API (Safari, Firefox), not slow.
 */
export function isSlowConnection(connection?: { effectiveType?: unknown; downlink?: unknown } | null): boolean {
  const { effectiveType, downlink } = connection ?? {};
  return (
    ["slow-2g", "2g", "3g"].includes(effectiveType as string) ||
    (typeof downlink === "number" && downlink > 0 && downlink < 5)
  );
}

const SCROLL_CONTAINER = new Set(["hidden", "auto", "scroll"]);

const describeElement = (el: Element) =>
  el.localName + (el.id ? `#${el.id}` : "") + (el.classList.length ? `.${[...el.classList].join(".")}` : "");

/**
 * The first ancestor whose overflow makes it a scroll container, which stops `position: sticky`
 * from pinning the sequence to the viewport. `body` only counts when `html` has an overflow too:
 * otherwise the browser applies body's overflow to the viewport and sticky still works.
 */
function findStickyBlocker(container: Element): { element: Element; property: string; value: string } | null {
  const root = container.ownerDocument.documentElement;
  const rootStyle = getComputedStyle(root);
  // An unset value reads as "" in some environments (jsdom) and "visible" in browsers.
  const clips = (value: string) => value !== "" && value !== "visible";
  const rootClips = clips(rootStyle.overflowX) || clips(rootStyle.overflowY);
  for (let el = container.parentElement; el && el !== root; el = el.parentElement) {
    if (el === container.ownerDocument.body && !rootClips) continue;
    const style = getComputedStyle(el);
    const axes = (["overflow-x", "overflow-y"] as const).map((property) => ({ property, value: style.getPropertyValue(property) }));
    // A hidden axis makes the other compute to auto, so report the hidden one: that is what was written.
    const blocking = axes.find((axis) => axis.value === "hidden") ?? axes.find((axis) => SCROLL_CONTAINER.has(axis.value));
    if (blocking) return { element: el, ...blocking };
  }
  return null;
}

/**
 * Scroll-scrubbed image sequence painted on a canvas.
 * Nothing is downloaded until the container gets close to the viewport, and only the
 * frame set that matches the current viewport is fetched.
 */
export class ScrollSequence {
  private readonly options: Required<Pick<ScrollSequenceOptions, "concurrency" | "preloadMargin">> &
    ScrollSequenceOptions;
  private readonly ctx: CanvasRenderingContext2D | null;
  private set: FrameSet;
  /** The sharper set for the frame on screen once the sequence rests, when there is one. */
  private rest: FrameSet | undefined;
  private restTimer: ReturnType<typeof setTimeout> | undefined;
  /** This stop's picture at rest: waiting, downloading, shown or failed. */
  private resting: AbortController | null = null;
  /** This stop already had its picture at rest: it is on the canvas, or it failed. */
  private restDone = false;
  /** The sequence is where the scroll is: it stopped easing. */
  private settled = false;
  /** The sequence has moved with the scroll at least once. */
  private stirred = false;
  /** The section is out of the preload margin. */
  private away = false;
  /** Light sets are used, decided once at construction. */
  private readonly light: boolean;
  /** Downloaded, still compressed. */
  private frames: (HTMLImageElement | Blob | null)[] = [];
  /** Compressed bytes of each downloaded frame; 0 when unknown. */
  private sizes: number[] = [];
  /** Sum and count of every known size, to estimate the unknown ones. */
  private knownBytes = 0;
  private knownCount = 0;
  private offThread = false;
  private queue: number[] = [];
  private coarse = new Set<number>();
  /** The downloads in progress. */
  private requested = new Map<number, AbortController>();
  private failed = new Set<number>();
  private decoded = new Map<number, Frame>();
  private decoding = new Set<number>();
  /** Frames the decode window last asked for, even far ones (sparse). */
  private wanted = new Set<number>();
  private decodeCost = FIRST_DECODE_COST;
  private fetchCost = 0;
  private generation = 0;
  private observer: IntersectionObserver | null = null;
  private rafId = 0;
  private drawnIndex = -1;
  /** Where the sequence is (0..1), easing towards the scroll. null until the first render. */
  private position: number | null = null;
  private renderedAt = 0;
  /** Frames the target last moved. */
  private moved = 0;
  private target = 0;
  private direction = 1;
  /** Frames per millisecond. */
  private velocity = 0;
  /** Frames past `target` stay off screen until it is drawn, even at rest. */
  private approaching = false;
  /** The frame of the scroll itself, which the engine eases towards, and its speed (frames per millisecond). */
  private scrollTarget = 0;
  private scrollVelocity = 0;
  /** Frames the scroll itself last moved. */
  private scrollMoved = 0;
  private trimmedAt = 0;
  /** Stops spanning the page; set while fullWidth is on. */
  private unspan: (() => void) | null = null;
  /** Gives the page its bounce back; set while the manifest's blockOverscroll is on. */
  private unblock: (() => void) | null = null;
  private ready = false;
  private destroyed = false;
  /** The section has been near the viewport at least once, so frames are wanted. */
  private near = false;
  private retries = 0;
  /** Where a short sequence stood when its downloads were planned; null if unbounded. */
  private startedAt: number | null = null;
  /** The scroll has moved from `startedAt`, so a short sequence downloads every frame. */
  private scrolled = false;
  /** Near long enough to download every REFINED_STRIDE-th frame. */
  private refined = false;
  private refineTimer: ReturnType<typeof setTimeout> | undefined;
  /** A short sequence is out of the preload margin: no download starts. */
  private paused = false;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  /** Failed downloads since the last one that worked or the last retry. */
  private failures = 0;
  /** Just back online, and nothing downloaded since. */
  private reconnected = false;
  /** The tab was hidden or shown and no render has read where the scroll is since: no download starts. */
  private returning = false;
  /** Back to the tab or online: the next download is the frame where the scroll is then, when missing. */
  private scrollFirst = false;

  constructor(options: ScrollSequenceOptions) {
    // `??`, so that a wrapper passing undefined gets the default.
    this.options = {
      ...options,
      concurrency: options.concurrency ?? 6,
      preloadMargin: options.preloadMargin ?? "100% 0px",
    };
    this.ctx = options.canvas.getContext("2d");
    const mode = options.lightSets;
    this.light =
      mode === "always" ||
      (mode !== "never" && isSlowConnection((navigator as Navigator & { connection?: object }).connection));
    [this.set, this.rest] = this.pickSets();
    this.applyCanvasSize(this.set);
    this.offThread = decodesOffThread(frameUrl(options.manifest, this.set, 0, options.baseUrl));
  }

  /** Starts observing. Returns `this` for chaining. Idempotent. No frames under reduced motion / Save-Data. */
  start(): this {
    if (this.observer || this.destroyed) return this;
    // Also with only the poster (reduced motion, Save-Data).
    if (this.options.fullWidth !== false && typeof window !== "undefined") this.unspan = spanPage(this.options.container);
    if (this.options.manifest.blockOverscroll) this.unblock ??= blockOverscroll();
    if (prefersStaticMedia()) return this;
    const blocker = findStickyBlocker(this.options.container);
    if (blocker) {
      const { element, property, value } = blocker;
      const name = describeElement(element);
      console.warn(
        value === "hidden"
          ? `scrollframe: ${name} has "${property}: hidden", so the sequence cannot stay pinned while scrolling. ` +
              `Use "${property}: clip" instead: it hides the overflow the same way without creating a scroll container.`
          : `scrollframe: ${name} scrolls its own content ("${property}: ${value}"), but the sequence follows the page scroll. ` +
              "Place the sequence outside that scrolling container.",
      );
    }
    const { frameCount } = this.options.manifest;
    // 61–300 frames: refined progressively and paused out of the preload margin.
    const adaptive = frameCount > COARSE_FRAMES && frameCount <= EAGER_FRAMES;
    this.observer = new IntersectionObserver(
      (entries) => {
        // The latest entry is where the section is now.
        this.away = !entries[entries.length - 1]!.isIntersecting;
        if (this.away) this.holdRest();
        if (adaptive) {
          this.paused = this.away;
          if (this.away) return this.pause();
          this.scheduleRefinement();
          if (this.near && this.failed.size > 0 && this.requested.size === 0) this.scheduleRetry();
        }
        if (entries.some((entry) => entry.isIntersecting)) {
          if (!this.near) this.planDownloads();
          this.near = true;
          this.pump();
        }
      },
      { rootMargin: this.options.preloadMargin },
    );
    this.observer.observe(this.options.container);
    window.addEventListener("scroll", this.schedule, { passive: true });
    window.addEventListener("resize", this.handleResize, { passive: true });
    window.addEventListener("online", this.handleOnline);
    this.options.container.ownerDocument.addEventListener("visibilitychange", this.handleVisibility);
    this.schedule();
    return this;
  }

  destroy(): void {
    this.destroyed = true;
    this.generation++;
    this.stopRefinement();
    this.dropRest();
    this.observer?.disconnect();
    window.removeEventListener("scroll", this.schedule);
    window.removeEventListener("resize", this.handleResize);
    window.removeEventListener("online", this.handleOnline);
    this.options.container.ownerDocument.removeEventListener("visibilitychange", this.handleVisibility);
    this.cancelRetry();
    cancelAnimationFrame(this.rafId);
    this.releaseFrames();
    this.unspan?.();
    this.unspan = null;
    this.unblock?.();
    this.unblock = null;
  }

  get progress(): number {
    const rect = this.options.container.getBoundingClientRect();
    return progressFromRect(rect.top, rect.height, window.innerHeight);
  }

  /** A pending retry is given back, so time out of the margin does not spend the backoff. */
  private pause(): void {
    this.stopRefinement();
    if (this.retryTimer === undefined) return;
    this.cancelRetry();
    this.retries--;
  }

  private scheduleRefinement(): void {
    if (this.refined || this.scrolled || this.refineTimer !== undefined || this.destroyed) return;
    this.refineTimer = setTimeout(() => {
      this.refineTimer = undefined;
      if (this.destroyed || this.paused || this.scrolled) return;
      this.refined = true;
      this.replan();
    }, REFINE_AFTER_MS);
  }

  private stopRefinement(): void {
    clearTimeout(this.refineTimer);
    this.refineTimer = undefined;
  }

  /** The set to move with and, if there is a sharper one to stop on, that one. */
  private pickSets(): [FrameSet, FrameSet?] {
    const { manifest } = this.options;
    const best = selectFrameSet(manifest, window.innerWidth, window.innerHeight, window.devicePixelRatio);
    const set = lightVariant(manifest, best, this.light);
    if (set !== best) return [set, best];
    const full = manifest.sets.filter((s) => !s.maxAspectRatio);
    // Without crops, sets are picked by viewport width (--widths): one for everything.
    if (best.width <= WIDE || best.maxAspectRatio || full.length === manifest.sets.length) return [best];
    // Sets come from the smallest to the largest screen, so the last narrower one is the next.
    const next = full.filter((s) => s.width < best.width).pop();
    return next ? [next, best] : [best];
  }

  private applyCanvasSize(set: FrameSet): void {
    this.options.canvas.width = set.width;
    this.options.canvas.height = set.height;
  }

  /** No download starts: the tab is hidden, or was and no render has read where the scroll is since. */
  private get asleep(): boolean {
    return this.returning || this.options.container.ownerDocument.visibilityState === "hidden";
  }

  /** Forgets this stop: no timer, no download, and the next draw goes back to the set to move with. */
  private dropRest(): void {
    clearTimeout(this.restTimer);
    this.resting?.abort();
    this.resting = null;
    this.restDone = false;
  }

  /** Cancels the picture at rest, unless this stop already had it. */
  private holdRest(): void {
    if (!this.restDone) this.dropRest();
  }

  /**
   * Once the sequence has been still for REST_MS, shows the frame on screen in full quality: one picture,
   * drawn once and let go, so only the canvas keeps it. A failure waits for the next stop.
   */
  private restSoon(): void {
    const { rest, target } = this;
    if (!rest || this.resting || !this.settled || this.drawnIndex !== target || this.away || this.asleep) return;
    // Until the visitor scrolls, the other frames go first.
    if (!this.stirred && this.requested.size) return;
    const resting = new AbortController();
    const { signal } = resting;
    this.resting = resting;
    // False after a scroll not rendered yet: its render starts again.
    const still = () => this.position === this.progress;
    const end = (frame?: Frame): void => {
      // Safari cannot cancel an <img>: a late one is ignored.
      if (!signal.aborted) {
        this.restDone = true;
        if (frame && still()) this.paint(frame, rest);
      }
      release(frame);
    };
    this.restTimer = setTimeout(() => {
      if (!still() || navigator.onLine === false || prefersStaticMedia()) return this.dropRest();
      const url = frameUrl(this.options.manifest, rest, target, this.options.baseUrl);
      (this.offThread ? fetchFrame(url, signal).then((blob) => createImageBitmap(blob)) : loadFrame(url, signal))
        .catch(() => undefined)
        .then(end);
    }, REST_MS);
  }

  /** The canvas takes the size of the set only with a picture to draw: setting it empties the canvas. */
  private paint(frame: Frame, set: FrameSet): void {
    if (this.options.canvas.width !== set.width) this.applyCanvasSize(set);
    this.ctx!.drawImage(frame, 0, 0, set.width, set.height);
  }

  private releaseFrames(): void {
    this.frames = [];
    this.sizes = [];
    this.knownBytes = 0;
    this.knownCount = 0;
    this.queue = [];
    for (const download of this.requested.values()) download.abort();
    this.requested.clear();
    this.failed.clear();
    this.decoded.forEach(release);
    this.decoded.clear();
    this.decoding.clear();
    this.wanted.clear();
  }

  /** How many decoded frames fit the memory budget of this device and frame set. */
  private get decodeLimit(): number {
    const frameBytes = this.set.width * this.set.height * 4;
    return clamp(Math.floor((DECODED_BYTES * memoryCapacity()) / frameBytes), MIN_DECODED, MAX_DECODED);
  }

  private readonly schedule = (): void => {
    if (this.rafId || this.destroyed) return;
    this.rafId = requestAnimationFrame((now) => {
      this.rafId = 0;
      this.render(now);
    });
  };

  private readonly handleResize = (): void => {
    const [next, rest] = this.pickSets();
    if (rest !== this.rest) this.dropRest();
    this.holdRest();
    this.rest = rest;
    if (next.name !== this.set.name) {
      this.generation++;
      this.releaseFrames();
      this.set = next;
      this.drawnIndex = -1;
      this.approaching = false;
      this.retries = 0;
      this.cancelRetry();
      this.applyCanvasSize(this.set);
      this.replan();
    }
    this.schedule();
  };

  private readonly handleVisibility = (): void => {
    this.returning = true;
    this.holdRest();
    this.schedule();
  };

  private readonly handleOnline = (): void => {
    // Before the section was near, nothing failed and no retry is pending: replanning does nothing.
    this.cancelRetry();
    this.retries = 0;
    this.reconnected = true;
    this.retryFailed();
  };

  /** One retry at a time, though a long sequence keeps starting downloads. */
  private scheduleRetry(): void {
    const delay = RETRY_DELAYS_MS[this.retries];
    if (delay === undefined || this.destroyed || this.paused || this.retryTimer !== undefined) return;
    this.retries++;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      this.retryFailed();
    }, delay);
  }

  private cancelRetry(): void {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  /** Only what is still missing, in the order it was first wanted. */
  private retryFailed(): void {
    this.scrollFirst = this.near;
    this.failed.clear();
    this.failures = 0;
    this.replan();
  }

  private replan(): void {
    if (this.near) {
      this.planDownloads();
      this.pump();
    }
  }

  private render(now: number): void {
    const scrolled = this.progress;
    const { manifest, container, onProgress, smoothing } = this.options;
    const elapsed = now > this.renderedAt ? Math.min(now - this.renderedAt, 100) : 1000 / 60;
    this.renderedAt = now;
    const before = this.position;
    if (this.position === null || (smoothing as number) <= 0) {
      this.position = scrolled; // also a page restored halfway down: nothing to ease from
    } else {
      // Unset (or undefined from a wrapper): 80 ms, shorter the more frames behind, at least 32.
      const gap = ((scrolled - this.position) * manifest.frameCount) / 12;
      const tau = smoothing ?? Math.max(32, 80 / (1 + gap * gap));
      this.position += (scrolled - this.position) * (1 - Math.exp(-elapsed / tau));
      if (Math.abs(scrolled - this.position) < 0.25 / manifest.frameCount) this.position = scrolled;
    }
    this.settled = this.position === scrolled;
    if (this.position !== before) {
      this.dropRest();
      // null only the first time, which is no scroll.
      this.stirred = before !== null;
    }

    const target = frameIndexFromProgress(this.position, manifest.frameCount);
    const moved = target - this.target;
    this.moved = moved;
    if (moved) this.direction = Math.sign(moved);
    this.velocity = this.settled ? 0 : this.velocity + (moved / elapsed - this.velocity) * VELOCITY_WEIGHT;
    this.target = target;
    const scrollTarget = frameIndexFromProgress(scrolled, manifest.frameCount);
    this.scrollMoved = scrollTarget - this.scrollTarget;
    this.scrollVelocity = this.settled
      ? 0
      : this.scrollVelocity + (this.scrollMoved / elapsed - this.scrollVelocity) * VELOCITY_WEIGHT;
    this.scrollTarget = scrollTarget;
    // The scroll may have gone anywhere while the tab was hidden, with no render to follow it.
    if (this.returning) {
      this.returning = false;
      this.scrollFirst = this.near;
    }
    if (this.startedAt !== null && !this.scrolled && target !== this.startedAt) {
      this.scrolled = true;
      this.stopRefinement();
      this.planDownloads();
    }
    container.style.setProperty(PROGRESS_CSS_VAR, this.position.toFixed(4));
    onProgress?.(this.position, target);

    this.draw();
    this.pump();
    if (!this.settled) this.schedule();
  }

  private draw(): void {
    // From a frame on screen until the engine's frame is drawn, or it failed and a neighbour has to stand in for it.
    if (this.velocity) this.approaching = this.drawnIndex >= 0;
    else if (this.drawnIndex === this.target || this.failed.has(this.target)) this.approaching = false;
    let index = -1;
    let distance = Infinity;
    for (const candidate of this.decoded.keys()) {
      // On the way, one past the engine's frame would be gone back over once nearer ones decode.
      if (this.approaching && (candidate - this.target) * this.direction > 0) continue;
      const away = Math.abs(candidate - this.target);
      // A tie goes to the earlier frame, as in `nearestLoaded`.
      if (away < distance || (away === distance && candidate < index)) {
        index = candidate;
        distance = away;
      }
    }
    // After the picture at rest, moving draws again, also the same frame, at the size of its set.
    const same = index === this.drawnIndex && (this.restDone || this.options.canvas.width === this.set.width);
    if (index === -1 || same || !this.ctx) return;
    this.paint(this.decoded.get(index)!, this.set);
    this.drawnIndex = index;
    if (!this.ready) {
      this.ready = true;
      this.options.onReady?.();
    }
  }

  private pump(): void {
    if (!this.near || this.destroyed || this.paused) return;
    this.download();
    this.decodeWindow();
    this.trimDownloads();
    this.restSoon();
  }

  /**
   * Every frame, coarse to fine (short: every 4th or 2nd, the last and where it stands until the scroll
   * moves); long: a coarse pass, the rest as the scroll gets near.
   */
  private planDownloads(): void {
    const { frameCount } = this.options.manifest;
    let order: number[];
    if (frameCount <= EAGER_FRAMES) {
      order = coarseToFineOrder(frameCount);
      if (frameCount > COARSE_FRAMES) {
        this.coarse = new Set(order.filter((i) => i % COVERAGE_STRIDE === 0 || i === frameCount - 1));
        this.startedAt ??= frameIndexFromProgress(this.progress, frameCount);
        const at = this.startedAt;
        if (!this.scrolled) {
          const stride = this.refined ? REFINED_STRIDE : STARTUP_STRIDE;
          order = order.filter((i) => i % stride === 0 || i === frameCount - 1 || i === at);
        }
      }
    } else {
      const step = Math.ceil(frameCount / COARSE_FRAMES);
      order = [];
      for (let i = 0; i < frameCount; i += step) order.push(i);
      if (order[order.length - 1] !== frameCount - 1) order.push(frameCount - 1);
      this.coarse = new Set(order);
    }
    if (this.frames.length !== frameCount) this.frames = new Array(frameCount).fill(null);
    this.queue = order.filter((index) => !this.has(index));
  }

  private has(index: number): boolean {
    return this.frames[index] != null || this.requested.has(index);
  }

  private nextDownload(): number | undefined {
    const { frameCount } = this.options.manifest;
    const missing = (i: number) => i >= 0 && i < frameCount && !this.has(i) && !this.failed.has(i);
    // The missing frame nearest `from` (ahead first), up to `ahead` frames ahead and `behind` behind. With
    // a `reach`, the nearest with no other frame within it, or else the furthest from one.
    const near = (ahead: number, behind: number, from = this.target, reach = 1): number | undefined => {
      let index: number | undefined;
      // Until one has as much room as it can.
      for (let offset = 0, room = 0; offset <= ahead && room < reach; offset++) {
        for (const i of [from + offset * this.direction, offset <= behind ? from - offset * this.direction : -1]) {
          if (!missing(i)) continue;
          let free = 1;
          while (free < reach && !this.has(i + free) && !this.has(i - free)) free++;
          if (free > room) [index, room] = [i, free];
        }
      }
      return index;
    };
    // Once, on return to the tab or online: where the scroll is, before the rest of the order.
    const scrollFirst = this.scrollFirst;
    this.scrollFirst = false;
    if (scrollFirst && missing(this.scrollTarget)) return this.scrollTarget;
    // Without connection every frame would fail: after a few in a row, only the one to show, until the next
    // retry. With a service worker it may load, and then the rest go on.
    if (this.failures >= OFFLINE_FAILURES && navigator.onLine === false) {
      return missing(this.target) ? this.target : undefined;
    }
    // What the scroll already fetched is skipped.
    while (this.queue.length > 0 && !missing(this.queue[0]!)) this.queue.shift();
    // Even coverage comes first (every 4th frame of a short sequence, the coarse pass of a long one), so
    // the ends and a quick reversal find a frame nearby; then where the scroll goes.
    const head = this.queue[0];
    if (head === undefined || (head % STARTUP_STRIDE && !this.coarse.has(head))) {
      const { direction, fetchCost: cost } = this;
      const speed = Math.abs(this.velocity);
      // Above one frame per delivered download, aim past the predicted arrival
      // position and space requests out. Leave the initial coverage pass intact.
      const outpaced = Math.min((speed * cost) / this.options.concurrency, MAX_STRIDE);
      // Frames ahead of the engine: where it would be when the downloads arrive, but no further than the
      // scroll gets by then. After a jump the scroll stops at once while the engine still eases fast, so
      // that is where the scroll rests: searched on both sides like at rest, spaced no wider than the
      // distance left to it.
      const reachable = (Math.round(this.scrollTarget + this.scrollVelocity * cost) - this.target) * direction;
      const predicted = Math.round(this.velocity * cost) * direction;
      const arrival = Math.min(predicted, reachable);
      const index =
        outpaced > 1 && this.scrollMoved
          ? near(
              NEAR_AHEAD,
              arrival < predicted ? NEAR_BEHIND : 0,
              this.target + arrival * direction,
              Math.min(outpaced / 2, Math.max(reachable, 1)),
            )
          : this.scrolled && speed < NEAR_SPEED
            ? near(STARTUP_AHEAD, STARTUP_BEHIND)
            : undefined;
      if (index !== undefined) return index;
    }
    // A long sequence, once its coarse pass is asked for: around the position.
    return this.queue.length > 0 || frameCount <= EAGER_FRAMES ? this.queue.shift() : near(NEAR_AHEAD, NEAR_BEHIND);
  }

  /**
   * In a hidden tab no download starts; those in flight finish. On return, the next render starts them
   * from where the scroll is then.
   */
  private download(): void {
    if (this.asleep) return;
    while (this.requested.size < this.options.concurrency) {
      const index = this.nextDownload();
      if (index === undefined) return;
      if (!this.stirred) this.holdRest();
      const generation = this.generation;
      const startedAt = performance.now();
      const finish = (frame: HTMLImageElement | Blob | null): void => {
        if (generation !== this.generation) return;
        this.requested.delete(index);
        if (frame) {
          this.failures = 0;
          this.reconnected = false;
          // Milliseconds a download takes, averaged from 0: a link counts as slow only once measured.
          this.fetchCost += (performance.now() - startedAt - this.fetchCost) * COST_WEIGHT;
          this.frames[index] = frame;
          const bytes = compressedBytes(frame);
          this.sizes[index] = bytes;
          if (bytes) {
            this.knownBytes += bytes;
            this.knownCount++;
          }
          // A download that works after the retries ran out means the server is back: the
          // budget starts again, so what failed during an outage is not left as a hole.
          if (this.failed.size > 0 && this.retries >= RETRY_DELAYS_MS.length && this.retryTimer === undefined) {
            this.retries = 0;
            this.scheduleRetry();
          }
        } else {
          this.failures++;
          this.failed.add(index); // a neighbour is painted meanwhile; retried below
          if (this.approaching && index === this.target) this.schedule();
        }
        this.pump();
        // The first downloads once back online may still fail: they do not wait for the others to be retried.
        if (this.requested.size > 0 && !this.reconnected) return;
        if (this.failed.size > 0) this.scheduleRetry();
        else this.retries = 0;
      };
      const url = frameUrl(this.options.manifest, this.set, index, this.options.baseUrl);
      const download = new AbortController();
      const { signal } = download;
      this.requested.set(index, download);
      if (this.offThread) {
        fetchFrame(url, signal).then(finish, () => finish(null));
      } else {
        const image = new Image();
        signal.onabort = () => {
          image.src = ""; // drops the request
        };
        image.onload = () => finish(image);
        image.onerror = () => finish(null);
        image.decoding = "async";
        image.src = url;
      }
    }
  }

  private decodeWindow(): void {
    // Sizes are assigned only on successful downloads, even when the size is unknown.
    if (!this.sizes.length) return;
    const { frameCount } = this.options.manifest;
    // When the scroll outruns decoding, aim where it will be and skip frames on the way.
    const speed = Math.abs(this.velocity);
    let stride = 1;
    while (stride < MAX_STRIDE && speed * this.decodeCost > DECODE_SLOTS * STRIDE_HEADROOM * stride) stride *= 2;
    let head = this.target + this.velocity * this.decodeCost;
    // When the scroll moves past what the slots reach before the next render (so decoding beats it), aim them there.
    if (speed && Math.abs(this.moved) > speed * this.decodeCost + (DECODE_SLOTS - 1) * stride) {
      head = this.target + this.moved - this.direction;
      stride = 1;
    }
    const base = stride === 1 ? Math.round(head) : Math.round(head / stride) * stride;
    // The window, with the frame on screen, fits the limit, so nothing it asks for is evicted.
    const limit = this.decodeLimit;
    const behind = Math.min(DECODE_BEHIND, Math.floor((limit - 1) / REVERSAL_SHARE));
    const ahead = Math.min(limit - 1 - behind, DECODE_AHEAD, IDLE_AHEAD + Math.ceil(speed * LOOKAHEAD_MS));
    // While moving, the engine's frame comes first when it is not on screen, counted in the ahead ones.
    const wanted = speed && this.drawnIndex !== this.target ? [this.target] : [];
    for (let k = 0; wanted.length < ahead; k++) wanted.push(base + k * stride * this.direction);
    for (let k = 1; k <= behind; k++) wanted.push(this.target - k * this.direction);

    const available = (i: number) => this.frames[i] != null;
    this.wanted.clear();
    for (const [order, raw] of wanted.entries()) {
      // The first one always has a frame to show, even past either end of the sequence.
      if (order > 0 && (raw < 0 || raw >= frameCount)) continue;
      const index = nearestLoaded(clamp(raw, 0, frameCount - 1), frameCount, available);
      if (index === -1) break;
      this.wanted.add(index);
      if (!this.decoded.has(index) && !this.decoding.has(index) && this.decoding.size < DECODE_SLOTS) this.decode(index);
    }
  }

  /**
   * With <img>, a second element of the same url (from memory): dropping it frees the pixels and keeps
   * the compressed frame. In Chromium, an ImageBitmap of the Blob, closed when it leaves the window.
   */
  private decode(index: number): void {
    this.decoding.add(index);
    const generation = this.generation;
    const startedAt = performance.now();
    const source = this.frames[index]!;
    (this.offThread ? createImageBitmap(source as Blob) : loadFrame((source as HTMLImageElement).src)).then(
      (frame) => {
        if (generation !== this.generation) return release(frame);
        this.decoding.delete(index);
        this.decodeCost += (Math.min(performance.now() - startedAt, MAX_DECODE_COST) - this.decodeCost) * COST_WEIGHT;
        this.decoded.set(index, frame);
        this.trimDecoded();
        this.schedule();
      },
      () => {
        if (generation !== this.generation) return;
        this.decoding.delete(index);
        // Downloaded again and retried like a failed download, within the same budget, so a
        // passing failure (memory pressure, an evicted cache entry) leaves no hole.
        if (this.frames[index]) this.forget(index);
        this.failed.add(index);
        if (this.requested.size === 0) this.scheduleRetry();
        this.schedule();
      },
    );
  }

  /** Down to the limit, furthest first; never the frame on screen or one the window asks for. */
  private trimDecoded(): void {
    const limit = this.decodeLimit;
    const head = this.target + this.velocity * this.decodeCost;
    while (this.decoded.size > limit) {
      let furthest = -1;
      for (const index of this.decoded.keys()) {
        if (index === this.drawnIndex || this.wanted.has(index)) continue;
        if (furthest === -1 || Math.abs(index - head) > Math.abs(furthest - head)) furthest = index;
      }
      if (furthest === -1) return;
      release(this.decoded.get(furthest)!);
      this.decoded.delete(furthest);
    }
  }

  private forget(index: number): void {
    this.frames[index] = null;
    this.sizes[index] = 0;
  }

  /**
   * Keeps the coarse pass, frames within KEEP_DOWNLOADED and what the window uses; of the rest, the
   * nearest within DOWNLOADED_BYTES, an unknown size counting as the known average.
   */
  private trimDownloads(): void {
    if (this.frames.length <= EAGER_FRAMES || Math.abs(this.target - this.trimmedAt) < NEAR_BEHIND) return;
    this.trimmedAt = this.target;
    const further: number[] = [];
    this.frames.forEach((frame, index) => {
      if (!frame || this.coarse.has(index) || this.wanted.has(index) || this.decoding.has(index)) return;
      if (Math.abs(index - this.target) > KEEP_DOWNLOADED) further.push(index);
    });
    const average = this.knownCount > 0 ? this.knownBytes / this.knownCount : 0;
    let budget = DOWNLOADED_BYTES * memoryCapacity();
    further.sort((a, b) => Math.abs(a - this.target) - Math.abs(b - this.target));
    for (const index of further) {
      budget -= this.sizes[index] || average;
      if (average === 0 || budget < 0) this.forget(index);
    }
  }
}

const fetchFrame = (url: string, signal: AbortSignal): Promise<Blob> =>
  // The reason of a failure is never read.
  fetch(url, { signal }).then((response) => (response.ok ? response.blob() : Promise.reject()));

/**
 * Plain <img> and decode(), not ImageBitmap: that dropped frames in WebKit and Firefox, and needs
 * CORS when the frames are on another origin.
 */
async function loadFrame(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  const image = new Image();
  if (signal) {
    signal.onabort = () => {
      image.src = ""; // drops the request
    };
  }
  image.decoding = "async";
  image.src = url;
  await image.decode();
  return image;
}
