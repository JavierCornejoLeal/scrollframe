import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, rm, statfs, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import sharp from "sharp";
import type { Size } from "./options.js";

/** Pictures compared of each size. */
const PICTURES = 5;
/** More than it takes to measure, which is a few seconds: after this, the command ends without the figures. */
const LIMIT_MS = 20_000;
/** To list its filters takes ffmpeg a moment. */
const LIST_LIMIT_MS = 5_000;
/** VMAF counts movement, and forgives more in what moves: each picture three times in a row is a still one. */
const REPEATS = 3;

/** What VMAF gives to a still picture compared with itself, whatever it shows: it keeps the rest for movement. */
const IDENTICAL = 97.428;

/** The frames compared, spread over the video: the first ones are often a fade or a title. */
export function picturesOf(frames: number): number[] {
  const amount = Math.min(PICTURES, frames);
  return Array.from({ length: amount }, (_, index) => Math.floor(((index + 0.5) * frames) / amount));
}

/** What ffmpeg says the score is, from 0 to 100 for identical, rounded down so that it never reads better than it is, or null. */
export function scoreIn(text: string): number | null {
  const score = /VMAF score: (\d+(?:\.\d+)?)/.exec(text)?.[1];
  // Not to take one from a hundred for a thousandth.
  return score === undefined ? null : Math.min(100, Math.floor((Number(score) / IDENTICAL) * 100 + 0.01));
}

type Started = (child: ChildProcess) => void;

/** What ffmpeg prints with these arguments. Rejects when it fails, or when it takes more than `limit`, and never leaves it running. */
async function ask(ffmpeg: string, args: string[], limit: AbortSignal, started: Started, input: AsyncIterable<Buffer> | Buffer[] = []): Promise<string> {
  const child = spawn(ffmpeg, ["-hide_banner", ...args], { stdio: "pipe" });
  started(child);
  let text = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk: Buffer) => (text += chunk.toString()));
  const feeding = pipeline(Readable.from(input), child.stdin).catch((error: Error) => error);
  try {
    await new Promise<void>((resolve, reject) => {
      const late = () => reject(new Error("ffmpeg took too long."));
      limit.addEventListener("abort", late, { once: true });
      if (limit.aborted) late();
      child.on("error", reject);
      // "close" waits for whoever still has its output, which can be a program that it started.
      child.on("exit", (code) => code !== 0 && reject(new Error("ffmpeg failed.")));
      child.on("close", () => resolve());
    });
  } finally {
    child.kill("SIGKILL");
    for (const stream of child.stdio) stream?.destroy();
    await feeding;
  }
  return text;
}

/** A size to compare: the folder of its frames and, for a lighter one, the `base` it replaces. */
interface Compared extends Size {
  name: string;
  dir: string;
  base?: string;
}

export interface Comparison {
  /** Keeps what a frame of a size was before it was compressed, if it is one of those compared. */
  keep(set: Compared, frame: number, pixels: () => Promise<Buffer>): Promise<void>;
  /** The figure of each size, 0 to 100, or null when it cannot be known. `file` is the path of a frame. */
  measure(file: (set: Compared, frame: number) => string, count: number, stopped: () => boolean): Promise<Map<string, number> | null>;
  /** Removes what it kept. */
  end(): Promise<void>;
}

/**
 * Gets ready to compare the frames of `sets` with what they were before they were compressed, or resolves with null when
 * it cannot: this ffmpeg has no VMAF, or the disk has little room. Nothing here ever fails: the figures are an extra.
 * The pixels wait in a folder inside `out`, where there is room for a whole sequence, and not in memory.
 */
export async function startComparison(
  ffmpeg: string,
  out: string,
  sets: Compared[],
  frames: number,
  lossless: boolean,
  started: Started,
): Promise<Comparison | null> {
  const pictures = picturesOf(frames);
  // Lossless frames are their own pixels: only what the lighter ones replace has to be kept.
  const kept = sets.filter((set) => !set.base && (!lossless || sets.some(({ base }) => base === set.name)));
  let folder = "";
  const end = async () => {
    if (folder) await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }).catch(() => {});
  };
  try {
    if (!/ libvmaf /.test(await ask(ffmpeg, ["-filters"], AbortSignal.timeout(LIST_LIMIT_MS), started))) return null;
    const room = await statfs(out);
    const needed = kept.reduce((bytes, { width, height }) => bytes + width * height * 3, 0) * pictures.length;
    if (needed * 10 > room.bavail * room.bsize) return null;
    folder = await mkdtemp(join(out, ".scrollframe-quality-"));
  } catch {
    return null;
  }

  const file = (name: string, frame: number) => join(folder, `${name}-${frame}.rgb`);
  let broken = false;
  return {
    async keep(set, frame, pixels) {
      if (broken || !pictures.includes(frame) || !kept.includes(set)) return;
      try {
        await writeFile(file(set.name, frame), await pixels());
      } catch {
        broken = true;
      }
    },
    async measure(frameFile, count, stopped) {
      const limit = AbortSignal.timeout(LIMIT_MS);
      const scores = new Map<string, number>();
      try {
        for (const set of sets) {
          if (lossless && !set.base) {
            scores.set(set.name, 100);
            continue;
          }
          const { name, width, height } = sets.find((other) => other.name === set.base) ?? set;
          // One above the other, so that ffmpeg reads both from one place, and one pair at a time.
          let whole = false;
          const pairs = async function* () {
            for (const frame of pictures) {
              if (frame >= count) break; // the video gave fewer than planned
              yield await readFile(file(name, frame));
              const image = sharp(await readFile(frameFile(set, frame)));
              yield await image.resize({ width, height, fit: "fill", kernel: "cubic" }).removeAlpha().raw().toBuffer();
            }
            whole = true;
          };
          const half = (y: string) => `crop=${width}:${height}:0:${y},format=yuv444p`;
          const filter = [
            `fps=${REPEATS},split[a][b]`,
            `[a]${half("0")}[before]`,
            `[b]${half(String(height))}[after]`,
            // The repeated ones only count for the movement: no need to measure them again.
            `[after][before]libvmaf=n_threads=${availableParallelism()}:n_subsample=${REPEATS}`,
          ].join(";");
          const raw = ["-f", "rawvideo", "-pixel_format", "rgb24", "-video_size", `${width}x${height * 2}`, "-framerate", "1", "-i", "pipe:0"];
          if (broken || stopped()) return null;
          const score = scoreIn(await ask(ffmpeg, [...raw, "-lavfi", filter, "-f", "null", "-"], limit, started, pairs()));
          // ffmpeg also scores what it got when one of them could not be read.
          if (score === null || !whole) return null;
          scores.set(set.name, score);
        }
        return scores;
      } catch {
        return null;
      }
    },
    end,
  };
}
