import { SOFT_COLUMNS, type View } from "../editor/framing.js";

interface Rgb {
  data: Buffer;
  width: number;
  height: number;
}

/** The rows next to the edge that are continued, as one. */
export const EDGE_ROWS = 3;

/** The same row with only its softer colours: averages of about 1/130 of the width, joined by straight lines. */
function soften(row: Float32Array, width: number): Float32Array {
  const steps = Math.min(SOFT_COLUMNS, width);
  const means = new Float32Array(steps * 3);
  for (let step = 0; step < steps; step++) {
    const from = Math.floor((step * width) / steps);
    const to = Math.floor(((step + 1) * width) / steps);
    for (let x = from; x < to; x++) for (let c = 0; c < 3; c++) means[step * 3 + c]! += row[x * 3 + c]! / (to - from);
  }
  const soft = new Float32Array(width * 3);
  for (let x = 0; x < width; x++) {
    const place = Math.min(steps - 1, Math.max(0, ((x + 0.5) * steps) / width - 0.5));
    const before = Math.floor(place);
    const after = Math.min(steps - 1, before + 1);
    for (let c = 0; c < 3; c++) soft[x * 3 + c] = means[before * 3 + c]! + (means[after * 3 + c]! - means[before * 3 + c]!) * (place - before);
  }
  return soft;
}

/**
 * A zoomed out crop, at the size of the video: the part kept, and above and below it its own edge row,
 * softer outwards until half of the gap. Plain copies and sums: a 4K crop takes a few milliseconds.
 */
export function fillGaps(frame: Rgb, view: View): Rgb {
  const { width } = view;
  const stride = width * 3;
  const height = view.above + view.height + view.below;
  const data = Buffer.allocUnsafe(stride * height);
  const source = (y: number) => ((view.top + y) * frame.width + view.left) * 3;
  for (let y = 0; y < view.height; y++) frame.data.copy(data, (view.above + y) * stride, source(y), source(y) + stride);

  /** `rowAt` is the row at a distance from the picture; `inner` the first of the rows continued. */
  const fill = (gap: number, inner: number, rowAt: (distance: number) => number) => {
    if (gap === 0) return;
    const rows = Math.min(EDGE_ROWS, view.height);
    const edge = new Float32Array(stride);
    for (let row = 0; row < rows; row++) {
      const from = source(inner + row);
      for (let i = 0; i < stride; i++) edge[i]! += frame.data[from + i]! / rows;
    }
    const soft = soften(edge, width);
    const fading = Math.floor(gap / 2);
    const plain = rowAt(fading) * stride;
    for (let i = 0; i < stride; i++) data[plain + i] = soft[i]! + 0.5;
    for (let distance = 0; distance < gap; distance++) {
      const to = rowAt(distance) * stride;
      if (distance > fading) data.copy(data, to, plain, plain + stride);
      if (distance >= fading) continue;
      const softness = (2 * (distance + 0.5)) / gap;
      for (let i = 0; i < stride; i++) data[to + i] = edge[i]! + (soft[i]! - edge[i]!) * softness + 0.5;
    }
  };
  fill(view.above, 0, (distance) => view.above - 1 - distance);
  fill(view.below, Math.max(0, view.height - EDGE_ROWS), (distance) => view.above + view.height + distance);
  return { data, width, height };
}
