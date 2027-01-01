import { parseArgs } from "node:util";
import { posix, sep } from "node:path";
import type { FrameSet, SequenceManifest } from "@scrollframe/core";
import { MAX_ZOOM, type Path } from "../editor/framing.js";
import type { Framework } from "./detect.js";

export { cropLeft } from "../editor/framing.js";

export const HELP = `Usage: scrollframe <video> [options]
       scrollframe edit <video> [options]

Extracts optimized WebP frames (mobile, tablet, desktop) and a manifest.json,
from one video for every screen or, with --mobile and --tablet, one per screen.
In a terminal it also suggests how to set up your project (Next.js, React,
Angular, Vue or plain HTML): you confirm or correct the framework, the folder
and the URL, and it installs the package and writes the component.

\`edit\` opens a page on this computer to choose what phones and tablets see and
make the frames from there, and cropped videos too. It takes the options for the
frames, except --mobile, --tablet and --widths, and does not set up the project.

Options:
      --mobile <video>    Another video for phones, used whole (default: a crop of <video>)
      --tablet <video>    The same for tablets
      --focus <x>         Point of the video's width to centre those crops on: 0%-100%, left,
                          center or right; two values are phone,tablet (default: 50%).
                          A range such as 26%-74% moves them while scrolling
      --zoom-out <0-30%>  Show more of the video's width in those crops, continuing the picture
                          above or below. Never more than looks right in this video
  -o, --out <dir>         Output folder (default: public/sequence)
  -b, --base-url <url>    Public URL of the output folder (default: derived from --out)
  -f, --frames <n>        Frames, 2-20000, capped at the video's own (default: 15/s, at least 120)
  -q, --quality <0-100>   WebP quality (default: 82-84, or 80 with --widths)
  -w, --widths <m,t,d>    Three uncropped widths (default: up to 2560, portrait crops for phones)
      --4k                Add full frames of up to 3840 px wide, for 4K screens and the like. Only if
                          the video is clearly wider than 2560. Not with --widths
      --lossless          Lossless WebP (much heavier, hurts LCP; not recommended)
      --ffmpeg <path>     ffmpeg binary (default: FFMPEG_PATH, bundled ffmpeg-static, then PATH)
      --force             Replace the sequence in the output folder. Files that are not
                          Scrollframe's are never replaced
  -y, --yes               Do not ask about the project: only frames, or set up with --framework,
                          -o and --base-url
      --no-light-sets     Do not add the lighter sets (0.6 of each size) that the player
                          uses only on a slow connection (Chrome/Android report it)
      --framework <name>  next, react, angular, vue or html (instead of the suggestion)
      --name <Name>       Component name (default: from the video, e.g. HeroSequence)
      --no-install        Do not install the scrollframe package
  -h, --help              Show this help
`;

/** Where a crop is centred, in percent of the width: one place, or where it starts and where it ends. */
export type Focus = number | Path;

/** Screens that can have a video of their own instead of a crop of the main one. */
export const SCREENS = ["mobile", "tablet"] as const;
export type Screen = (typeof SCREENS)[number];

export interface GenerateOptions {
  /** The main video: every screen without one of its own is made from it. */
  input: string;
  /** The video for phones, used whole. */
  mobile?: string;
  /** The video for tablets, used whole. */
  tablet?: string;
  /** Where across the video each screen's crop is centred, 0 (left edge) to 100. Absent means 50. */
  focus?: Record<Screen, Focus>;
  /** How much each screen's crop is zoomed out, 0 to 30. It is lowered to what looks right in the video. */
  zoomOut?: Record<Screen, number>;
  out: string;
  baseUrl: string;
  frames: number;
  quality: number;
  widths: [number, number, number];
  lossless: boolean;
  /** Adds a full set of up to 3840 px wide, if the video is clearly wider than 2560 (not with --widths). */
  fourK?: boolean;
  ffmpeg?: string;
  force: boolean;
  /** Adds a light set per adaptive set (not with --widths). Absent means true. */
  lightSets?: boolean;
  /**
   * What was left to follow the video; `frames`, `widths` and `quality` then only hold fallbacks.
   * Without it, those three are used as they are.
   */
  auto?: { frames: boolean; sets: boolean; quality: boolean };
}

/** How the project is set up after the frames. Absent flags mean "detect" / "ask". */
export interface ScaffoldFlags {
  yes: boolean;
  framework?: Framework;
  name?: string;
  install: boolean;
  /** `-o` / `--base-url` were given explicitly, so detection must not change them. */
  outGiven: boolean;
  baseUrlGiven: boolean;
}

export const FRAMEWORKS: readonly Framework[] = ["next", "react", "angular", "vue", "html"];

export class UsageError extends Error {
  override name = "UsageError";
}

export const SCREENS_WITH_WIDTHS =
  "--mobile and --tablet cannot be used with --widths: --widths makes three uncropped sizes of one video. Leave out --widths to use one video per screen.";

export const FOCUS_WITH_WIDTHS =
  "--focus cannot be used with --widths: those sizes are not cropped, so there is nothing to move. Leave out --widths to get crops for phones and tablets.";

export const ZOOM_WITH_WIDTHS =
  "--zoom-out cannot be used with --widths: those sizes are not cropped, so there is nothing to zoom out. Leave out --widths to get crops for phones and tablets.";

export const FOUR_K_WITH_WIDTHS =
  "--4k cannot be used with --widths, which can already make a size of up to 7680. For example: --widths 1280,1920,3840. Leave out --widths to add 4K to the usual sizes.";

const BREAKPOINTS = [
  { name: "mobile", maxViewportWidth: 767 },
  { name: "tablet", maxViewportWidth: 1279 },
  { name: "desktop", maxViewportWidth: null },
] as const;

const MAX_FRAMES = 20000;
/** Frames per second of video when the video decides; never fewer than MIN_FRAMES in all. */
export const FRAMES_PER_SECOND = 15;
/** What --frames, --quality and --widths fall back to when the video does not decide them. */
export const DEFAULT_FRAMES = 120;
export const DEFAULT_QUALITY = 80;
export const DEFAULT_WIDTHS = "720,1280,1920";
/** Short videos still get this many frames (or all they have), as 0.4.0 did. */
export const MIN_FRAMES = 120;

function toInt(value: string, flag: string, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new UsageError(`${flag} must be an integer between ${min} and ${max} (got "${value}").`);
  }
  return n;
}

const FOCUS_WORDS = new Map([["left", 0], ["center", 50], ["right", 100]]);

/** `70%` or `70`; NaN for anything else. */
const toPercent = (text: string) => (/^\d+(?:\.\d+)?%?$/.test(text) ? Number(text.replace("%", "")) : NaN);

/** `70%`, `70`, `left`, a range such as `26%-74%`, or a value for phones and another for tablets: `70%,60%`. */
function parseFocus(value: string): Record<Screen, Focus> {
  const paths = value.split(",").map((part) => part.split("-").map((point) => FOCUS_WORDS.get(point.trim()) ?? toPercent(point.trim())));
  if (paths.length > 2 || !paths.every((path) => path.length <= 2 && path.every((point) => point >= 0 && point <= 100))) {
    throw new UsageError(
      `--focus must be a percentage of the width from 0% to 100%, or left, center or right; two values are phone,tablet, and a range moves while scrolling. For example: --focus 70%, --focus 70%,60% or --focus 26%-74% (got "${value}").`,
    );
  }
  const [mobile, tablet] = paths.map((path) => focusOf(path[0]!, path[1] ?? path[0]!));
  return { mobile: mobile!, tablet: tablet ?? mobile! };
}

/** One place when both are the same. */
export const focusOf = (start: number, end: number): Focus => (start === end ? start : [start, end]);
/** The start and the end of a focus, 50% when it is absent. */
export const pathOf = (focus: Focus = 50): Path => (typeof focus === "number" ? [focus, focus] : focus);

/** `20%`, `20`, or a value for phones and another for tablets: `20%,10%`. */
function parseZoomOut(value: string): Record<Screen, number> {
  const zooms = value.split(",").map((part) => toPercent(part.trim()));
  if (zooms.length > 2 || !zooms.every((zoom) => zoom >= 0 && zoom <= MAX_ZOOM)) {
    throw new UsageError(
      `--zoom-out must be a percentage from 0% to ${MAX_ZOOM}%; two values are phone,tablet. For example: --zoom-out 15% or --zoom-out 15%,10% (got "${value}").`,
    );
  }
  return { mobile: zooms[0]!, tablet: zooms[1] ?? zooms[0]! };
}

/** `public/sequence` -> `/sequence`; any other folder -> `/<last segment>`. */
export function deriveBaseUrl(out: string): string {
  const normalized = out.split(sep).join("/").replace(/^\.\//, "").replace(/\/+$/, "");
  const match = normalized.match(/(?:^|\/)public\/(.+)$/);
  if (match?.[1]) return `/${match[1]}`;
  return `/${posix.basename(normalized)}`;
}

export function parseCliArgs(argv: string[]): GenerateOptions | "help" {
  const parsed = parseCommandLine(argv);
  return parsed === "help" ? parsed : parsed.generate;
}

const OPTIONS = {
  mobile: { type: "string" },
  tablet: { type: "string" },
  focus: { type: "string" },
  "zoom-out": { type: "string" },
  out: { type: "string", short: "o", default: "public/sequence" },
  "base-url": { type: "string", short: "b" },
  frames: { type: "string", short: "f" },
  quality: { type: "string", short: "q" },
  widths: { type: "string", short: "w" },
  lossless: { type: "boolean", default: false },
  "4k": { type: "boolean" },
  ffmpeg: { type: "string" },
  force: { type: "boolean", default: false },
  yes: { type: "boolean", short: "y", default: false },
  framework: { type: "string" },
  name: { type: "string" },
  "no-install": { type: "boolean", default: false },
  "no-light-sets": { type: "boolean", default: false },
  help: { type: "boolean", short: "h", default: false },
} as const;

/** `edit <video>` opens the editor. Alone, `edit` is a video of that name, as it always was. */
export function isEditCommand(argv: string[]): boolean {
  if (argv[0] !== "edit") return false;
  // Not strict: a wrong option is reported later, with the rest of the command read the same way.
  return parseArgs({ args: argv.slice(1), allowPositionals: true, strict: false, options: OPTIONS }).positionals.length > 0;
}

/** Frame options plus the project set-up flags. */
export function parseCommandLine(argv: string[]): { generate: GenerateOptions; scaffold: ScaffoldFlags } | "help" {
  const { values, positionals, tokens } = parseArgs({
    args: argv,
    allowPositionals: true,
    tokens: true,
    options: OPTIONS,
  });

  if (values.help) return "help";
  const [input, ...extra] = positionals;
  if (!input) throw new UsageError("Missing <video>. Run `scrollframe --help`.");
  if (extra.length > 0) throw new UsageError(`Unexpected arguments: ${extra.join(" ")}`);

  if (values.widths !== undefined && SCREENS.some((screen) => values[screen] !== undefined)) {
    throw new UsageError(SCREENS_WITH_WIDTHS);
  }
  const focus = values.focus === undefined ? undefined : parseFocus(values.focus);
  if (focus && values.widths !== undefined) throw new UsageError(FOCUS_WITH_WIDTHS);
  const zoomOut = values["zoom-out"] === undefined ? undefined : parseZoomOut(values["zoom-out"]);
  if (zoomOut && values.widths !== undefined) throw new UsageError(ZOOM_WITH_WIDTHS);
  if (values["4k"] && values.widths !== undefined) throw new UsageError(FOUR_K_WITH_WIDTHS);

  const widths = (values.widths ?? DEFAULT_WIDTHS).split(",").map((w) => toInt(w.trim(), "--widths", 16, 7680));
  if (widths.length !== 3) throw new UsageError("--widths needs exactly three values: mobile,tablet,desktop.");
  if (!(widths[0]! < widths[1]! && widths[1]! < widths[2]!)) {
    throw new UsageError("--widths must be ascending: mobile < tablet < desktop.");
  }

  const framework = values.framework;
  if (framework !== undefined && !FRAMEWORKS.includes(framework as Framework)) {
    throw new UsageError(`--framework must be one of: ${FRAMEWORKS.join(", ")} (got "${framework}").`);
  }
  if (values.name !== undefined && !/^[A-Z][A-Za-z0-9]*$/.test(values.name)) {
    throw new UsageError(`--name must be a PascalCase component name such as HeroSequence (got "${values.name}").`);
  }

  return {
    generate: {
      input,
      mobile: values.mobile,
      tablet: values.tablet,
      focus,
      zoomOut,
      out: values.out,
      baseUrl: values["base-url"] ?? deriveBaseUrl(values.out),
      frames: toInt(values.frames ?? String(DEFAULT_FRAMES), "--frames", 2, MAX_FRAMES),
      quality: toInt(values.quality ?? String(DEFAULT_QUALITY), "--quality", 0, 100),
      widths: widths as [number, number, number],
      lossless: values.lossless,
      fourK: values["4k"],
      ffmpeg: values.ffmpeg,
      force: values.force,
      lightSets: !values["no-light-sets"],
      auto: {
        frames: values.frames === undefined,
        sets: values.widths === undefined,
        quality: values.quality === undefined && values.widths === undefined,
      },
    },
    scaffold: {
      yes: values.yes,
      framework: framework as Framework | undefined,
      name: values.name,
      install: !values["no-install"],
      outGiven: tokens.some((token) => token.kind === "option" && token.name === "out"),
      baseUrlGiven: values["base-url"] !== undefined,
    },
  };
}

/** Parses the `Duration: HH:MM:SS.xx` line of `ffmpeg -i` output, in seconds. */
export function parseDuration(ffmpegOutput: string): number | null {
  const match = ffmpegOutput.match(/Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (!match) return null;
  const [, h, m, s] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

/** Parses the frame rate of the first video stream (`..., 30 fps, ...`), or null when absent. */
export function parseFrameRate(ffmpegOutput: string): number | null {
  const match = ffmpegOutput.match(/Video:.*?(\d+(?:\.\d+)?) fps/);
  return match ? Number(match[1]) : null;
}

/**
 * Frames the source can provide. ffmpeg prints rounded rates (29.97 for 30000/1001), so the
 * product is rounded rather than truncated: 4 s at "29.97 fps" is 120 frames, not 119.
 */
export function availableFrames(duration: number, rate: number | null): number {
  return rate === null ? Infinity : Math.round(duration * rate);
}

/** Frame rate that yields `frames` evenly spaced frames over `duration` seconds. */
export function samplingFps(frames: number, duration: number): number {
  if (duration <= 0) throw new UsageError("The video has no measurable duration.");
  return frames / duration;
}

/** Enough frames for the motion to read as video whatever the duration, never more than the video has. */
export function framesFor(duration: number, available: number): number {
  return Math.min(available, MAX_FRAMES, Math.max(MIN_FRAMES, Math.round(duration * FRAMES_PER_SECOND)));
}

/** 40vh of scroll per second of video, at least 300vh. */
export function scrollLengthFor(duration: number): string {
  return `${Math.max(300, Math.round(duration * 4) * 10)}vh`;
}

export interface PlannedSet extends FrameSet {
  quality: number;
  /** Set when the frame is used whole although the set has a `maxAspectRatio`: which video it is from. */
  whole?: "main" | Screen;
}

export interface Size {
  width: number;
  height: number;
}

/** The phone breakpoint every manifest has used: older runtimes still choose by it. */
const PHONE_MAX_WIDTH = 767;
const PHONE_QUALITY = 82;
const FULL_QUALITY = 84;
/** Without a crop, a phone needs no more than this. */
const PHONE_FULL_WIDTH = 1080;
/** A crop is worth it only if the video is clearly wider than the screen shape it is for. */
const CROP_TOLERANCE = 1.05;
/** Full frames for most screens, for large or dense ones and, with --4k, for the largest. */
const DESKTOP_WIDTH = 1920;
export const LARGE_WIDTH = 2560;
const FOUR_K_WIDTH = 3840;
/** The name of the set of --4k, and of its folder. */
export const FOUR_K = "4k";
/** The large set, or that of --4k, must add at least this much over the one before to be worth its bytes. */
const LARGE_GAIN = 1.1;

const CROPS = [
  // 3:5 fills a phone also with the browser bars showing, 4:5 a tablet.
  { name: "mobile", maxViewportWidth: PHONE_MAX_WIDTH, aspect: 0.6, width: 1296, quality: PHONE_QUALITY },
  { name: "tablet", maxViewportWidth: 1023, aspect: 0.8, width: 1440, quality: FULL_QUALITY },
] as const;

/**
 * The sets for a video of `width` x `height`: portrait crops only where the video is wider than
 * the screen (object-fit would hide those sides anyway), and full frames up to 2560, or 3840 with `fourK`. Never upscaled.
 */
export function planAdaptiveSets(width: number, height: number, fourK = false): PlannedSet[] {
  const sets: PlannedSet[] = [];
  const full = (name: string, maxViewportWidth: number | null, target: number, quality: number) => {
    const w = Math.min(target, width);
    sets.push({ name, dir: name, maxViewportWidth, width: w, height: Math.round((w * height) / width), quality });
  };
  for (const crop of CROPS) {
    if (width / height <= crop.aspect * CROP_TOLERANCE) continue;
    const w = Math.min(crop.width, Math.round(height * crop.aspect));
    sets.push({
      name: crop.name,
      dir: crop.name,
      maxViewportWidth: crop.maxViewportWidth,
      maxAspectRatio: crop.aspect,
      width: w,
      height: Math.min(height, Math.round(w / crop.aspect)),
      quality: crop.quality,
    });
  }
  if (sets.length === 0 && width > PHONE_FULL_WIDTH) full("mobile", PHONE_MAX_WIDTH, PHONE_FULL_WIDTH, PHONE_QUALITY);
  const hasLarge = Math.min(LARGE_WIDTH, width) > DESKTOP_WIDTH * LARGE_GAIN;
  full("desktop", hasLarge ? DESKTOP_WIDTH : null, DESKTOP_WIDTH, FULL_QUALITY);
  const hasFourK = fourK && Math.min(FOUR_K_WIDTH, width) > LARGE_WIDTH * LARGE_GAIN;
  if (hasLarge) full("large", hasFourK ? LARGE_WIDTH : null, LARGE_WIDTH, FULL_QUALITY);
  if (hasFourK) full(FOUR_K, null, FOUR_K_WIDTH, FULL_QUALITY);
  return sets;
}

/** A whole frame inside the largest size the crop can have: never upscaled, even sides. */
function wholeSize({ width, height }: Size, crop: (typeof CROPS)[number]): Size {
  const scale = Math.min(1, crop.width / width, Math.round(crop.width / crop.aspect) / height);
  const side = (value: number) => Math.max(2, 2 * Math.floor(Math.round(value * scale) / 2));
  return { width: side(width), height: side(height) };
}

/**
 * Puts the screens' own videos into the sets planned for a main video of `main` size. Each takes the
 * name, folder and selection rule of the crop it replaces, or would replace if the main one had it.
 */
function planOwnVideos(sets: PlannedSet[], main: Size, own: Partial<Record<Screen, Size>>): PlannedSet[] {
  if (!own.mobile && !own.tablet) return sets;
  const portrait = CROPS.flatMap((crop): PlannedSet[] => {
    const { name, maxViewportWidth, aspect, quality } = crop;
    const whole = (size: Size, from: PlannedSet["whole"]): PlannedSet[] => [
      { name, dir: name, maxViewportWidth, maxAspectRatio: aspect, ...size, quality, whole: from },
    ];
    const video = own[name];
    if (video) return whole(wholeSize(video, crop), name);
    const planned = sets.find((set) => set.name === name);
    // The tablet rule also matches phones: without a phone rule they would get the tablet's video.
    if (name === "mobile" && planned?.maxAspectRatio === undefined) {
      const width = Math.min(PHONE_FULL_WIDTH, main.width);
      return whole({ width, height: Math.round((width * main.height) / main.width) }, "main");
    }
    return planned ? [planned] : [];
  });
  return [...portrait, ...sets.filter((set) => !CROPS.some((crop) => crop.name === set.name))];
}

function planSets(widths: [number, number, number]): Omit<FrameSet, "height">[] {
  return BREAKPOINTS.map((bp, i) => ({ ...bp, width: widths[i]!, dir: bp.name }));
}

/**
 * A lighter copy of a set, which the player uses instead of `base` only on a slow connection.
 * It inherits the viewport limits of its base. Mirrors the core's optional manifest field.
 */
export interface LightFrameSet {
  name: string;
  dir: string;
  width: number;
  height: number;
  base: string;
}

export interface PlannedLightSet extends LightFrameSet {
  quality: number;
}

/** A manifest as the CLI writes it: `lightSets` only when there are some. */
export type GeneratedManifest = SequenceManifest & { lightSets?: LightFrameSet[] };

/** Light sets are this fraction of their base: measured to start about 2 s sooner on a slow link. */
const LIGHT_SCALE = 0.6;
/** Narrower than this, a light set would look too soft to be worth its folder. */
const LIGHT_MIN_WIDTH = 320;

const even = (value: number) => 2 * Math.round(value / 2);

/** One light set per set: 0.6 of its size, even, same shape and quality; none under 320 px wide. */
export function planLightSets(sets: PlannedSet[]): PlannedLightSet[] {
  return sets.flatMap((set) => {
    const width = even(set.width * LIGHT_SCALE);
    if (width < LIGHT_MIN_WIDTH) return [];
    const name = `${set.name}-light`;
    return [{ name, dir: name, width, height: even((width * set.height) / set.width), base: set.name, quality: set.quality }];
  });
}

/**
 * Everything to encode for frames of `width` x `height`: the sets, and in adaptive mode (no
 * --widths) their light sets unless --no-light-sets. `own` has the size of each screen's own video.
 */
export function planOutputSets(
  options: Pick<GenerateOptions, "widths" | "quality" | "auto" | "lightSets" | "fourK">,
  width: number,
  height: number,
  own: Partial<Record<Screen, Size>> = {},
): { sets: PlannedSet[]; lightSets: PlannedLightSet[] } {
  const adaptive = options.auto?.sets === true;
  const planned = adaptive
    ? planOwnVideos(planAdaptiveSets(width, height, options.fourK), { width, height }, own)
    : planSets(options.widths).map((set): PlannedSet => {
        const w = Math.min(set.width, width);
        return { ...set, width: w, height: Math.round((w * height) / width), quality: options.quality };
      });
  const sets = options.auto?.quality ? planned : planned.map((set) => ({ ...set, quality: options.quality }));
  return { sets, lightSets: adaptive && options.lightSets !== false ? planLightSets(sets) : [] };
}

export function buildManifest(
  options: Pick<GenerateOptions, "baseUrl">,
  frameCount: number,
  sets: FrameSet[],
  lightSets: LightFrameSet[] = [],
  blockOverscroll = false,
): GeneratedManifest {
  return {
    version: 1,
    frameCount,
    baseUrl: options.baseUrl,
    pattern: "frame-{index}.webp",
    padding: Math.max(4, String(frameCount - 1).length),
    poster: "poster.webp",
    blockOverscroll, // always written, before the long lists, so people find it
    sets,
    ...(lightSets.length > 0 ? { lightSets } : {}),
  };
}
