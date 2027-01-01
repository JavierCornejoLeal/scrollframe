/** One resolution of the sequence (mobile, tablet, desktop...). */
export interface FrameSet {
  name: string;
  /** Largest viewport width (CSS px) this set is meant for. `null` means "no upper limit". */
  maxViewportWidth: number | null;
  width: number;
  height: number;
  /** Folder of this set, relative to the manifest `baseUrl`. */
  dir: string;
  /** Set on a portrait crop: the widest viewport (width / height) it can fill. */
  maxAspectRatio?: number;
}

/** A lighter variant of a set, used on slow connections; it inherits its base's viewport limits. */
export interface LightSet {
  name: string;
  dir: string;
  width: number;
  height: number;
  /** `name` of the set in `sets` it replaces. */
  base: string;
}

export interface SequenceManifest {
  version: 1;
  frameCount: number;
  /** Public URL where the sequence folders are served from, e.g. `/sequence`. */
  baseUrl: string;
  /** File name pattern; `{index}` is replaced by the zero-padded frame index. */
  pattern: string;
  padding: number;
  /** Poster file name inside every set folder (first frame, used as LCP image). */
  poster: string;
  /** Sorted from smallest to largest viewport. */
  sets: FrameSet[];
  /** How much scroll the sequence takes unless told otherwise, e.g. `630vh`. */
  scrollLength?: string;
  /** Smaller variants of some `sets`, chosen instead of their base on a slow connection. */
  lightSets?: LightSet[];
  /** Stop the whole page from bouncing past its ends while the sequence is alive. Default false. */
  blockOverscroll?: boolean;
}

export class ManifestError extends Error {
  override name = "ManifestError";
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** A plain CSS length: it is written into styles and markup. */
const CSS_LENGTH = /^\d+(?:\.\d+)?(?:vh|svh|lvh|dvh|px|rem)$/;

function isPositiveInt(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0;
}

/** Validates unknown JSON and returns a typed manifest with sets sorted by viewport. */
export function parseManifest(input: unknown): SequenceManifest {
  if (!isObject(input)) throw new ManifestError("Manifest must be an object.");
  if (input.version !== 1) throw new ManifestError(`Unsupported manifest version: ${String(input.version)}.`);
  if (!isPositiveInt(input.frameCount)) throw new ManifestError("`frameCount` must be a positive integer.");
  if (typeof input.baseUrl !== "string") throw new ManifestError("`baseUrl` must be a string.");
  if (typeof input.pattern !== "string" || !input.pattern.includes("{index}")) {
    throw new ManifestError("`pattern` must be a string containing `{index}`.");
  }
  const padding = input.padding as number;
  if (!Number.isInteger(padding) || padding < 0) throw new ManifestError("`padding` must be 0 or a positive integer.");
  if (typeof input.poster !== "string") throw new ManifestError("`poster` must be a string.");
  if (!Array.isArray(input.sets) || input.sets.length === 0) throw new ManifestError("`sets` must be a non-empty array.");

  const sets = input.sets.map((set, i): FrameSet => {
    if (!isObject(set)) throw new ManifestError(`sets[${i}] must be an object.`);
    const { name, maxViewportWidth, maxAspectRatio, width, height, dir } = set;
    if (typeof name !== "string" || typeof dir !== "string") {
      throw new ManifestError(`sets[${i}] needs string \`name\` and \`dir\`.`);
    }
    if (!isPositiveInt(width) || !isPositiveInt(height)) {
      throw new ManifestError(`sets[${i}] needs positive integer \`width\` and \`height\`.`);
    }
    if (maxViewportWidth !== null && !isPositiveInt(maxViewportWidth)) {
      throw new ManifestError(`sets[${i}].maxViewportWidth must be a positive integer or null.`);
    }
    if (maxAspectRatio === undefined) return { name, dir, width, height, maxViewportWidth };
    if (typeof maxAspectRatio !== "number" || !(maxAspectRatio > 0)) {
      throw new ManifestError(`sets[${i}].maxAspectRatio must be a positive number.`);
    }
    return { name, dir, width, height, maxViewportWidth, maxAspectRatio };
  });
  const { scrollLength } = input;
  if (scrollLength !== undefined && (typeof scrollLength !== "string" || !CSS_LENGTH.test(scrollLength))) {
    throw new ManifestError("`scrollLength` must be a CSS length such as `630vh`.");
  }
  const { blockOverscroll } = input;
  if (blockOverscroll !== undefined && typeof blockOverscroll !== "boolean") {
    throw new ManifestError("`blockOverscroll` must be a boolean.");
  }
  const lightSets = input.lightSets ?? [];
  if (!Array.isArray(lightSets)) throw new ManifestError("`lightSets` must be an array.");
  // Messages shaped like those of `sets`, which gzip shares. One light set per base, every folder its own.
  const dirs = sets.map((s) => s.dir);
  const light = lightSets.map((set, i): LightSet => {
    if (!isObject(set)) throw new ManifestError(`lightSets[${i}] must be an object.`);
    const { name, dir, width, height, base } = set;
    if (typeof name !== "string" || typeof dir !== "string") {
      throw new ManifestError(`lightSets[${i}] needs string \`name\` and \`dir\`.`);
    }
    if (!isPositiveInt(width) || !isPositiveInt(height)) {
      throw new ManifestError(`lightSets[${i}] needs positive integer \`width\` and \`height\`.`);
    }
    const of = sets.find((s) => s.name === base);
    if (!of) throw new ManifestError(`lightSets[${i}].base must name a set.`);
    if (width >= of.width || height >= of.height) throw new ManifestError(`lightSets[${i}] must be smaller than its base.`);
    if (dirs.includes(dir)) throw new ManifestError(`lightSets[${i}].dir is already used.`);
    if (lightSets.findIndex((l) => isObject(l) && l.base === base) < i) {
      throw new ManifestError(`lightSets[${i}].base already has a light set.`);
    }
    dirs.push(dir);
    return { name, dir, width, height, base: of.name };
  });

  return {
    version: 1,
    frameCount: input.frameCount,
    baseUrl: input.baseUrl,
    pattern: input.pattern,
    padding,
    poster: input.poster,
    sets: sortSets(sets),
    ...(scrollLength === undefined ? {} : { scrollLength }),
    ...(light.length ? { lightSets: light } : {}),
    ...(blockOverscroll === undefined ? {} : { blockOverscroll }),
  };
}

/** In light mode, the light set whose `base` is `set`, with the base's viewport limits; otherwise `set`. */
export function lightVariant(manifest: SequenceManifest, set: FrameSet, light: boolean): FrameSet {
  const variant = light && manifest.lightSets?.find((l) => l.base === set.name);
  if (!variant) return set;
  const { name, dir, width, height } = variant;
  return { ...set, name, dir, width, height };
}

export function sortSets(sets: FrameSet[]): FrameSet[] {
  return [...sets].sort((a, b) => (a.maxViewportWidth ?? Infinity) - (b.maxViewportWidth ?? Infinity));
}

/** A set this close to the pixels a screen needs looks the same and is much lighter. */
const SHARP_ENOUGH = 0.85;
/** Above this, denser screens cost bytes nobody sees in motion. */
const MAX_DPR = 2;

/**
 * With portrait crops (`maxAspectRatio`) and the viewport height: the narrowest crop that fills the
 * viewport, otherwise the lightest full frame with the pixels `object-fit: cover` needs on this screen.
 * Without them: the first set whose `maxViewportWidth` covers the viewport, or the largest.
 */
export function selectFrameSet(
  manifest: SequenceManifest,
  viewportWidth: number,
  viewportHeight?: number,
  devicePixelRatio = 1,
): FrameSet {
  if (viewportHeight && manifest.sets.some((set) => set.maxAspectRatio !== undefined)) {
    const aspect = viewportWidth / viewportHeight;
    const crop = manifest.sets
      .filter((set) => set.maxAspectRatio !== undefined && aspect <= set.maxAspectRatio)
      .sort((a, b) => a.maxAspectRatio! - b.maxAspectRatio!)[0];
    if (crop) return crop;
    const full = manifest.sets.filter((set) => set.maxAspectRatio === undefined).sort((a, b) => a.width - b.width);
    const density = Math.min(devicePixelRatio, MAX_DPR);
    const sharp = full.find(
      (set) => set.width >= Math.max(viewportWidth, (viewportHeight * set.width) / set.height) * density * SHARP_ENOUGH,
    );
    const chosen = sharp ?? full[full.length - 1];
    if (chosen) return chosen;
  }
  const match = manifest.sets.find((set) => set.maxViewportWidth === null || viewportWidth <= set.maxViewportWidth);
  return match ?? (manifest.sets[manifest.sets.length - 1] as FrameSet);
}

function joinUrl(...parts: string[]): string {
  return parts
    .filter((part) => part.length > 0)
    .map((part, i) => (i === 0 ? part.replace(/\/+$/, "") : part.replace(/^\/+|\/+$/g, "")))
    .join("/");
}

export function frameUrl(manifest: SequenceManifest, set: FrameSet, index: number, baseUrl = manifest.baseUrl): string {
  const file = manifest.pattern.replace("{index}", String(index).padStart(manifest.padding, "0"));
  return joinUrl(baseUrl, set.dir, file);
}

export function posterUrl(manifest: SequenceManifest, set: FrameSet, baseUrl = manifest.baseUrl): string {
  return joinUrl(baseUrl, set.dir, manifest.poster);
}
