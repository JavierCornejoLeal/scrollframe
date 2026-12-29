import type { Edges, Size } from "../editor/framing.js";

/** Evenly spaced images of the video, for the preview and to measure its edges. */
export const PREVIEW_IMAGES = 60;
const WIDTH = 640;
/** How much of the height is continued to see how well that works. */
const DEPTH = 0.12;

/** The size of a frame made at most `width` px wide, with an even height. */
export function sizeAt(frame: Size, width: number): Size {
  const kept = Math.min(width, frame.width);
  return { width: kept, height: Math.max(2, 2 * Math.round((kept * frame.height) / frame.width / 2)) };
}

export const edgesSize = (frame: Size): Size => sizeAt(frame, WIDTH);
/** The editor and the ordinary command have to measure the very same pixels. */
export const edgesScale = ({ width, height }: Size) => `scale=${width}:${height}:flags=area,format=rgb24`;

/**
 * Would continuing the picture work? Tried where the answer is known: a row `DEPTH` inside is continued
 * out to the real edge. For each column, how far the colours are from the real ones and how much
 * vertical texture is lost. See `Edges` for the order.
 */
export function measureEdges(rgb: Uint8Array, { width, height }: Size): Uint16Array {
  const measured = new Uint16Array(width * 4);
  const depth = Math.round(height * DEPTH);
  if (depth < 2) return measured.fill(0xffff); // too few rows to know: no zoom
  for (const edge of [0, 1]) {
    // The outermost two rows are left out: some videos have a black line there.
    const row = (inside: number) => (edge === 0 ? inside + 2 : height - 3 - inside) * width * 3;
    const inner = row(depth);
    for (let x = 0; x < width; x++) {
      let error = 0;
      let texture = 0;
      for (let inside = 0; inside < depth; inside++) {
        const here = row(inside) + x * 3;
        for (let c = 0; c < 3; c++) error += Math.abs(rgb[here + c]! - rgb[inner + x * 3 + c]!);
        texture += Math.abs(rgb[here + 1]! - rgb[row(inside + 1) + x * 3 + 1]!);
      }
      measured[edge * 2 * width + x] = Math.round((error * 100) / depth / 3);
      measured[(edge * 2 + 1) * width + x] = Math.round((texture * 100) / depth);
    }
  }
  return measured;
}

export function joinEdges(images: Uint16Array[], columns: number): Edges {
  const data = new Uint16Array(images.length * columns * 4);
  for (const [index, image] of images.entries()) data.set(image, index * columns * 4);
  return { columns, images: images.length, data };
}
