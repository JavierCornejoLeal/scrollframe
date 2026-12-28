import { describe, expect, it } from "vitest";
import { captionLook, wordMask } from "../src/caption-effects.js";

const view = { distance: 2000, width: 1000, height: 1000 };
const rest = { top: 600, bottom: 700 };
const y = (progress: number, from: number, to: number) =>
  Number(/^0px (.+)px$/.exec(String(captionLook("scroll", progress, from, to, view, rest).translate ?? "0px 0px"))![1]);

describe("captionLook", () => {
  // The whole way is 1100 px: it fits in .7 of the scroll with a stop, not in the rest.
  it.each([
    [0.2, 0.9],
    [0.2, 0.75],
    [0.2, 0.6],
    [0.4, 0.5],
    [0, 0.1],
    [0.9, 1],
  ])("scroll is always as fast as the page, stops, and is out of sight at both ends (%s to %s)", (from, to) => {
    const step = 0.0005;
    const range = (to - from) * 2000;
    const way = (from && 400) + (to < 1 ? 700 : 0);
    const fit = Math.min(1, (0.8 * range) / way);
    const opacity = (progress: number) => Number(captionLook("scroll", progress, from, to, view, rest).opacity);
    let last = y(from + 1e-9, from, to);
    expect(last).toBeCloseTo((from && 400) * fit, 1);
    let stopped = 0;
    for (let progress = from + step; progress < to; progress += step) {
      const now = y(progress, from, to);
      expect(last - now).toBeGreaterThanOrEqual(0);
      expect(last - now).toBeLessThanOrEqual(step * 2000 + 0.02);
      if (now === 0) {
        stopped += step * 2000;
        expect(opacity(progress)).toBe(1);
      }
      last = now;
    }
    expect(stopped).toBeGreaterThan(0.2 * range - 3);
    expect(last).toBeGreaterThanOrEqual(to < 1 ? -700 * fit - 0.02 : 0);
    // Without room for the whole way it starts and ends inside the viewport, so there it has to fade.
    if (from) expect(opacity(from + step)).toBeCloseTo(fit < 1 ? 1 / (0.4 * 400 * fit) : 1, 1);
    if (to < 1) expect(opacity(to - step)).toBeCloseTo(fit < 1 ? 1 / (0.4 * 700 * fit) : 1, 1);
  });

  it("does not move a text that rests out of the viewport the wrong way", () => {
    const below = { top: 1200, bottom: 1300 };
    expect(captionLook("scroll", 0.2, 0.2, 0.9, view, below)).toEqual({ opacity: 1 });
  });

  it("keeps the words covered until each has its turn, and uncovers them all at the end", () => {
    const words = wordMask([[{ left: 0, top: 0, right: 50, bottom: 40 }]]);
    const look = captionLook("words", 0.3, 0.2, 0.9, view, { ...rest, words });
    expect(look["mask-image"]).toBe("linear-gradient(rgba(0,0,0,0.9213),rgba(0,0,0,0.9213))");
    expect(look["-webkit-mask-image"]).toBe(look["mask-image"]);
    expect(captionLook("words", 0.4, 0.2, 0.9, view, { ...rest, words })).toEqual({ opacity: 1 });
  });
});

describe("wordMask", () => {
  const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

  it("leaves room around the words without reaching the next word or line", () => {
    const mask = wordMask([[box(0, 0, 50, 40)], [box(60, 0, 100, 40)], [box(0, 30, 50, 70)]]);
    expect(mask.layers).toEqual([0, 1, 2]);
    expect(mask.position).toBe("-20px -20px, 55px -20px, -20px 35px");
    expect(mask.size).toBe("75px 55px, 65px 55px, 90px 55px");
  });

  it("keeps every piece of a word that continues on the next line", () => {
    expect(wordMask([[box(0, 0, 50, 40), box(0, 50, 20, 90)]]).layers).toEqual([0, 0]);
  });
});
