// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captionStyles, trackCaptions } from "../src/index.js";

const VIEWPORT = 1000;
let reducedMotion = false;
let progress = 0;
let frames: (() => void)[] = [];
let container: HTMLElement;
let layoutReads = 0;
let stops: (() => void)[] = [];

const runFrames = () => {
  for (const frame of frames.splice(0)) frame();
};
/** Mutation observers report in a microtask, and the update they ask for waits for a frame. */
const settle = async () => {
  await Promise.resolve();
  runFrames();
};
const scrollTo = (value: number) => {
  progress = value;
  window.dispatchEvent(new Event("scroll"));
  runFrames();
};
const track = () => {
  const stop = trackCaptions(container);
  stops.push(stop);
  return stop;
};
function caption(from?: string, to?: string, html = "text"): HTMLElement {
  const el = document.createElement("p");
  if (from !== undefined) el.setAttribute("data-sf-from", from);
  if (to !== undefined) el.setAttribute("data-sf-to", to);
  el.innerHTML = html;
  container.append(el);
  return el;
}
/** Opacity at each scroll position. */
const opacities = (el: HTMLElement, positions: number[]) =>
  positions.map((position) => {
    scrollTo(position);
    return Number(el.style.opacity);
  });

beforeEach(() => {
  reducedMotion = false;
  progress = 0;
  frames = [];
  layoutReads = 0;
  vi.stubGlobal("innerHeight", VIEWPORT);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") && reducedMotion }));
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames[id - 1] = () => {};
  });
  container = document.createElement("div");
  // 3 viewports tall: 2000 px of scroll.
  container.getBoundingClientRect = () => {
    layoutReads++;
    return { top: -progress * 2 * VIEWPORT, height: 3 * VIEWPORT } as DOMRect;
  };
  document.body.append(container);
});

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("trackCaptions ranges", () => {
  it("shows a caption between its percentages, with the fades inside the range", () => {
    const el = caption("20%", "50%");
    track();
    expect(opacities(el, [0, 0.2, 0.22, 0.24, 0.35, 0.46, 0.48, 0.5, 1])).toEqual([0, 0, 0.5, 1, 1, 1, 0.5, 0, 0]);
  });

  it("takes 0-1 values like percentages", () => {
    const el = caption(".2", "0.5");
    track();
    expect(opacities(el, [0.2, 0.22, 0.35, 0.48, 0.5])).toEqual([0, 0.5, 1, 0.5, 0]);
  });

  it("runs from the start or to the end when an edge is missing, without a fade there", () => {
    const until = caption(undefined, "50%");
    const since = caption("50%");
    track();
    expect(opacities(until, [0, 0.01, 0.48, 0.5])).toEqual([1, 1, 0.5, 0]);
    expect(opacities(since, [0.5, 0.52, 0.99, 1])).toEqual([0, 0.5, 1, 1]);
  });

  it.each([["", ""], ["abc", "%"], ["20px", "."]])("treats unparsable values (%j, %j) as missing", (from, to) => {
    const el = caption(from, to);
    track();
    expect(opacities(el, [0, 0.5, 1])).toEqual([1, 1, 1]);
  });

  it("clamps values to the scroll", () => {
    const el = caption("-20%", "140%");
    track();
    expect(opacities(el, [0, 0.5, 1])).toEqual([1, 1, 1]);
  });

  it.each([["60%", "40%"], ["50%", "50%"], ["100%", undefined]])("never shows an empty range (%s to %s)", (from, to) => {
    const el = caption(from, to);
    track();
    expect(opacities(el, [0, 0.4, 0.5, 0.6, 1])).toEqual([0, 0, 0, 0, 0]);
    reducedMotion = true;
    expect(opacities(el, [0, 0.4, 0.5, 0.6, 1])).toEqual([0, 0, 0, 0, 0]);
  });

  it("caps each fade at half of a short range", () => {
    const el = caption("50%", "54%");
    track();
    expect(opacities(el, [0.5, 0.51, 0.52, 0.53, 0.54])).toEqual([0, 0.5, 1, 0.5, 0]);
  });

  it("never shows two captions that share an edge at once", () => {
    const first = caption("20%", "50%");
    const second = caption("50%", "80%");
    track();
    for (const reduce of [false, true]) {
      reducedMotion = reduce;
      for (let position = 0.4; position < 0.6; position += 0.005) {
        scrollTo(position);
        expect(Math.min(Number(first.style.opacity), Number(second.style.opacity))).toBe(0);
      }
    }
  });

  it("switches without fades under reduced motion, also when it is turned on later", () => {
    const el = caption("20%", "50%");
    const last = caption("50%", "100%");
    track();
    expect(opacities(el, [0.22])).toEqual([0.5]);
    reducedMotion = true;
    expect(opacities(el, [0.19, 0.2, 0.22, 0.49, 0.5])).toEqual([0, 1, 1, 1, 0]);
    expect(opacities(last, [0.49, 0.5, 1])).toEqual([0, 1, 1]);
  });
});

describe("trackCaptions interaction", () => {
  it("takes no clicks while hidden, and keeps the text accessible", () => {
    const el = caption("20%", "50%");
    track();
    expect(el.style.pointerEvents).toBe("none");
    expect(el.style.visibility).toBe("");
    expect(el.hidden || el.hasAttribute("inert") || el.hasAttribute("aria-hidden")).toBe(false);
    scrollTo(0.22);
    expect(el.style.pointerEvents).toBe("");
  });

  it("gives back the pointer-events the page wrote inline", () => {
    const el = caption("20%", "50%");
    el.style.pointerEvents = "auto";
    track();
    expect(el.style.pointerEvents).toBe("none");
    scrollTo(0.3);
    expect(el.style.pointerEvents).toBe("auto");
  });

  it("shows the caption that has the focus, and only while it has it", () => {
    const el = caption("20%", "50%", '<a href="#x">link</a>');
    const other = caption("60%");
    track();
    const link = el.querySelector("a")!;
    link.focus();
    runFrames();
    expect([el.style.opacity, el.style.pointerEvents, other.style.opacity]).toEqual(["1", "", "0"]);
    link.blur();
    runFrames();
    expect([el.style.opacity, el.style.pointerEvents]).toEqual(["0", "none"]);
  });
});

describe("trackCaptions updates", () => {
  it("updates at once, then at most once per frame, on scroll and resize", () => {
    const el = caption("20%", "50%");
    scrollTo(0.3);
    track();
    expect(el.style.opacity).toBe("1");
    expect(layoutReads).toBe(1);
    progress = 0;
    window.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("resize"));
    expect(frames).toHaveLength(1);
    runFrames();
    expect(el.style.opacity).toBe("0");
    window.dispatchEvent(new Event("resize"));
    expect(frames).toHaveLength(1);
  });

  it("picks up captions added, removed or given another range, without a scroll", async () => {
    progress = 0.3;
    track();
    const el = caption("40%");
    await settle();
    expect(el.style.opacity).toBe("0");

    el.setAttribute("data-sf-from", "10%");
    await settle();
    expect(el.style.opacity).toBe("1");

    el.setAttribute("data-sf-to", "20%");
    await settle();
    expect([el.style.opacity, el.style.pointerEvents]).toEqual(["0", "none"]);

    el.remove();
    await settle();
    expect([el.style.opacity, el.style.pointerEvents]).toEqual(["", ""]);
  });

  it("does not react to the styles it writes", async () => {
    caption("40%");
    track();
    await Promise.resolve();
    expect(frames).toHaveLength(0);
  });

  it("clears only what it wrote when a caption loses its attributes", async () => {
    const el = caption("40%", "60%");
    el.style.color = "red";
    track();
    el.removeAttribute("data-sf-from");
    el.removeAttribute("data-sf-to");
    await settle();
    expect(el.getAttribute("style")).toBe("color: red;");
  });

  it("stops: no listener, observer or pending update left, and inline styles as they were", async () => {
    const el = caption("40%");
    const styled = caption("40%");
    styled.style.cssText = "opacity: 0.9; pointer-events: auto;";
    const stop = track();
    window.dispatchEvent(new Event("scroll"));
    stop();
    runFrames();
    expect([el.style.opacity, el.style.pointerEvents]).toEqual(["", ""]);
    expect(styled.getAttribute("style")).toBe("opacity: 0.9; pointer-events: auto;");

    window.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("resize"));
    container.dispatchEvent(new Event("focusin"));
    container.dispatchEvent(new Event("focusout"));
    caption("50%");
    await Promise.resolve();
    expect(frames).toHaveLength(0);
  });

  it("reads no layout and writes nothing without captions", async () => {
    container.innerHTML = "<p>plain</p>";
    const html = container.outerHTML;
    track();
    scrollTo(0.5);
    await settle();
    expect(layoutReads).toBe(0);
    expect(container.outerHTML).toBe(html);
  });

  it("follows a change of the section's height without waiting for a scroll", () => {
    // A reload halfway down: the manifest arrives later and makes the section longer.
    const observed: { target?: Element; resized?: () => void; stopped?: boolean } = {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          observed.resized = callback;
        }
        observe(target: Element) {
          observed.target = target;
        }
        disconnect() {
          observed.stopped = true;
        }
      },
    );
    progress = 0.6;
    const el = caption("50%");
    const stop = track();
    expect(el.style.opacity).toBe("1");
    expect(observed.target).toBe(container);
    progress = 0.3;
    observed.resized?.();
    runFrames();
    expect(el.style.opacity).toBe("0");
    stop();
    expect(observed.stopped).toBe(true);
  });

  it("works without matchMedia and MutationObserver", () => {
    vi.stubGlobal("matchMedia", undefined);
    vi.stubGlobal("MutationObserver", undefined);
    const el = caption("20%", "50%");
    const stop = track();
    expect(opacities(el, [0, 0.3])).toEqual([0, 1]);
    expect(stop).not.toThrow();
  });
});

describe("captionStyles", () => {
  it("hides, only with scripting, captions that do not start at 0", () => {
    const rule = '[data-sf-from]:not([data-sf-from="0"],[data-sf-from="0%"]){opacity:0}}';
    expect(captionStyles()).toBe(`@media (scripting:enabled){${rule}`);
    expect(captionStyles("scroll-sequence ")).toBe(`@media (scripting:enabled){scroll-sequence ${rule}`);
  });
});
