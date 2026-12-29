/** Only what gains this much over the centre is worth moving the crop for. */
const MIN_GAIN = 1.25;
/** The strongest edge the 4-neighbour kernel can measure in 8 bits. */
const MAX_EDGE = 4 * 255;

/**
 * Where across an image its sharp detail is: for each column, the edges above the image's own 90th
 * percentile. It adds up to 1 (0 for a flat image), so every image of a video weighs the same.
 */
export function detailByColumn(grey: Uint8Array, width: number, height: number): Float64Array {
  const edges = new Uint16Array(width * height);
  const histogram = new Uint32Array(MAX_EDGE + 1);
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const i = y * width + x;
      const edge = Math.abs(4 * grey[i]! - grey[i - 1]! - grey[i + 1]! - grey[i - width]! - grey[i + width]!);
      edges[i] = edge;
      histogram[edge]!++;
    }
  }
  const rank = Math.floor(Math.max(0, width - 4) * Math.max(0, height - 4) * 0.9);
  let percentile = 0;
  for (let seen = histogram[0]!; seen <= rank && percentile < MAX_EDGE; seen += histogram[percentile]!) percentile++;
  const threshold = Math.max(6, percentile);

  const columns = new Float64Array(width);
  let total = 0;
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i]!;
    if (edge <= threshold) continue;
    const detail = Math.min(edge, 4 * threshold) - threshold; // a few extreme edges must not decide
    columns[i % width]! += detail;
    total += detail;
  }
  return total > 0 ? columns.map((value) => value / total) : columns;
}

/**
 * The centre, in percent of the width, of the window of `aspect` with most detail; 50 unless it is
 * clearly better than the centre. `columns` is the sum of `detailByColumn` over the images.
 */
export function suggestCentre(columns: Float64Array, height: number, aspect: number): number {
  const width = columns.length;
  const kept = Math.round(height * aspect);
  if (kept >= width) return 50;
  const detailFrom = (left: number) => {
    let sum = 0;
    for (let i = 0; i < kept; i++) {
      const side = (i - kept / 2) / (kept / 2);
      sum += columns[left + i]! * (1 - 0.6 * side * side); // what is near an edge counts less
    }
    return sum;
  };
  let best = { score: -1, left: 0, centre: 0.5 };
  for (let left = 0; left <= width - kept; left += 2) {
    const centre = (left + kept / 2) / width;
    const score = detailFrom(left) * (1 - 0.5 * Math.abs(centre - 0.5));
    if (score > best.score) best = { score, left, centre };
  }
  const gain = detailFrom(best.left) / detailFrom(Math.round((width - kept) / 2));
  return gain > MIN_GAIN ? Math.round(best.centre * 100) : 50;
}
