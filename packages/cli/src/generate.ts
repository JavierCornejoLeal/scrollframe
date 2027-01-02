import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { parseManifest, type FrameSet } from "@scrollframe/core";
import sharp from "sharp";
import { viewAt, zoomLimit, type Edges, type Framing } from "../editor/framing.js";
import { PREVIEW_IMAGES, edgesScale, edgesSize, joinEdges, measureEdges } from "./edges.js";
import { fillGaps } from "./fill.js";
import {
  FOCUS_WITH_WIDTHS,
  FOUR_K,
  FOUR_K_WITH_WIDTHS,
  LARGE_WIDTH,
  SCREENS,
  SCREENS_WITH_WIDTHS,
  UsageError,
  ZOOM_WITH_WIDTHS,
  availableFrames,
  buildManifest,
  framesFor,
  parseDuration,
  parseFrameRate,
  pathOf,
  planOutputSets,
  samplingFps,
  scrollLengthFor,
  type GenerateOptions,
  type GeneratedManifest,
  type LightFrameSet,
  type PlannedSet,
  type Screen,
  type Size,
} from "./options.js";
import { printable } from "./printable.js";
import { startComparison, type Comparison } from "./quality.js";

export interface GenerateResult {
  manifest: GeneratedManifest;
  manifestPath: string;
  bytesBySet: Record<string, number>;
}

type Log = (message: string) => void;
/** Called after each frame is written, with how many are done and how many there will be. */
type Progress = (done: number, total: number) => void;

export function run(
  bin: string,
  args: string[],
  started: (child: ChildProcess) => void = () => {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    started(child);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

/**
 * Where ffmpeg-static says its binary is, or null when the package is missing or the platform
 * is unsupported. The path is returned even if its install script never downloaded the binary.
 */
export function bundledFfmpegPath(): string | null {
  try {
    return (createRequire(import.meta.url)("ffmpeg-static") as string | null) ?? null;
  } catch {
    return null;
  }
}

/** --ffmpeg flag, then FFMPEG_PATH, then the bundled ffmpeg-static binary, then `ffmpeg` on PATH. */
export function resolveFfmpeg(explicit?: string): string {
  if (explicit) return explicit;
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  const bundled = bundledFfmpegPath();
  if (bundled && existsSync(bundled)) return bundled;
  return "ffmpeg";
}

/**
 * True when ffmpeg-static is installed without its binary: its install script did not run,
 * which npm 12+ does by default for every dependency not listed in `allowScripts`.
 */
function bundledBinaryMissing(): boolean {
  const bundled = bundledFfmpegPath();
  return bundled !== null && !existsSync(bundled);
}

/** The ways to get an ffmpeg by hand. `command` is what follows `scrollframe` in the one to copy. */
export const otherFfmpegs = (command: string) =>
  [
    // A second package gives npx another cache entry: the blocked run left one without the binary.
    `  npx --allow-scripts=ffmpeg-static -p "@scrollframe/cli" -p ffmpeg-static scrollframe ${command}`,
    "  npm install-scripts approve ffmpeg-static && npm rebuild ffmpeg-static   (installed in a project)",
    "  install ffmpeg on your system, or pass --ffmpeg <path>",
  ].join("\n");

export function ffmpegNotFoundMessage(ffmpeg: string, bundledBinaryBlocked: boolean, command = "<video>"): string {
  if (!bundledBinaryBlocked) return `ffmpeg not found ("${ffmpeg}"). Install ffmpeg or pass --ffmpeg <path>.`;
  return [
    "ffmpeg not found. The ffmpeg bundled with scrollframe (ffmpeg-static) was not downloaded, usually because",
    "its install script was blocked (npm 12+ blocks dependency install scripts by default). Fix it with one of:",
    "",
    otherFfmpegs(command),
  ].join("\n");
}

/** ffmpeg could not be started. The CLI, which knows what was typed, says it with `messageFor`. */
export class FfmpegNotFound extends UsageError {
  constructor(
    private readonly ffmpeg: string,
    private readonly blocked: boolean,
  ) {
    super(ffmpegNotFoundMessage(ffmpeg, blocked));
  }
  messageFor(command: string): string {
    return ffmpegNotFoundMessage(this.ffmpeg, this.blocked, command);
  }
}

const OWNED_ENTRIES = ["manifest.json", "mobile", "tablet", "desktop"];
const LARGE = "large"; // came after the others
/** Of --4k, the last to come. Folders with these names may be older than it, so a sequence's are only those in its manifest. */
const FOUR_K_NAMES = [FOUR_K, `${FOUR_K}-light`];
/** Every name that a sequence can have in its folder. */
const NAMES = [...OWNED_ENTRIES, LARGE, ...[...OWNED_ENTRIES.slice(1), LARGE].map((name) => `${name}-light`), ...FOUR_K_NAMES];
/** What a system leaves in any folder. */
const isLitter = (file: string) => file.startsWith("._") || [".ds_store", "thumbs.db", "desktop.ini"].includes(file.toLowerCase());

/** Something in the output with a name of a sequence. An `empty` folder can be used by anyone. */
interface Entry {
  name: string;
  whose: "sequence" | "empty" | "user";
  /** What makes a folder the user's. Empty when it is not a folder or cannot be read. */
  foreign: string[];
}

/** The manifest of an output, or null when it is not one of a sequence: a web app has a manifest.json too. */
async function readSequence(out: string): Promise<{ sets: { dir: string }[]; lightSets?: unknown } | null> {
  try {
    // Some editors save a byte order mark, which JSON.parse refuses.
    const manifest = JSON.parse((await readFile(join(out, "manifest.json"), "utf8")).replace(/^\uFEFF/, ""));
    const { frameCount, sets } = manifest;
    return typeof frameCount === "number" && Array.isArray(sets) && sets.every((set) => typeof set?.dir === "string") ? manifest : null;
  } catch {
    return null;
  }
}

/** Whose an entry of the output is, by what it has and not by its name, or null when there is none. */
async function whoseIs(out: string, name: string): Promise<Entry | null> {
  const users = (foreign: string[] = []): Entry => ({ name, whose: "user", foreign });
  // Asked by name instead of listing `out`: the system knows whether case matters.
  const found = await lstat(join(out, name)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  });
  if (!found) return null;
  if (name === "manifest.json") return found.isFile() && (await readSequence(out)) ? { name, whose: "sequence", foreign: [] } : users();
  if (!found.isDirectory()) return users();
  const files = await readdir(join(out, name), { withFileTypes: true }).catch(() => null);
  if (!files) return users();
  let whose: Entry["whose"] = "empty";
  const foreign: string[] = [];
  for (const file of files) {
    if (file.isFile() && /^(frame-\d+|poster)\.webp$/.test(file.name)) whose = "sequence";
    else if (!file.isFile() || !isLitter(file.name)) foreign.push(file.name);
  }
  return foreign.length > 0 ? users(foreign.sort()) : { name, whose, foreign };
}

async function entriesOf(out: string): Promise<Entry[]> {
  if (existsSync(out) && !(await stat(out)).isDirectory()) throw new UsageError(`Output path is not a folder: ${out}`);
  const entries = (await Promise.all(NAMES.map((name) => whoseIs(out, name)))).filter((entry) => entry !== null);
  // Other programs export images named like frames too. Every version that made the newer folders also wrote a manifest.
  if (!entries.some(({ name, whose }) => name === "manifest.json" && whose === "sequence")) {
    for (const entry of entries) if (entry.whose === "sequence" && !OWNED_ENTRIES.includes(entry.name)) entry.whose = "user";
  }
  if (entries.some(({ name }) => FOUR_K_NAMES.includes(name))) {
    const sequence = await readSequence(out);
    const listed = [sequence?.sets, sequence?.lightSets].flatMap((sets) => (Array.isArray(sets) ? sets.map((set) => set?.dir) : []));
    for (const entry of entries) if (entry.whose === "sequence" && FOUR_K_NAMES.includes(entry.name) && !listed.includes(entry.name)) entry.whose = "user";
  }
  return entries;
}

/** The entries of a sequence that `out` already contains. */
export async function findSequence(out: string): Promise<string[]> {
  return (await entriesOf(out)).filter(({ whose }) => whose === "sequence").map(({ name }) => name);
}

/** What the output is checked for: the frames of the main video, and the screens' own videos, once their sizes are known. */
type OutputOptions = Pick<GenerateOptions, "input" | "out" | "force" | "widths" | "quality" | "auto" | "lightSets" | "fourK" | Screen>;
type OwnSizes = Partial<Record<Screen, Size>>;

/** The names the new sequence takes. Until the sizes are known, only those it takes whatever they are. */
function neededNames(options: OutputOptions, frame?: Size, own: OwnSizes = {}): string[] {
  // The smallest portrait video gives the fewest sets, and any other one gives those too.
  const smallest: Size = { width: 2, height: 4 };
  const { width, height } = frame ?? smallest;
  const videos: OwnSizes = {};
  for (const screen of SCREENS) if (options[screen] !== undefined) videos[screen] = own[screen] ?? smallest;
  const { sets, lightSets } = planOutputSets(options, width, height, videos);
  return ["manifest.json", ...sets.map(({ dir }) => dir), ...lightSets.map(({ dir }) => dir)];
}

/** Refuses what would lose something of the user's: one of the videos, or whatever has a name that is needed. */
async function refuseLoss(entries: Entry[], options: OutputOptions, needed: string[]): Promise<void> {
  const videos = [options.input, ...SCREENS.flatMap((screen) => options[screen] ?? [])];
  for (const { name, whose, foreign } of entries) {
    if (whose === "user" && !needed.includes(name)) continue; // it stays where it is
    const replaced = join(options.out, name);
    // Real paths, as the system writes them: neither links nor case can hide it.
    const folder = await realpath(replaced).catch(() => null); // a broken link has nothing inside
    for (const video of videos) {
      if (folder === null || !(await realpath(video).catch(() => "")).startsWith(folder + sep)) continue;
      throw new UsageError(
        `The video ${video} is inside ${replaced}, a folder that the new frames replace, so it would be deleted. Move the video or choose another folder with -o.`,
      );
    }
    if (whose !== "user") continue;
    const other = "choose another folder with -o.";
    if (name === "manifest.json") throw new UsageError(`${replaced} is not Scrollframe's, and the new frames need that name. C${other.slice(1)}`);
    if (foreign.length === 0) throw new UsageError(`${replaced} is not Scrollframe's, and the new frames need that name. Move it or ${other}`);
    const more = foreign.length > 3 ? ` and ${foreign.length - 3} more` : "";
    const files = foreign.slice(0, 3).map((file) => printable(file)).join(", ") + more;
    throw new UsageError(`${replaced} has files that are not Scrollframe's (${files}), and the new frames need that name. Move them or ${other}`);
  }
}

/** Refuses an output where the new frames would replace something of the user's, as far as it is known from the sizes given. */
export async function checkOutside(options: OutputOptions, frame?: Size, own?: OwnSizes): Promise<void> {
  // An output that cannot be read is told where it is about to be replaced.
  await refuseLoss(await entriesOf(options.out).catch(() => []), options, neededNames(options, frame, own));
}

/**
 * The outermost folder that has to be made for `out`, or null when it exists. Not what mkdir returns:
 * on Windows that is a `\\\\?\\` path, which cannot be compared with others.
 */
function firstMissing(out: string): string | null {
  let missing: string | null = null;
  for (let folder = resolve(out); !existsSync(folder) && folder !== dirname(folder); folder = dirname(folder)) missing = folder;
  return missing;
}

/** Removes the folders this run made for the output, from `out` up to `first`, as long as they are empty. */
async function removeEmpty(out: string, first: string): Promise<void> {
  const top = resolve(first);
  for (let folder = resolve(out); folder.startsWith(top); folder = dirname(folder)) {
    try {
      await rmdir(folder); // fails on a folder with something in it
    } catch {
      return;
    }
  }
}

/**
 * The same, refusing to replace a sequence without --force. Resolves with what the new sequence replaces,
 * and with whether something of the user's has a name that it may need.
 */
async function checkOutput(options: OutputOptions, frame?: Size, own?: OwnSizes): Promise<{ previous: string[]; doubt: boolean }> {
  const { out, force } = options;
  const entries = await entriesOf(out);
  const needed = neededNames(options, frame, own);
  await refuseLoss(entries, options, needed);
  if (!force && entries.some(({ whose }) => whose === "sequence")) {
    throw new UsageError(`${out} already contains a sequence. Use --force to overwrite it.`);
  }
  // An empty folder is in the way too: Windows does not rename over it.
  const replaced = entries.filter(({ name, whose }) => whose === "sequence" || (whose === "empty" && needed.includes(name)));
  return { previous: replaced.map(({ name }) => name), doubt: entries.some(({ whose }) => whose === "user") };
}

/** The `blockOverscroll` a user turned on by hand in the sequence about to be replaced; false without a valid one. */
async function previousBlockOverscroll(out: string): Promise<boolean> {
  try {
    return parseManifest(await readSequence(out)).blockOverscroll === true;
  } catch {
    return false;
  }
}

export interface SwapFs {
  rename: typeof rename;
  rm: typeof rm;
}

/**
 * Moves a fully generated staging folder into `out`. The previous sequence is first moved
 * aside (same filesystem, so renames are atomic) and restored if any step fails.
 * Only scrollframe-owned entries are touched; unrelated files in `out` are never removed.
 * The backup is deleted only once the swap or the full restore has succeeded; if the
 * restore itself fails (e.g. EBUSY/EPERM on Windows), it is kept and its path reported.
 */
export async function swapIntoPlace(
  out: string,
  staging: string,
  previous: string[],
  fs: SwapFs = { rename, rm },
  what: "sequence" | "videos" = "sequence",
): Promise<void> {
  const backup = await mkdtemp(join(out, ".scrollframe-old-"));
  const movedAside: string[] = [];
  const movedIn: string[] = [];
  try {
    for (const entry of previous) {
      await fs.rename(join(out, entry), join(backup, entry));
      movedAside.push(entry);
    }
    for (const entry of (await readdir(staging)).sort()) {
      await fs.rename(join(staging, entry), join(out, entry));
      movedIn.push(entry);
    }
  } catch (error) {
    let restored = true;
    for (const entry of movedIn) {
      try {
        await fs.rm(join(out, entry), { recursive: true, force: true });
      } catch {
        restored = false;
      }
    }
    for (const entry of movedAside) {
      try {
        await fs.rename(join(backup, entry), join(out, entry));
      } catch {
        restored = false;
      }
    }
    if (!restored) {
      throw new Error(
        `Could not replace the ${what} (${(error as Error).message}). The previous ${what} ${what === "videos" ? "are" : "is"} kept in ${backup}.`,
      );
    }
    await rm(backup, { recursive: true, force: true });
    throw error;
  }
  await rm(backup, { recursive: true, force: true });
}

/** What each folder is encoded from: a light set is cut like its base, then made smaller. */
interface Encoding extends Size {
  name: string;
  dir: string;
  quality: number;
  /** The set that a lighter one replaces. */
  base?: string;
  /** The part of the frame it shows, or null for all of it. */
  crop: (Framing & { screen: Screen }) | null;
  /** The video it is made from, and its real path. */
  file: string;
  path: string;
}

interface RawFrame {
  data: Buffer;
  width: number;
  height: number;
}

/**
 * What adaptive sets are cut from: a 16:9 frame this wide keeps the 2160 px of height that the
 * 1296 px 3:5 phone crop needs, and covers the widest set.
 */
const ADAPTIVE_SOURCE_WIDTH = 3840;

const scaleTo = (width: number) => `scale='min(${width},iw)':-2:flags=lanczos`;
/** The frames every adaptive set is planned and cut from. */
export const ADAPTIVE_SCALE = scaleTo(ADAPTIVE_SOURCE_WIDTH);

export const INTERRUPTS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** Only unwinds into the `finally` of generateSequence, which removes staging and re-raises the signal. */
const interrupted = (signal: NodeJS.Signals): Error => new Error(`Interrupted by ${signal}.`);

interface Interruption {
  /** The signal received, once one arrives. */
  readonly signal: NodeJS.Signals | null;
  /** Stops listening: a later signal then acts at once. */
  stop(): void;
}

/**
 * A signal only stops ffmpeg and records itself. Removing staging right away would race the frames
 * still being encoded on other threads, which can write into it afterwards; the caller removes it
 * once nothing writes any more, then re-raises the signal. A second signal acts at once.
 */
export function watchInterrupts(child: () => ChildProcess | null): Interruption {
  let received: NodeJS.Signals | null = null;
  const stop = () => {
    for (const signal of INTERRUPTS) process.off(signal, interrupt);
  };
  const interrupt = (signal: NodeJS.Signals) => {
    stop();
    received = signal;
    child()?.kill();
  };
  for (const signal of INTERRUPTS) process.on(signal, interrupt);
  return {
    get signal() {
      return received;
    },
    stop,
  };
}

/** Splits ffmpeg's stream of PPM images: each is `P6 <width> <height> 255` and then its RGB bytes. */
async function* readPpm(stream: AsyncIterable<Buffer>): AsyncGenerator<RawFrame> {
  let header = Buffer.alloc(0);
  let frame: RawFrame | null = null;
  let filled = 0;
  for await (let chunk of stream) {
    while (chunk.length > 0) {
      if (!frame) {
        const before = header.length;
        header = Buffer.concat([header, chunk.subarray(0, 64)]);
        const match = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(header.toString("latin1"));
        if (!match) {
          if (header.length >= 64) throw new Error("ffmpeg returned an unexpected image format.");
          chunk = chunk.subarray(header.length - before);
          continue;
        }
        const [width, height] = [Number(match[1]), Number(match[2])];
        frame = { width, height, data: Buffer.allocUnsafe(width * height * 3) };
        filled = 0;
        chunk = chunk.subarray(match[0].length - before);
        header = Buffer.alloc(0);
      }
      const take = Math.min(chunk.length, frame.data.length - filled);
      chunk.copy(frame.data, filled, 0, take);
      filled += take;
      chunk = chunk.subarray(take);
      if (filled === frame.data.length) {
        yield frame;
        frame = null;
      }
    }
  }
}

/** Starts ffmpeg on `amount` frames of a video, given as they come instead of saved first: two minutes of 4K as PNG files would be gigabytes. */
export function extractFrames(ffmpeg: string, input: string, filter: string, amount: number) {
  const child = spawn(
    ffmpeg,
    [
      "-hide_banner",
      "-loglevel", "error",
      "-i", input,
      "-vf", filter,
      "-frames:v", String(amount),
      "-f", "image2pipe",
      "-c:v", "ppm",
      "-pix_fmt", "rgb24",
      "pipe:1",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
  const ended = new Promise<{ code: number; stderr: string }>((resolve) => {
    child.on("error", (error) => {
      stderr += error.message;
      resolve({ code: 1, stderr });
    });
    child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
  });
  return { child, frames: readPpm(child.stdout), ended };
}

/** A screen's own video. The same file given for two screens is one source, extracted once. */
interface Source {
  file: string;
  /** Where the file really is: tells whether two paths are the same video. */
  path: string;
  screens: Screen[];
}

/** What ffmpeg decodes from a video, as players show it (rotation applied). */
interface Decoded extends Size {
  frames: number;
  /** Seconds from the first frame to the end of the last one. */
  duration: number;
}

/**
 * Decodes the whole video to count its frames. The metadata only has a rounded duration and rate, and
 * sampling with them can come out a frame short, which sets sharing a frame count cannot afford.
 * null when ffmpeg cannot read it.
 */
export async function decode(
  ffmpeg: string,
  file: string,
  started: (child: ChildProcess) => void,
  output: string[] = [],
): Promise<Decoded | null> {
  // framecrc prints one line per frame with its timestamp, in the time base of the video.
  const { code, stdout } = await run(
    ffmpeg,
    ["-hide_banner", "-loglevel", "error", "-i", file, "-an", "-sn", "-dn", ...output, "-enc_time_base", "-1", "-f", "framecrc", "pipe:1"],
    started,
  );
  const base = /^#tb 0: (\d+)\/(\d+)/m.exec(stdout);
  const size = /^#dimensions 0: (\d+)x(\d+)/m.exec(stdout);
  const times = Array.from(stdout.matchAll(/^0,\s*-?\d+,\s*(-?\d+),/gm), (match) => Number(match[1]));
  if (code !== 0 || !base || !size || times.length === 0) return null;
  const frames = times.length;
  const span = ((times[frames - 1]! - times[0]!) * Number(base[1])) / Number(base[2]);
  // The last frame lasts as long as the average one.
  return { width: Number(size[1]), height: Number(size[2]), frames, duration: frames > 1 ? (span * frames) / (frames - 1) : 0 };
}

/** Exactly `count` frames spread over the video. ffmpeg may end one early: tpad then repeats the last. */
const exactly = (count: number, duration: number) => `fps=${samplingFps(count, duration)},tpad=stop=${count}:stop_mode=clone`;

/** How many frames to take from the main video, and the ffmpeg filter that takes them. */
interface Sampling {
  frames: number;
  filter: string;
}

const flagsOf = (source: Source) => source.screens.map((screen) => `--${screen}`).join(" and ");

/**
 * Checks the screens' own videos before anything is written: readable, and with frames enough for
 * the main video's count. When nobody asked for that count (`auto`), it is lowered to what they have.
 * Logs what the person may want to know. Resolves with each one decoded and the main video's sampling.
 */
async function readSources(
  sources: Source[],
  main: Sampling & { file: string; path: string; duration: number; auto: boolean },
  ffmpeg: string,
  log: Log,
): Promise<{ read: Map<Source, Decoded>; sampling: Sampling }> {
  const read = new Map<Source, Decoded>();
  let sampling: Sampling = { frames: main.frames, filter: main.filter };
  if (sources.length === 0) return { read, sampling };
  let child: ChildProcess | null = null;
  const interruption = watchInterrupts(() => child);
  const decodeFile = async (file: string, output?: string[]) => {
    const started = (process: ChildProcess) => {
      child = process;
      if (interruption.signal) process.kill();
    };
    const decoded = await decode(ffmpeg, file, started, output);
    if (interruption.signal) throw interrupted(interruption.signal);
    return decoded;
  };
  try {
    for (const source of sources) {
      log(`Reading ${source.file}...`);
      const decoded = await decodeFile(source.file);
      if (!decoded) throw new UsageError(`Could not read the ${flagsOf(source)} video: ${source.file}`);
      read.set(source, decoded);
    }
    const others = sources.filter((source) => source.path !== main.path);
    const fewest = Math.min(...others.map((source) => read.get(source)!.frames));
    if (fewest < main.frames) {
      // The main video can also come out short of what its metadata says: count what it will really give.
      const given = await decodeFile(main.file, ["-vf", main.filter, "-frames:v", String(main.frames)]);
      const needed = given?.frames ?? main.frames;
      const short = others.find((source) => read.get(source)!.frames < needed);
      if (short && main.auto && fewest >= 2) {
        const limit = others.find((source) => read.get(source)!.frames === fewest)!;
        // Its metadata may be off, and a frame less here would break the count: sample what it really has.
        const whole = await decodeFile(main.file);
        if (!whole) throw new UsageError(`Could not read the video: ${main.file}`);
        sampling = { frames: fewest, filter: exactly(fewest, whole.duration) };
        log(`Using ${fewest} frames: ${limit.file} has no more.`);
      } else if (short) {
        const { frames } = read.get(short)!;
        const fix = fewest < 2 ? "Use a longer video." : `Use a longer video or --frames ${fewest}.`;
        throw new UsageError(
          `The ${flagsOf(short)} video (${short.file}) only has ${frames} ${frames === 1 ? "frame" : "frames"}, and every screen needs ${needed}. ${fix}`,
        );
      }
    }
    for (const source of others) {
      const { duration } = read.get(source)!;
      // In hundredths, as printed: exactly 10% must not depend on rounding.
      const [own, reference] = [Math.round(duration * 100), Math.round(main.duration * 100)];
      if (Math.abs(own - reference) * 10 > reference) {
        log(
          `The ${flagsOf(source)} video (${source.file}) lasts ${duration.toFixed(2)}s and the main one ${main.duration.toFixed(2)}s: the scenes may not match.`,
        );
      }
    }
    for (const source of sources) {
      const { width, height } = read.get(source)!;
      const warn = (screen: Screen, shape: string, devices: string) =>
        log(`Warning: the --${screen} video (${source.file}) is ${width}x${height}, wider than ${shape}: ${devices} will only show its centre.`);
      if (source.screens.includes("mobile") && width > height) warn("mobile", "tall", "phones");
      if (source.screens.includes("tablet") && width * 3 > height * 4) warn("tablet", "4:3", "tablets");
    }
    return { read, sampling };
  } finally {
    interruption.stop();
    if (interruption.signal) process.kill(process.pid, interruption.signal);
  }
}

/** Finds ffmpeg and reads what it says about a video. */
export async function probeVideo(
  input: string,
  explicitFfmpeg?: string,
  started?: (child: ChildProcess) => void,
): Promise<{ ffmpeg: string; duration: number; rate: number | null }> {
  const ffmpeg = resolveFfmpeg(explicitFfmpeg);
  let probe: { code: number; stderr: string };
  try {
    probe = await run(ffmpeg, ["-hide_banner", "-i", input], started);
  } catch {
    // Only the automatic fallback can be explained by a blocked ffmpeg-static install.
    const fellBack = !explicitFfmpeg && !process.env.FFMPEG_PATH;
    throw new FfmpegNotFound(ffmpeg, fellBack && bundledBinaryMissing());
  }
  const duration = parseDuration(probe.stderr);
  if (duration === null) throw new UsageError(`Could not read the video duration of ${input}.`);
  return { ffmpeg, duration, rate: parseFrameRate(probe.stderr) };
}

type Zooms = Partial<Record<Screen, Pick<Framing, "zoom" | "gaps">>>;

/**
 * How much each crop can really be zoomed out in this video, never more than looks right: looks at the
 * main video before anything is written, unless `measured` already has what is needed. Says what it lowered.
 */
async function limitZooms(
  options: GenerateOptions,
  main: { ffmpeg: string; duration: number; rate: number | null },
  measured: Edges | undefined,
  log: Log,
): Promise<Zooms> {
  const asked = SCREENS.filter((screen) => options[screen] === undefined && (options.zoomOut?.[screen] ?? 0) > 0);
  const zooms: Zooms = {};
  if (asked.length === 0) return zooms;
  const { ffmpeg, duration, rate } = main;
  let child: ChildProcess | null = null;
  const interruption = watchInterrupts(() => child);
  const started = (process: ChildProcess) => {
    child = process;
    if (interruption.signal) process.kill();
  };
  const check = () => {
    if (interruption.signal) throw interrupted(interruption.signal);
  };
  try {
    const frame = await decode(ffmpeg, options.input, started, ["-vf", ADAPTIVE_SCALE, "-frames:v", "1"]);
    check();
    if (!frame) throw new UsageError(`Could not read the video: ${options.input}`);
    const { sets } = planOutputSets(options, frame.width, frame.height);
    const crops = asked.flatMap((screen) => {
      const set = sets.find(({ name, maxAspectRatio }) => name === screen && maxAspectRatio !== undefined);
      return set ? [{ screen, set }] : [];
    });
    if (crops.length === 0) return zooms;
    let edges = measured;
    if (!edges) {
      log("Checking how far this video can be zoomed out...");
      const amount = Math.min(PREVIEW_IMAGES, availableFrames(duration, rate));
      const size = edgesSize(frame);
      const { child: ffmpegChild, frames, ended } = extractFrames(ffmpeg, options.input, `fps=${samplingFps(amount, duration)},${edgesScale(size)}`, amount);
      started(ffmpegChild);
      const images: Uint16Array[] = [];
      for await (const { data } of frames) images.push(measureEdges(data, size));
      const { code, stderr } = await ended;
      check();
      if (code !== 0) throw new Error(`ffmpeg failed:\n${stderr}`);
      edges = joinEdges(images, size.width);
    }
    for (const { screen, set } of crops) {
      const wanted = options.zoomOut![screen];
      const { limit, gaps } = zoomLimit(edges, frame, set, pathOf(options.focus?.[screen]));
      zooms[screen] = { zoom: Math.min(wanted, limit), gaps };
      const devices = screen === "mobile" ? "phones" : "tablets";
      if (limit === 0) log(`Without --zoom-out on ${devices}: it would not look right in this video.`);
      else if (limit < wanted) log(`--zoom-out is ${limit}% on ${devices} instead of ${wanted}%: more would not look right in this video.`);
    }
    return zooms;
  } finally {
    interruption.stop();
    if (interruption.signal) process.kill(process.pid, interruption.signal);
  }
}

/** Each frame with whether it is the last one, which is only known once there are no more. */
async function* withLast(frames: AsyncIterable<RawFrame>): AsyncGenerator<{ frame: RawFrame; last: boolean }> {
  let held: RawFrame | null = null;
  for await (const frame of frames) {
    if (held) yield { frame: held, last: false };
    held = frame;
  }
  if (held) yield { frame: held, last: true };
}

/** `measured` is what `--zoom-out` is limited by, when the caller has already looked at the video. */
export async function generateSequence(
  options: GenerateOptions,
  log: Log = () => {},
  onProgress: Progress = () => {},
  measured?: Edges,
): Promise<GenerateResult> {
  if (!existsSync(options.input)) throw new UsageError(`Video not found: ${options.input}`);
  const adaptive = options.auto?.sets === true;
  const mainPath = await realpath(options.input);
  const sources: Source[] = [];
  for (const screen of SCREENS) {
    const file = options[screen];
    if (file === undefined) continue;
    if (!adaptive) throw new UsageError(SCREENS_WITH_WIDTHS);
    if (!existsSync(file)) throw new UsageError(`--${screen} video not found: ${file}`);
    const path = await realpath(file);
    const same = sources.find((source) => source.path === path);
    if (same) same.screens.push(screen);
    else sources.push({ file, path, screens: [screen] });
  }
  if (options.focus && !adaptive) throw new UsageError(FOCUS_WITH_WIDTHS);
  if (options.zoomOut && !adaptive) throw new UsageError(ZOOM_WITH_WIDTHS);
  if (options.fourK && !adaptive) throw new UsageError(FOUR_K_WITH_WIDTHS);
  await checkOutside(options);
  const { ffmpeg, duration, rate } = await probeVideo(options.input, options.ffmpeg);

  // Asking for more frames than the source has only duplicates frames (more bytes, no smoother motion).
  const available = availableFrames(duration, rate);
  const autoFrames = options.auto?.frames === true;
  const planned = autoFrames ? framesFor(duration, available) : Math.min(options.frames, available);
  if (planned < 2) throw new UsageError("The video produced fewer than 2 frames.");
  if (!autoFrames && planned < options.frames) {
    log(`The video only has ${planned} frames; extracting ${planned} instead of ${options.frames}.`);
  }

  const { doubt } = await checkOutput(options);
  const scale = adaptive ? ADAPTIVE_SCALE : scaleTo(options.widths[2]);
  let size: Size | undefined;
  if (doubt && adaptive) {
    // Whether the user's things are in the way depends on the size of the video: only then is it looked at first.
    const measured = await decode(ffmpeg, options.input, () => {}, ["-vf", scale, "-frames:v", "1"]);
    if (!measured) throw new UsageError(`Could not read the video: ${options.input}`);
    size = measured;
    await checkOutside(options, size);
  }
  const { read, sampling } = await readSources(
    sources,
    {
      file: options.input,
      path: mainPath,
      duration,
      frames: planned,
      filter: `fps=${samplingFps(planned, duration)}`,
      auto: autoFrames,
    },
    ffmpeg,
    log,
  );
  const { frames, filter } = sampling;
  const own: Partial<Record<Screen, Size>> = {};
  for (const [source, decoded] of read) for (const screen of source.screens) own[screen] = decoded;
  if (size && sources.length > 0) await checkOutside(options, size, own);
  const zooms = await limitZooms(options, { ffmpeg, duration, rate }, measured, log);
  const firstMade = firstMissing(options.out);
  await mkdir(options.out, { recursive: true });
  // Everything is written here first, so a failure never leaves a half-replaced sequence.
  const staging = await mkdtemp(join(options.out, ".scrollframe-new-"));
  let extracting: ChildProcess | null = null;
  let comparison: Comparison | null = null;
  let comparing: ChildProcess | null = null;
  const interruption = watchInterrupts(() => {
    comparing?.kill(); // both can be running while it gets ready to compare
    return extracting;
  });
  const startedComparing = (child: ChildProcess) => {
    comparing = child;
    child.on("exit", () => (comparing = null));
    if (interruption.signal) child.kill();
  };

  try {
    const base = buildManifest(options, frames, []);
    let sets: FrameSet[] = [];
    let lightSets: LightFrameSet[] = [];
    let encodings: Encoding[] = [];
    const bytesBySet: Record<string, number> = {};
    const encode = async (frame: RawFrame, index: number, last: boolean, into: Encoding[]): Promise<void> => {
      const { data, width, height } = frame;
      const widened = new Map<Screen, RawFrame>(); // shared by a set and its light set
      const file = base.pattern.replace("{index}", String(index).padStart(base.padding, "0"));
      // One set after another: the frames themselves are what runs in parallel.
      for (const set of into) {
        let image = sharp(data, { raw: { width, height, channels: 3 } });
        if (set.crop) {
          const { screen } = set.crop;
          // The last frame is where the movement ends, also when the video gives fewer than planned.
          const view = viewAt(frame, set.crop, last ? 1 : index / (frames - 1));
          if (view.above + view.below > 0) {
            const whole = widened.get(screen) ?? fillGaps(frame, view);
            widened.set(screen, whole);
            image = sharp(whole.data, { raw: { width: whole.width, height: whole.height, channels: 3 } });
          } else {
            image = image.extract({ left: view.left, top: view.top, width: view.width, height: view.height });
          }
        }
        const target = join(staging, set.dir, file);
        const resized = image.resize({ width: set.width, height: set.height, fit: "fill" });
        await comparison?.keep(set, index, () => resized.clone().raw().toBuffer());
        const info = await resized
          .webp(
            options.lossless
              ? { lossless: true, effort: 6 }
              : { quality: set.quality, effort: adaptive ? 4 : 6, smartSubsample: true },
          )
          .toFile(target);
        if (index === 0) await copyFile(target, join(staging, set.dir, base.poster));
        bytesBySet[set.name] = (bytesBySet[set.name] ?? 0) + info.size;
      }
    };

    // Every video gives the same number of frames.
    const total = frames * (1 + sources.filter((source) => source.path !== mainPath).length);
    let done = 0;
    const parallel = Math.max(2, Math.min(6, availableParallelism() - 1));
    /**
     * Extracts `amount` frames of a video and encodes each into the sets made from it. `first` gets the
     * first frame, whose size is the one ffmpeg really gives. Resolves with the number of frames.
     */
    const extract = async (
      input: string,
      sampling: string,
      amount: number,
      into: () => Encoding[],
      first?: (frame: RawFrame) => Promise<void>,
    ): Promise<number> => {
      const { child, frames: extracted, ended } = extractFrames(ffmpeg, input, `${sampling},${scale}`, amount);
      extracting = child;
      if (interruption.signal) child.kill();

      const working = new Set<Promise<void>>();
      let failure: unknown;
      let count = 0;
      try {
        for await (const { frame, last } of withLast(extracted)) {
          if (count === 0) await first?.(frame);
          const work = encode(frame, count++, last, into())
            .then(() => onProgress(++done, total))
            .catch((error: unknown) => {
              failure ??= error;
            })
            .finally(() => working.delete(work));
          working.add(work);
          if (working.size >= parallel) await Promise.race(working);
          if (failure || interruption.signal) break;
          if (amount > 300 && count < amount && count % Math.ceil(amount / 4) === 0) log(`  ${count} of ${amount} frames...`);
        }
      } finally {
        await Promise.all(working); // nothing may still write into staging when it is removed
        if (failure || interruption.signal) child.kill();
      }
      if (interruption.signal) throw interrupted(interruption.signal);
      if (failure) throw failure;
      const { code, stderr } = await ended;
      if (code !== 0) throw new Error(`ffmpeg failed:\n${stderr}`);
      return count;
    };

    log(`Extracting ${frames} frames from ${duration.toFixed(2)}s of video...`);
    const mainEncodings = () => encodings.filter((set) => set.path === mainPath);
    const count = await extract(options.input, filter, frames, mainEncodings, async (frame) => {
      size = frame;
      const planned = planOutputSets(options, frame.width, frame.height, own);
      if (options.fourK && !planned.sets.some(({ name }) => name === FOUR_K)) {
        log(`Without --4k: this video is ${frame.width} px wide, and that size is for those clearly wider than ${LARGE_WIDTH} px.`);
      }
      const encodingOf = (set: { name: string; dir: string; quality: number; base?: string } & Size, cut: PlannedSet): Encoding => {
        const video = sources.find((source) => source.screens.some((screen) => screen === cut.whole));
        const { file, path } = video ?? { file: options.input, path: mainPath };
        const screen = SCREENS.find((name) => name === cut.name);
        const crop =
          screen && cut.maxAspectRatio !== undefined && !cut.whole
            ? { screen, shape: cut, focus: pathOf(options.focus?.[screen]), zoom: 0, gaps: { top: 0, bottom: 0 }, ...zooms[screen] }
            : null;
        return { ...set, crop, file, path };
      };
      encodings = [
        ...planned.sets.map((set) => encodingOf(set, set)),
        ...planned.lightSets.map((set) => encodingOf(set, planned.sets.find((s) => s.name === set.base)!)),
      ];
      sets = planned.sets.map(({ quality: _quality, whole: _whole, ...set }): FrameSet => set);
      lightSets = planned.lightSets.map(({ quality: _quality, ...set }): LightFrameSet => set);
      for (const set of encodings) await mkdir(join(staging, set.dir), { recursive: true });
      comparison = await startComparison(ffmpeg, options.out, encodings, frames, options.lossless, startedComparing);
    });
    if (count < 2) throw new UsageError("The video produced fewer than 2 frames.");

    for (const [source, decoded] of read) {
      if (source.path === mainPath) continue; // its frames were already there
      log(`Extracting ${count} frames from ${source.file}...`);
      const given = await extract(source.file, exactly(count, decoded.duration), count, () => encodings.filter((set) => set.path === source.path));
      if (given !== count) {
        throw new UsageError(`The ${flagsOf(source)} video (${source.file}) gave ${given} frames instead of ${count}.`);
      }
    }

    const manifest: GeneratedManifest = {
      ...buildManifest(options, count, sets, lightSets, await previousBlockOverscroll(options.out)),
      padding: base.padding, // the one the files were named with
      // Every CLI run: the duration is known whatever decided the frames and sizes. API callers without `auto` keep 0.4.0's manifest.
      ...(options.auto ? { scrollLength: scrollLengthFor(duration) } : {}),
    };
    await writeFile(join(staging, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    // Again: making the frames takes minutes, and something of the user's may be there now.
    const { previous } = await checkOutput(options, size, own);
    if (interruption.signal) throw interrupted(interruption.signal);
    await swapIntoPlace(options.out, staging, previous);
    const result = { manifest, manifestPath: join(options.out, "manifest.json"), bytesBySet };

    // The sequence is complete and in its place: a signal from here on only skips the rest.
    const frameFile = (set: { dir: string }, index: number) => join(options.out, set.dir, base.pattern.replace("{index}", String(index).padStart(base.padding, "0")));
    // Assigned in a callback, which the compiler does not see.
    const quality = (await (comparison as Comparison | null)?.measure(frameFile, count, () => interruption.signal !== null)) ?? null;
    if (interruption.signal) return result;
    const several = sources.some((source) => source.path !== mainPath);
    const column = Math.max(8, ...encodings.map((set) => set.name.length));
    for (const set of encodings) {
      const size = ((bytesBySet[set.name] ?? 0) / 1024 / 1024).toFixed(1);
      const figure = quality ? `  quality ${quality.get(set.name)}/100` : "";
      log(`  ${set.name.padEnd(column)} ${set.width}x${set.height}  ${size} MB${figure}${several ? `  from ${set.file}` : ""}`);
    }
    if (lightSets.length > 0) log("  (*-light: used instead of their set only on a slow connection)");
    if (quality) {
      const light = lightSets.length > 0 ? ". *-light: to the set they replace" : "";
      log(`  (quality: how close each size is to the video at that same size, measured with VMAF; 100 is identical${light})`);
    }
    const crops = encodings.flatMap(({ name, crop }) => (crop?.screen === name ? [crop] : []));
    if (options.focus) {
      const centres = crops
        .map(({ screen, focus: [start, end] }) => (start === end ? `${screen} on ${start}%` : `${screen} from ${start}% to ${end}%`))
        .join(", ");
      log(centres ? `  (crops centred by --focus: ${centres})` : "  (--focus had nothing to move: no set is a crop)");
    }
    if (options.zoomOut) {
      const zoomed = crops.filter(({ zoom }) => zoom > 0).map(({ screen, zoom }) => `${screen} ${zoom}%`).join(", ");
      if (zoomed) log(`  (zoomed out by --zoom-out: ${zoomed})`);
      else if (crops.length === 0) log("  (--zoom-out had nothing to zoom out: no set is a crop)");
    }
    return result;
  } finally {
    interruption.stop();
    try {
      await (comparison as Comparison | null)?.end();
      await rm(staging, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
      if (firstMade) await removeEmpty(options.out, firstMade);
    } finally {
      // Only now, with nothing half-done left: the signal ends the process as it would have.
      if (interruption.signal) process.kill(process.pid, interruption.signal);
    }
  }
}
