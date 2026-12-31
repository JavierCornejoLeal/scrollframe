import type { ChildProcess } from "node:child_process";
import { lstatSync } from "node:fs";
import { mkdtemp, rename, rm } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { SOFT_COLUMNS, cropLeft, viewAt, type Framing } from "../editor/framing.js";
import { EDGE_ROWS } from "./fill.js";
import { decode, run, swapIntoPlace, type SwapFs } from "./generate.js";
import { UsageError, type Screen, type Size } from "./options.js";

/** What the page calls each screen. The files have the name of the option: `-mobile`. */
export const SCREEN_NAME: Record<Screen, string> = { mobile: "phone", tablet: "tablet" };

/** `clips/hero.mov` -> `<absolute>/clips/hero-mobile.mp4`. Absolute, so no path can start with "-". */
export function croppedPath(input: string, screen: Screen): string {
  return join(resolve(dirname(input)), `${basename(input, extname(input))}-${screen}.mp4`);
}

/** Something has that name: a broken link counts, although it leads nowhere. */
export const isThere = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false }) !== undefined;

export type VideoCrop = Framing & { screen: Screen };

/** The part of a frame to keep: that of the generated frames, with the even sides H.264 needs. */
export function cropBox(frame: Size, shape: Size, focus: number): Size & { left: number; top: number } {
  const even = (value: number) => Math.max(2, 2 * Math.floor(value / 2));
  const width = even(Math.min(frame.width, Math.round((frame.height * shape.width) / shape.height)));
  return { width, height: even(frame.height), left: cropLeft(frame.width, width, focus), top: 0 };
}

/** ffmpeg's way of doing what `viewAt` and `fillGaps` do with the frames, `frames` of them in `duration` seconds. */
export function videoFilter(frame: Size, crop: VideoCrop, frames: number, duration: number): string {
  const { width, height, left, top } = cropBox(frame, crop.shape, crop.focus[0]);
  const [start, end] = crop.focus;
  // The page and the frames show every pixel as a square, whatever the video says.
  if (start === end && crop.zoom === 0) return `crop=${width}:${height}:${left}:${top},setsar=1`;

  /** Reaches the end with the last frame taken, not with the end of the video. The first time may not be 0. */
  const along = (from: number, to: number) => {
    const progress = `min(1,(t-st(0,if(eq(n,0),t,ld(0))))*${frames / duration / Math.max(1, frames - 1)})`;
    return from === to ? String(from) : `'round(${from}+(${to - from})*${progress})'`;
  };
  const view = viewAt(frame, crop, 0);
  // Without halved colours a crop can start on any pixel; with them it would jump two by two.
  if (view.above + view.below === 0) {
    const to = cropBox(frame, crop.shape, end).left;
    return `format=yuv444p,crop=${width}:${height}:${along(left, to)}:${top},setsar=1`;
  }

  const w = view.width;
  const parts = [["above", view.above], ["below", view.below]].filter(([, gap]) => gap !== 0) as [string, number][];
  const rows = Math.min(EDGE_ROWS, view.height);
  const filters = [
    `format=yuv444p,crop=${w}:${view.height}:${along(view.from, view.to)}:${view.top},split=${parts.length + 1}[picture]${parts.map(([name]) => `[${name}]`).join("")}`,
  ];
  for (const [name, gap] of parts) {
    // Its edge row and twice the softer one, stretched: between the middles of the first two, one turns into the other.
    const step = 2 * Math.ceil(gap / 4);
    const [inner, order, from] =
      name === "above" ? [0, `[${name}3][${name}2][${name}0]`, 3 * step - step / 2 - gap] : [view.height - rows, `[${name}0][${name}2][${name}3]`, step / 2];
    filters.push(
      `[${name}]crop=${w}:${rows}:0:${inner},scale=${w}:1:flags=area,split[${name}0][${name}1]`,
      `[${name}1]scale=${Math.min(SOFT_COLUMNS, w)}:1:flags=area,scale=${w}:1:flags=bilinear,split[${name}2][${name}3]`,
      `${order}vstack=inputs=3,scale=${w}:${3 * step}:flags=bilinear,crop=${w}:${gap}:0:${from}[${name}gap]`,
    );
  }
  const stack = `${view.above ? "[abovegap]" : ""}[picture]${view.below ? "[belowgap]" : ""}`;
  filters.push(`${stack}vstack=inputs=${parts.length + 1},scale=${width}:${height}:flags=lanczos,setsar=1`);
  return filters.join(";");
}

/** Fails now, and not after minutes of work, when nothing can be written next to the video. */
export async function checkWritable(input: string): Promise<void> {
  const folder = await mkdtemp(join(resolve(dirname(input)), ".scrollframe-new-"));
  await rm(folder, { recursive: true, force: true });
}

export interface CropWork {
  ffmpeg: string;
  input: string;
  /** Seconds, for the progress. */
  duration: number;
  crops: VideoCrop[];
  /** How many frames the sequence has: the crop moves as in them. */
  frames: number;
  /** The videos that may be replaced if they are there. */
  replace: ReadonlySet<string>;
  /** Each ffmpeg process, to stop it. */
  started(child: ChildProcess): void;
  /** Throws when the work has to stop. */
  check(): void;
  progress(screen: Screen, percent: number): void;
  fs?: SwapFs;
}

/**
 * Writes each screen's crop of the video next to it. They are moved into place only when all are
 * complete, and if one cannot be, everything goes back to how it was.
 */
export async function cropVideos(work: CropWork): Promise<string[]> {
  const { ffmpeg, input, duration, frames, crops, replace, started, check, progress, fs = { rename, rm } } = work;
  const frame = await decode(ffmpeg, input, started, ["-frames:v", "1"]);
  check();
  if (!frame) throw new Error(`ffmpeg could not read ${input}.`);
  const folder = resolve(dirname(input));
  const staging = await mkdtemp(join(folder, ".scrollframe-new-"));
  try {
    const made: string[] = [];
    for (const crop of crops) {
      const to = croppedPath(input, crop.screen);
      const from = join(staging, basename(to));
      progress(crop.screen, 0);
      const { code, stderr } = await run(
        ffmpeg,
        [
          "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
          "-i", input,
          "-vf", videoFilter(frame, crop, frames, duration),
          "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-pix_fmt", "yuv420p",
          "-c:a", "aac", "-b:a", "256k",
          "-sn", "-dn",
          "-map_metadata", "-1", // phones write where the video was filmed
          "-movflags", "+faststart",
          "-progress", "pipe:1", "-nostats",
          from,
        ],
        (child) => {
          started(child);
          child.stdout?.on("data", (chunk: Buffer) => {
            // Both are microseconds, whatever the older name says.
            const time = /out_time_(?:us|ms)=(\d+)/.exec(chunk.toString());
            if (time) progress(crop.screen, Math.min(100, Math.round(Number(time[1]) / 10_000 / duration)));
          });
        },
      );
      check();
      if (code !== 0) throw new Error(`ffmpeg failed:\n${stderr}`);
      made.push(to);
    }
    const previous = made.filter(isThere);
    // It took a while: something nobody was asked about may be there now.
    const appeared = previous.find((to) => !replace.has(to));
    if (appeared) throw new UsageError(`${basename(appeared)} appeared meanwhile and was left as it was.`);
    await swapIntoPlace(folder, staging, previous.map((to) => basename(to)), fs, "videos");
    return made;
  } finally {
    await rm(staging, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}
