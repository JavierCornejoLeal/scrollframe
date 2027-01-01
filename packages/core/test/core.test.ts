import { describe, expect, it } from "vitest";
import { ManifestError, parseManifest } from "../src/index.js";
import { frameUrl, lightVariant, posterUrl, selectFrameSet } from "../src/manifest.js";
import { coarseToFineOrder, frameIndexFromProgress, nearestLoaded, progressFromRect } from "../src/math.js";
import { isSlowConnection } from "../src/sequence.js";

const raw = {
  version: 1,
  frameCount: 120,
  baseUrl: "/sequence/",
  pattern: "frame-{index}.webp",
  padding: 4,
  poster: "poster.webp",
  sets: [
    { name: "desktop", maxViewportWidth: null, width: 1920, height: 1080, dir: "desktop" },
    { name: "mobile", maxViewportWidth: 767, width: 720, height: 405, dir: "mobile" },
    { name: "tablet", maxViewportWidth: 1279, width: 1280, height: 720, dir: "tablet" },
  ],
};

describe("parseManifest", () => {
  it("sorts sets from smallest to largest viewport", () => {
    expect(parseManifest(raw).sets.map((s) => s.name)).toEqual(["mobile", "tablet", "desktop"]);
  });

  it.each([
    [{ ...raw, version: 2 }, "Unsupported manifest version: 2."],
    [{ ...raw, frameCount: 0 }, "`frameCount` must be a positive integer."],
    [{ ...raw, pattern: "frame.webp" }, "`pattern` must be a string containing `{index}`."],
    [{ ...raw, sets: [] }, "`sets` must be a non-empty array."],
  ])("rejects invalid manifests with a clear message", (input, message) => {
    expect(() => parseManifest(input)).toThrowError(new ManifestError(message));
  });

  it("keeps blockOverscroll as written, and adds none to an older manifest", () => {
    expect(parseManifest({ ...raw, blockOverscroll: true }).blockOverscroll).toBe(true);
    expect(parseManifest({ ...raw, blockOverscroll: false }).blockOverscroll).toBe(false);
    expect(parseManifest(raw)).not.toHaveProperty("blockOverscroll");
  });

  it.each([["true"], [1], [null], [{}]])("refuses blockOverscroll %j", (blockOverscroll) => {
    expect(() => parseManifest({ ...raw, blockOverscroll })).toThrowError(
      new ManifestError("`blockOverscroll` must be a boolean."),
    );
  });
});

describe("selectFrameSet", () => {
  const manifest = parseManifest(raw);
  it.each([
    [375, "mobile"],
    [767, "mobile"],
    [768, "tablet"],
    [1280, "desktop"],
    [3840, "desktop"],
  ])("viewport %i uses the %s set", (width, name) => {
    expect(selectFrameSet(manifest, width).name).toBe(name);
  });
});

describe("urls", () => {
  const manifest = parseManifest(raw);
  const mobile = selectFrameSet(manifest, 375);
  it("builds zero-padded frame urls without duplicated slashes", () => {
    expect(frameUrl(manifest, mobile, 7)).toBe("/sequence/mobile/frame-0007.webp");
    expect(frameUrl(manifest, mobile, 7, "https://cdn.example.com/seq/")).toBe(
      "https://cdn.example.com/seq/mobile/frame-0007.webp",
    );
  });
  it("builds the poster url", () => {
    expect(posterUrl(manifest, mobile)).toBe("/sequence/mobile/poster.webp");
  });
});

describe("scroll math", () => {
  it("maps section position to progress", () => {
    expect(progressFromRect(100, 3000, 1000)).toBe(0);
    expect(progressFromRect(-1000, 3000, 1000)).toBe(0.5);
    expect(progressFromRect(-5000, 3000, 1000)).toBe(1);
  });

  it("maps progress to the first and last frame at the edges", () => {
    expect(frameIndexFromProgress(0, 120)).toBe(0);
    expect(frameIndexFromProgress(1, 120)).toBe(119);
    expect(frameIndexFromProgress(0.5, 1)).toBe(0);
  });
});

describe("coarseToFineOrder", () => {
  it("loads every frame exactly once, keyframes and last frame first", () => {
    const order = coarseToFineOrder(40);
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, i) => i));
    expect(order.slice(0, 4)).toEqual([0, 16, 32, 39]);
  });
});

describe("nearestLoaded", () => {
  it("falls back to the closest loaded frame, or -1", () => {
    const loaded = new Set([0, 16]);
    expect(nearestLoaded(10, 40, (i) => loaded.has(i))).toBe(16);
    expect(nearestLoaded(5, 40, (i) => loaded.has(i))).toBe(0);
    expect(nearestLoaded(5, 40, () => false)).toBe(-1);
  });
});

const adaptive = {
  ...raw,
  scrollLength: "630vh",
  sets: [
    { name: "mobile", maxViewportWidth: 767, maxAspectRatio: 0.6, width: 1296, height: 2160, dir: "mobile" },
    { name: "tablet", maxViewportWidth: 1023, maxAspectRatio: 0.8, width: 1440, height: 1800, dir: "tablet" },
    { name: "desktop", maxViewportWidth: 1920, width: 1920, height: 1080, dir: "desktop" },
    { name: "large", maxViewportWidth: null, width: 2560, height: 1440, dir: "large" },
  ],
};

describe("adaptive manifests", () => {
  it("keeps the optional fields, and adds none to an older manifest", () => {
    expect(parseManifest(adaptive).scrollLength).toBe("630vh");
    expect(parseManifest(adaptive).sets[0]!.maxAspectRatio).toBe(0.6);
    expect(parseManifest(raw)).not.toHaveProperty("scrollLength");
    expect(parseManifest(raw).sets[0]).not.toHaveProperty("maxAspectRatio");
  });

  it.each([0, -1, "wide"])("refuses maxAspectRatio %j", (maxAspectRatio) => {
    expect(() => parseManifest({ ...adaptive, sets: [{ ...adaptive.sets[0], maxAspectRatio }] })).toThrow(
      "sets[0].maxAspectRatio must be a positive number.",
    );
  });

  it.each(["630", '1vh" onload="x', "calc(1px)", 5])("refuses scrollLength %j, which ends up in markup", (scrollLength) => {
    expect(() => parseManifest({ ...adaptive, scrollLength })).toThrow(ManifestError);
  });

  it.each([
    ["phone", 390, 844, 3, "mobile"],
    ["phone with browser bars", 390, 664, 3, "mobile"],
    ["tablet portrait", 820, 1180, 2, "tablet"],
    ["tablet portrait with browser bars", 820, 1106, 2, "tablet"],
    ["phone landscape", 844, 390, 3, "desktop"],
    ["1080p screen", 1920, 1080, 1, "desktop"],
    ["1080p browser window", 1906, 970, 1, "desktop"],
    ["QHD screen", 2560, 1440, 1, "large"],
    ["retina laptop", 1512, 982, 2, "large"],
    ["tablet landscape", 1180, 820, 2, "large"],
    ["tall desktop window", 1000, 1100, 1, "desktop"],
  ])("%s %ix%i@%i uses %s", (_name, width, height, dpr, name) => {
    expect(selectFrameSet(parseManifest(adaptive), width, height, dpr).name).toBe(name);
  });

  it("ignores height and pixel ratio for an older manifest", () => {
    expect(selectFrameSet(parseManifest(raw), 375, 812, 3).name).toBe("mobile");
  });
});

const withLight = {
  ...adaptive,
  lightSets: [
    { name: "mobile-light", dir: "mobile-light", width: 778, height: 1296, base: "mobile" },
    { name: "desktop-light", dir: "desktop-light", width: 1152, height: 648, base: "desktop" },
  ],
};

describe("light sets", () => {
  it("keeps lightSets with only the known fields, and leaves sets untouched", () => {
    const parsed = parseManifest({
      ...withLight,
      lightSets: [{ ...withLight.lightSets[0], maxViewportWidth: 1, extra: true }, withLight.lightSets[1]],
    });
    expect(parsed.lightSets).toEqual(withLight.lightSets);
    expect(parsed.sets).toEqual(parseManifest(adaptive).sets);
  });

  it.each([[undefined], [null], [[]]])("adds no lightSets for %j, like an older manifest", (lightSets) => {
    const parsed = parseManifest({ ...adaptive, lightSets });
    expect(parsed).not.toHaveProperty("lightSets");
    expect(parsed).toEqual(parseManifest(adaptive));
  });

  const light = withLight.lightSets[0]!;
  it.each([
    ["x", "`lightSets` must be an array."],
    [[5], "lightSets[0] must be an object."],
    [[{ ...light, name: 1 }], "lightSets[0] needs string `name` and `dir`."],
    [[{ ...light, dir: undefined }], "lightSets[0] needs string `name` and `dir`."],
    [[{ ...light, width: 0 }], "lightSets[0] needs positive integer `width` and `height`."],
    [[{ ...light, height: 1.5 }], "lightSets[0] needs positive integer `width` and `height`."],
    [[{ ...light, base: undefined }], "lightSets[0].base must name a set."],
    [[light, { ...light, base: "tv" }], "lightSets[1].base must name a set."],
    [[{ ...light, width: 1296 }], "lightSets[0] must be smaller than its base."],
    [[{ ...light, height: 2400 }], "lightSets[0] must be smaller than its base."],
    [[light, { ...light, name: "other", dir: "other" }], "lightSets[1].base already has a light set."],
    [[{ ...light, dir: "mobile" }], "lightSets[0].dir is already used."],
    [[light, { ...withLight.lightSets[1], dir: light.dir }], "lightSets[1].dir is already used."],
  ])("refuses lightSets %j", (lightSets, message) => {
    expect(() => parseManifest({ ...adaptive, lightSets })).toThrowError(new ManifestError(message));
  });

  const manifest = parseManifest(withLight);
  it("substitutes the light set of the chosen set, with the base's viewport limits", () => {
    const mobile = selectFrameSet(manifest, 390, 844, 3);
    expect(lightVariant(manifest, mobile, true)).toEqual({
      name: "mobile-light",
      dir: "mobile-light",
      width: 778,
      height: 1296,
      maxViewportWidth: 767,
      maxAspectRatio: 0.6,
    });
    const desktop = selectFrameSet(manifest, 1920, 1080, 1);
    expect(lightVariant(manifest, desktop, true)).toEqual({
      name: "desktop-light",
      dir: "desktop-light",
      width: 1152,
      height: 648,
      maxViewportWidth: 1920,
    });
  });

  it("keeps the chosen set without light mode, without a light set for it, or without lightSets", () => {
    const mobile = selectFrameSet(manifest, 390, 844, 3);
    expect(lightVariant(manifest, mobile, false)).toBe(mobile);
    const large = selectFrameSet(manifest, 2560, 1440, 1);
    expect(lightVariant(manifest, large, true)).toBe(large);
    const older = parseManifest(raw);
    const set = selectFrameSet(older, 375);
    expect(lightVariant(older, set, true)).toBe(set);
  });
});

describe("isSlowConnection", () => {
  it.each([
    ["slow-2g", true],
    ["2g", true],
    ["3g", true],
    ["4g", false],
    [undefined, false],
  ])("effectiveType %j is slow: %s", (effectiveType, slow) => {
    expect(isSlowConnection({ effectiveType })).toBe(slow);
  });

  it.each([
    [4.9, true],
    [0.5, true],
    [5, false],
    [10, false],
    [0, false],
    [undefined, false],
    ["1", false],
  ])("downlink %j is slow: %s", (downlink, slow) => {
    expect(isSlowConnection({ effectiveType: "4g", downlink })).toBe(slow);
  });

  it("is not slow without the Network Information API (Safari, Firefox)", () => {
    expect(isSlowConnection(undefined)).toBe(false);
    expect(isSlowConnection(null)).toBe(false);
    expect(isSlowConnection({})).toBe(false);
  });
});

describe("padding", () => {
  const withPadding = (padding: unknown) => () =>
    parseManifest({
      version: 1,
      frameCount: 2,
      baseUrl: "/s",
      pattern: "f-{index}.webp",
      padding,
      poster: "p.webp",
      sets: [{ name: "a", dir: "a", width: 10, height: 10, maxViewportWidth: null }],
    });

  it.each([2.5, -1, Number.NaN, Number.POSITIVE_INFINITY, "4"])("rejects %s, which is not a number of digits", (padding) => {
    expect(withPadding(padding)).toThrow("`padding` must be 0 or a positive integer.");
  });

  it.each([0, 4])("takes %s", (padding) => {
    expect(withPadding(padding)().padding).toBe(padding);
  });
});
