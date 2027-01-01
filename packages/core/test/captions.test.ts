// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captionStyles, trackCaptions } from "../src/internal.js";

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
function caption(from?: string, to?: string, html = "text", effect?: string): HTMLElement {
  const el = document.createElement("p");
  if (effect) el.setAttribute("sf-effect", effect);
  if (from !== undefined) el.setAttribute("sf-from", from);
  if (to !== undefined) el.setAttribute("sf-to", to);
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
const fading = (from?: string, to?: string) => caption(from, to, "text", "fade");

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
    const el = fading("20%", "80%");
    track();
    expect(opacities(el, [0, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1])).toEqual([0, 0, 0.875, 1, 1, 1, 0.5, 0, 0]);
  });

  it("takes 0-1 values like percentages", () => {
    const el = fading(".2", "0.8");
    track();
    expect(opacities(el, [0.2, 0.3, 0.5, 0.7, 0.8])).toEqual([0, 0.875, 1, 0.5, 0]);
  });

  it("reads a number over 1 as a percentage, and one from 0 to 1 as before", () => {
    const at = [0, 0.29, 0.35, 0.45, 0.6, 1];
    const reads = (from: string, to: string) => opacities(fading(from, to), at);
    track();
    const expected = reads("30%", "60%");
    expect(expected.map(Math.ceil)).toEqual([0, 0, 1, 1, 0, 0]);
    expect(reads("30", "60")).toEqual(expected);
    expect(reads("0.3", "0.6")).toEqual(expected);
    expect(opacities(fading("30", "1"), at)).toEqual(opacities(fading("30%", "100%"), at));
    expect(opacities(fading("1"), at)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it.each([["1.5", "1.5%"], ["+30", "30%"], [" 30 ", "30%"], ["150", "100%"], ["1.0", "100%"]])("reads %s as %s", (value, same) => {
    const at = [0, 0.01, 0.02, 0.29, 0.35, 0.6, 1];
    track();
    expect(opacities(fading(value), at)).toEqual(opacities(fading(same), at));
    expect(opacities(fading(undefined, value), at)).toEqual(opacities(fading(undefined, same), at));
  });

  it("runs from the start or to the end when an edge is missing, without a fade there", () => {
    const until = fading(undefined, "50%");
    const since = fading("50%");
    track();
    expect(opacities(until, [0, 0.01, 0.4, 0.5])).toEqual([1, 1, 0.5, 0]);
    expect(opacities(since, [0.5, 0.6, 0.99, 1])).toEqual([0, 0.875, 1, 1]);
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
    const el = fading("50%", "54%");
    track();
    expect(opacities(el, [0.5, 0.51, 0.52, 0.53, 0.54])).toEqual([0, 0.875, 1, 0.5, 0]);
  });

  it("never shows two captions that share an edge at once", () => {
    const first = fading("20%", "50%");
    const second = fading("50%", "80%");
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
    const el = fading("20%", "60%");
    const last = fading("60%", "100%");
    track();
    expect(opacities(el, [0.3])).toEqual([0.875]);
    reducedMotion = true;
    expect(opacities(el, [0.19, 0.2, 0.22, 0.59, 0.6])).toEqual([0, 1, 1, 1, 0]);
    expect(opacities(last, [0.59, 0.6, 1])).toEqual([0, 1, 1]);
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

    el.setAttribute("sf-from", "10%");
    await settle();
    expect(el.style.opacity).toBe("1");

    el.setAttribute("sf-to", "20%");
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
    el.removeAttribute("sf-from");
    el.removeAttribute("sf-to");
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
    const observed: { targets: Element[]; resized?: () => void; stopped?: boolean } = { targets: [] };
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          observed.resized = callback;
        }
        observe(target: Element) {
          observed.targets.push(target);
        }
        unobserve() {}
        disconnect() {
          observed.stopped = true;
        }
      },
    );
    progress = 0.9;
    const el = caption("50%");
    const stop = track();
    expect(el.style.opacity).toBe("1");
    expect(observed.targets).toContain(container);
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

/** The text's place on screen, moved by whatever `translate` it has, as a browser would report it. */
const place = { left: 100, top: 600, width: 200, height: 100 };
let textReads = 0;
let layer: HTMLElement;
const px = (value = "") => Number.parseFloat(value) || 0;
const box = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

/** A text inside a pinned layer: 2000 px of scroll, a 1000 px viewport. */
function placed(effect?: string, html = "text", from = "20%", to = "90%"): HTMLElement {
  const el = caption(from, to, html, effect);
  layer ??= document.createElement("div");
  container.append(layer);
  layer.append(el);
  // Before 0 and after 1 the layer moves with the page.
  const slide = () => (progress < 0 ? -progress : progress > 1 ? 1 - progress : 0) * 2 * VIEWPORT;
  layer.getBoundingClientRect = () => box(0, slide(), 1000, VIEWPORT);
  el.getBoundingClientRect = () => {
    textReads++;
    const [x, y] = el.style.translate.split(" ");
    return box(place.left + px(x), place.top + slide() + px(y), place.width, place.height);
  };
  return el;
}
const looks = (el: HTMLElement, names: string[], positions: number[]) =>
  positions.map((position) => {
    scrollTo(position);
    return names.map((name) => el.style.getPropertyValue(name)).join("|");
  });

describe("trackCaptions effects", () => {
  beforeEach(() => {
    textReads = 0;
    layer = document.createElement("div");
    vi.stubGlobal("innerWidth", 1000);
  });

  // Entering and leaving take 400 px, .2 of the scroll: at .3 halfway in, at .8 halfway out.
  const positions = [0.1, 0.3, 0.5, 0.8, 0.95];
  it.each([
    ["fade", ["opacity", "translate"], ["0|", "0.875|", "1|", "0.5|", "0|"]],
    ["rise", ["opacity", "translate"], ["0|", "0.875|0px 11.25px", "1|", "0.5|0px -22.5px", "0|"]],
    ["slide", ["opacity", "translate"], ["0|", "0.875|-27.5px 0px", "1|", "0.5|55px 0px", "0|"]],
    ["zoom", ["opacity", "scale"], ["0|", "0.875|0.965", "1|", "0.5|1.0875", "0|"]],
    ["blur", ["opacity", "filter"], ["0|", "0.875|blur(2.75px)", "1|", "0.5|blur(5.5px)", "0|"]],
    [
      "reveal",
      ["opacity", "translate", "clip-path"],
      [
        "0||",
        "1|0px calc(0.125 * (100% + .6em))|inset(-.3em -1em calc(0.125 * (100% + .6em) - .3em))",
        "1||",
        "1|0px calc(-0.25 * (100% + .6em))|inset(calc(0.25 * (100% + .6em) - .3em) -1em -.3em)",
        "0||",
      ],
    ],
    // From below the fold (600 + 400), waits at rest, and out through the top (-700).
    ["scroll", ["opacity", "translate"], ["0|", "1|0px 200px", "1|", "1|0px -500px", "0|"]],
  ])("%s: before, halfway in, at rest, halfway out and after, both ways", (effect, names, expected) => {
    const el = placed(effect);
    track();
    expect(looks(el, names, positions)).toEqual(expected);
    expect(looks(el, names, [...positions].reverse())).toEqual([...expected].reverse());
    expect(el.style.transform).toBe("");
  });

  it.each([undefined, "", "nope", "constructor"])("scrolls by default (%j)", (effect) => {
    const el = placed();
    if (effect !== undefined) el.setAttribute("sf-effect", effect);
    track();
    expect(looks(el, ["translate"], [0.3])).toEqual(["0px 200px"]);
  });

  it("takes the effect of the nearest ancestor, up to the sequence and no further", async () => {
    const el = placed();
    document.body.setAttribute("sf-effect", "blur");
    track();
    const at = (position: number) => looks(el, ["opacity", "translate", "scale", "filter"], [position])[0];
    expect(at(0.3)).toBe("1|0px 200px||");
    container.setAttribute("sf-effect", "zoom");
    await settle();
    expect(at(0.3)).toBe("0.875||0.965|");
    layer.setAttribute("sf-effect", "rise");
    await settle();
    expect(at(0.3)).toBe("0.875|0px 11.25px||");
    el.setAttribute("sf-effect", "fade");
    await settle();
    expect(at(0.3)).toBe("0.875|||");
    document.body.removeAttribute("sf-effect");
  });

  it("is at rest at the end of a section without scroll", () => {
    const el = placed("scroll", "text", "50%", "100%");
    container.getBoundingClientRect = () => ({ top: 0, height: VIEWPORT }) as DOMRect;
    track();
    expect(el.getAttribute("style")).toBe("opacity: 1;");
  });

  it("scrolls 1 px per px, from under the viewport to over it", () => {
    const el = placed("scroll");
    track();
    const y = (position: number) => px(looks(el, ["translate"], [position])[0]!.split(" ")[1]);
    expect([y(0.2), y(0.25), y(0.3), y(0.4), y(0.55), y(0.65)]).toEqual([400, 300, 200, 0, 0, -200]);
    expect(place.top + place.height + y(0.8999)).toBeCloseTo(0.2);
  });

  it.each(["scroll", "fade", "rise", "slide", "zoom", "blur", "reveal", "words"])(
    "%s: no entrance from 0 and no exit to 1",
    (effect) => {
      stubWords([[box(110, 610, 50, 40)]]);
      const first = placed(effect, "text", "0%", "50%");
      const last = placed(effect, "text", "50%", "100%");
      track();
      const all = ["opacity", "translate", "scale", "filter", "clip-path", "mask-image"];
      expect(looks(first, all, [0, 0.01])).toEqual(["1|||||", "1|||||"]);
      expect(looks(last, all, [0.99, 1])).toEqual(["1|||||", "1|||||"]);
    },
  );

  it.each(["scroll", "rise", "slide", "zoom", "blur", "reveal", "words"])(
    "%s: only shown or hidden under reduced motion, without measuring",
    (effect) => {
      reducedMotion = true;
      const el = placed(effect);
      track();
      expect(looks(el, ["opacity"], [0.19, 0.2, 0.3, 0.8, 0.9])).toEqual(["0", "1", "1", "1", "0"]);
      expect(el.getAttribute("style")).toBe("opacity: 0; pointer-events: none;");
      expect(textReads).toBe(0);
    },
  );

  it("shows a focused text at rest and complete", () => {
    const el = placed("rise", '<a href="#x">link</a>');
    track();
    scrollTo(0.22);
    expect(el.style.translate).not.toBe("");
    el.querySelector("a")!.focus();
    runFrames();
    expect(el.getAttribute("style")).toBe("opacity: 1;");
  });

  it("moves on top of the page's own translate, scale and filter", () => {
    const rise = placed("rise");
    rise.style.cssText = "translate: -50% calc(10px + 1vh)";
    const slide = placed("slide");
    slide.style.cssText = "translate: 5px";
    const zoom = placed("zoom");
    zoom.style.cssText = "scale: 2 1";
    const blur = placed("blur");
    blur.style.cssText = "filter: contrast(2)";
    track();
    scrollTo(0.3);
    expect(rise.style.translate).toBe("calc(-50% + 0px) calc(calc(10px + 1vh) + 11.25px)");
    expect(slide.style.translate).toBe("calc(5px + -27.5px) 0px");
    expect(zoom.style.scale).toBe("1.93 0.965");
    expect(blur.style.filter).toBe("contrast(2) blur(2.75px)");
  });

  const own = "translate: 1px 2px; scale: 1.1; filter: none; clip-path: none; mask-image: none; mask-size: 3px;";
  it.each(["scroll", "rise", "slide", "zoom", "blur", "reveal", "words"])(
    "%s: gives back every inline style, at rest, on a change of effect and on stopping",
    async (effect) => {
      stubWords([[box(110, 610, 50, 40)]]);
      const el = placed(effect, "text");
      el.style.cssText = own;
      const stop = track();
      const before = el.getAttribute("style");
      scrollTo(0.22);
      expect(el.getAttribute("style")).not.toBe(before);
      const names = ["translate", "scale", "filter", "clip-path", "mask-image", "mask-size", "mask-clip"];
      const rest = "1px 2px|1.1|none|none|none|3px|";
      expect(looks(el, names, [0.5])).toEqual([rest]);
      scrollTo(0.22);
      el.setAttribute("sf-effect", "fade");
      await settle();
      expect(looks(el, names, [0.22])).toEqual([rest]);
      el.setAttribute("sf-effect", effect);
      await settle();
      stop();
      expect(el.getAttribute("style")).toBe(own);
    },
  );
});

/** Rectangles per word, in the order they are asked for; jsdom has no layout. */
let wordReads: string[] = [];
function stubWords(rects: DOMRect[][]) {
  wordReads = [];
  Range.prototype.getClientRects = function (this: Range) {
    wordReads.push(this.toString());
    return rects[(wordReads.length - 1) % rects.length] as unknown as DOMRectList;
  };
}

describe("trackCaptions words and measuring", () => {
  beforeEach(() => {
    textReads = 0;
    layer = document.createElement("div");
  });
  afterEach(() => {
    Reflect.deleteProperty(Range.prototype, "getClientRects");
  });
  const alphas = (el: HTMLElement) =>
    [...el.style.maskImage.matchAll(/gradient\(rgba\(0,0,0,([\d.]+)\)/g)].map(([, alpha]) => Number(alpha));

  it("shows the words in turn, also in nested markup and on several lines, without touching the DOM", async () => {
    const lines = [
      [box(100, 600, 50, 40)],
      [box(160, 600, 40, 40)],
      [box(200, 600, 10, 40)],
      [box(100, 650, 60, 40)],
    ];
    stubWords(lines);
    const html = "Let <b>it<!--x--></b>, <i>\n settle</i>";
    const el = placed("words", html);
    track();
    expect(wordReads).toEqual(["Let", "it", ",", "settle"]);
    // 1.8 * 400 px, capped at half the range: .35 of the scroll. Three words, as "it," is one.
    scrollTo(0.2 + 0.35 / 4);
    expect(alphas(el)).toEqual([1, 0, 0, 0]);
    expect(el.style.opacity).toBe("1");
    scrollTo(0.2 + (0.35 * 1.5) / 4);
    expect(alphas(el)).toEqual([1, 0.875, 0.875, 0]);
    expect(el.style.maskSize.split(", ")).toHaveLength(4);
    expect(el.style.maskPosition.split(", ")).toHaveLength(4);
    expect([el.style.maskRepeat, el.style.getPropertyValue("mask-clip")]).toEqual(["no-repeat", "no-clip"]);
    scrollTo(0.2 + (0.35 * 3) / 4);
    expect(el.getAttribute("style")).toBe("opacity: 1;");
    scrollTo(0.8);
    expect(el.getAttribute("style")).toBe("opacity: 0.5;");
    await settle();
    expect(el.innerHTML).toBe(html);
  });

  it("fades a text without words", () => {
    const el = placed("words", "<img>");
    track();
    scrollTo(0.375);
    expect(el.getAttribute("style")).toBe("opacity: 0.875;");
  });

  it("measures once, not per frame", () => {
    stubWords([[box(100, 600, 50, 40)]]);
    placed("scroll");
    placed("words", "one");
    track();
    for (let position = 0; position <= 1; position += 0.05) scrollTo(position);
    expect(textReads).toBe(2);
    expect(wordReads).toEqual(["one"]);
  });

  it("measures the place of rest, without the offset of the effect, wherever the section is", () => {
    const el = placed("scroll", '<b sf-from="0">in</b>');
    progress = -0.2;
    track();
    scrollTo(0.3);
    expect(el.style.translate).toBe("0px 200px");
    window.dispatchEvent(new Event("resize"));
    runFrames();
    expect(el.style.translate).toBe("0px 200px");
    expect(textReads).toBe(2);
  });

  it("follows a layer pinned lower down", () => {
    const el = placed("scroll");
    layer.style.cssText = "position: sticky; top: 50px";
    track();
    scrollTo(0.3);
    expect(el.style.translate).toBe("0px 150px");
  });

  it("measures again when the text or the words change, and only then", async () => {
    stubWords([[box(100, 600, 50, 40)]]);
    const el = placed("words", "one");
    const counter = document.createElement("span");
    counter.textContent = "0";
    container.append(counter);
    track();
    scrollTo(0.3);
    counter.firstChild!.nodeValue = "1";
    await settle();
    expect(wordReads).toEqual(["one"]);
    el.firstChild!.nodeValue = "two";
    await settle();
    expect(wordReads).toEqual(["one", "two"]);
    el.innerHTML = "three";
    await settle();
    expect(wordReads).toEqual(["one", "two", "three"]);
  });

  it("measures again when its size changes and when late fonts arrive, unless stopped", async () => {
    let resized = () => {};
    const watched = new Set<Element>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe(target: Element) {
          watched.add(target);
        }
        unobserve(target: Element) {
          watched.delete(target);
        }
        disconnect() {}
      },
    );
    let loaded = () => {};
    const fonts = { status: "loading", ready: new Promise<void>((resolve) => (loaded = resolve)) };
    Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
    const el = placed("scroll");
    const gone = placed("scroll");
    const stop = track();
    expect([watched.has(el), watched.has(gone)]).toEqual([true, true]);
    scrollTo(0.3);
    place.top = 500;
    fonts.status = "loaded";
    loaded();
    await settle();
    expect(el.style.translate).toBe("0px 300px");
    place.top = 400;
    resized();
    runFrames();
    expect(el.style.translate).toBe("0px 400px");
    place.top = 600;
    gone.remove();
    await settle();
    expect(watched.has(gone)).toBe(false);

    fonts.status = "loading";
    fonts.ready = new Promise<void>((resolve) => (loaded = resolve));
    resized();
    runFrames();
    stop();
    loaded();
    await settle();
    expect(frames).toHaveLength(0);
    expect(el.getAttribute("style")).toBe("");
    Reflect.deleteProperty(document, "fonts");
  });
});

describe("captionStyles", () => {
  it("hides, only with scripting, captions that do not start at 0", () => {
    const rule = '[sf-from]:not([sf-from="0"],[sf-from="0%"]){opacity:0}}';
    expect(captionStyles()).toBe(`@media (scripting:enabled){${rule}`);
    expect(captionStyles("scroll-sequence ")).toBe(`@media (scripting:enabled){scroll-sequence ${rule}`);
  });
});
