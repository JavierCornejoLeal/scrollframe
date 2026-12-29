import type { ChildProcess } from "node:child_process";
import { mkdtemp, rename, rm } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { decode, run } from "./generate.js";
import { cropLeft, type Screen, type Size } from "./options.js";

/** What the page and the files call each screen. */
export const SCREEN_NAME: Record<Screen, string> = { mobile: "phone", tablet: "tablet" };

/** `clips/hero.mov` -> `<absolute>/clips/hero-phone.mp4`. Absolute, so no path can start with "-". */
export function croppedPath(input: string, screen: Screen): string {
  return join(resolve(dirname(input)), `${basename(input, extname(input))}-${SCREEN_NAME[screen]}.mp4`);
}

export interface VideoCrop {
  screen: Screen;
  /** The size of that screen's frames: the crop has its shape. */
  shape: Size;
  focus: number;
}

/** The part of a frame to keep: that of the generated frames, with the even sides H.264 needs. */
export function cropBox(frame: Size, { shape, focus }: Pick<VideoCrop, "shape" | "focus">): Size & { left: number; top: number } {
  const even = (value: number) => Math.max(2, 2 * Math.floor(value / 2));
  const width = even(Math.min(frame.width, Math.round((frame.height * shape.width) / shape.height)));
  return { width, height: even(frame.height), left: cropLeft(frame.width, width, focus), top: 0 };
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
  /** Each ffmpeg process, to stop it. */
  started(child: ChildProcess): void;
  /** Throws when the work has to stop. */
  check(): void;
  progress(screen: Screen, percent: number): void;
}

/** Writes each screen's crop of the video next to it. They are moved into place only when all are complete. */
export async function cropVideos({ ffmpeg, input, duration, crops, started, check, progress }: CropWork): Promise<string[]> {
  const frame = await decode(ffmpeg, input, started, ["-frames:v", "1"]);
  check();
  if (!frame) throw new Error(`ffmpeg could not read ${input}.`);
  const staging = await mkdtemp(join(resolve(dirname(input)), ".scrollframe-new-"));
  try {
    const made: [from: string, to: string][] = [];
    for (const crop of crops) {
      const { width, height, left, top } = cropBox(frame, crop);
      const to = croppedPath(input, crop.screen);
      const from = join(staging, basename(to));
      progress(crop.screen, 0);
      const { code, stderr } = await run(
        ffmpeg,
        [
          "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
          "-i", input,
          "-vf", `crop=${width}:${height}:${left}:${top}`,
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
      made.push([from, to]);
    }
    for (const [from, to] of made) await rename(from, to);
    return made.map(([, to]) => to);
  } finally {
    await rm(staging, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}
