import type { ChildProcess } from "node:child_process";
import sharp from "sharp";
import { viewAt, type Edges } from "../editor/framing.js";
import { PREVIEW_IMAGES, edgesScale, edgesSize, joinEdges, measureEdges, sizeAt } from "./edges.js";
import { ADAPTIVE_SCALE, decode, extractFrames, probeVideo } from "./generate.js";
import { UsageError, availableFrames, planAdaptiveSets, samplingFps, type Screen, type Size } from "./options.js";
import { detailByColumn, suggestCentre } from "./suggest.js";

const IMAGE_WIDTH = 960;
/** The suggestion was tuned on images this wide. */
const DETAIL_WIDTH = 640;

/** How one screen's crop starts. Everything in percent of the video's width. */
export interface ScreenCrop {
  /** The size of its frames. */
  shape: Size;
  /** Half the width of the crop: its centre moves from here to 100 minus this. */
  half: number;
  suggested: number;
}

export interface Preview {
  ffmpeg: string;
  duration: number;
  /** The size of the frames everything is cut from. */
  frame: Size;
  /** What limits the zoom out of each crop. */
  edges: Edges;
  /** null for a screen that uses the whole video. */
  screens: Record<Screen, ScreenCrop | null>;
  /** Evenly spaced over the video, as JPEG. Empty when no screen has a crop. */
  images: Buffer[];
}

/** Reads the video as players show it: its size, what each screen crops, preview images and a suggestion. */
export async function readPreview(
  input: string,
  explicitFfmpeg: string | undefined,
  started: (child: ChildProcess) => void,
): Promise<Preview> {
  const { ffmpeg, duration, rate } = await probeVideo(input, explicitFfmpeg, started);
  const amount = Math.min(PREVIEW_IMAGES, availableFrames(duration, rate));
  if (amount < 2) throw new UsageError("The video produced fewer than 2 frames.");
  // The very size the generator will plan with.
  const frame = await decode(ffmpeg, input, started, ["-vf", ADAPTIVE_SCALE, "-frames:v", "1"]);
  if (!frame) throw new UsageError(`Could not read the video: ${input}`);
  const preview: Preview = {
    ffmpeg,
    duration,
    frame: { width: frame.width, height: frame.height },
    edges: joinEdges([], 1),
    screens: { mobile: null, tablet: null },
    images: [],
  };
  const crops = planAdaptiveSets(frame.width, frame.height).filter((set) => set.maxAspectRatio !== undefined);
  if (crops.length === 0) return preview;

  const shown = sizeAt(frame, IMAGE_WIDTH);
  const measured = edgesSize(frame);
  // Decoded once: each image comes with the one its edges are measured on below it.
  const filter = [
    `fps=${samplingFps(amount, duration)},split[shown][measured]`,
    `[shown]scale=${shown.width}:${shown.height}:flags=lanczos,format=rgb24[above]`,
    `[measured]${edgesScale(measured)},pad=${shown.width}:${measured.height}[below]`,
    "[above][below]vstack",
  ].join(";");
  const { child, frames, ended } = extractFrames(ffmpeg, input, filter, amount);
  started(child);
  let detail = new Float64Array(0);
  let height = 0;
  const edges: Uint16Array[] = [];
  for await (const { data, width } of frames) {
    const rows = shown.height;
    const [above, below] = [data.subarray(0, width * rows * 3), data.subarray(width * rows * 3)];
    const cut = Buffer.allocUnsafe(measured.width * measured.height * 3);
    for (let y = 0; y < measured.height; y++) below.copy(cut, y * measured.width * 3, y * width * 3, (y * width + measured.width) * 3);
    edges.push(measureEdges(cut, measured));
    const image = sharp(above, { raw: { width, height: rows, channels: 3 } });
    preview.images.push(await image.clone().jpeg({ quality: 82 }).toBuffer());
    const small = await image
      .resize({ width: DETAIL_WIDTH, withoutEnlargement: true })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const columns = detailByColumn(small.data, small.info.width, small.info.height);
    if (detail.length === 0) detail = new Float64Array(columns.length);
    for (const [x, value] of columns.entries()) detail[x]! += value;
    height = small.info.height;
  }
  const { code, stderr } = await ended;
  if (code !== 0) throw new Error(`ffmpeg failed:\n${stderr}`);
  if (preview.images.length < 2) throw new UsageError("The video produced fewer than 2 frames.");

  preview.edges = joinEdges(edges, measured.width);

  for (const { name, width, height: rows } of crops) {
    const plain = { shape: { width, height: rows }, focus: [50, 50], zoom: 0, gaps: { top: 0, bottom: 0 } } as const;
    const half = (viewAt(frame, plain, 0).width / frame.width) * 50;
    const centre = suggestCentre(detail, height, width / rows);
    const suggested = Math.min(Math.floor(100 - half), Math.max(Math.ceil(half), centre));
    preview.screens[name as Screen] = { shape: { width, height: rows }, half, suggested };
  }
  return preview;
}
