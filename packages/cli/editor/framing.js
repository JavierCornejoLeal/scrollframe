// @ts-check
// Which part of the video a crop keeps, and where the gaps of a zoom out go. The CLI and its page both run this file.

/** The most --zoom-out can ask for: 15% of the height on each edge. */
export const MAX_ZOOM = 30;
const MAX_GAP = 15;
/** A gap under this is not worth it. */
const MIN_GAP = 3;
/** What is trimmed from an edge before it is continued: some videos have a black line there. */
const TRIM = 0.01;
/** Full gap up to the first value of each measure, none from the second. */
const ERROR = [6, 12];
const TEXTURE = [1.1, 1.8];
/** The softer colours of a gap have about this many steps across. */
export const SOFT_COLUMNS = 130;

/**
 * Where a crop of `kept` px starts in a frame of `width` px: centred on `focus` (0-100, a percentage
 * of the width), and moved just enough to stay inside the frame.
 * @type {import("./framing.js").cropLeft}
 */
export function cropLeft(width, kept, focus) {
  return Math.min(width - kept, Math.max(0, Math.floor((width * focus) / 100 - kept / 2)));
}

/** @type {import("./framing.js").viewAt} */
export function viewAt(frame, { shape, focus, zoom, gaps }, progress) {
  const zoomed = zoom > 0 && gaps.top + gaps.bottom > 0;
  const trim = (/** @type {number} */ gap) => (zoomed && gap > 0 ? Math.round(frame.height * TRIM) : 0);
  const top = trim(gaps.top);
  const height = frame.height - top - trim(gaps.bottom);
  const whole = zoomed ? height / (1 - zoom / 100) : height;
  const width = Math.min(frame.width, Math.round((whole * shape.width) / shape.height));
  const above = zoomed ? Math.round(((whole - height) * gaps.top) / (gaps.top + gaps.bottom)) : 0;
  const [from, to] = [cropLeft(frame.width, width, focus[0]), cropLeft(frame.width, width, focus[1])];
  return { left: Math.round(from + (to - from) * progress), from, to, top, width, height, above, below: Math.round(whole - height) - above };
}

/** @param {number} value @param {number[]} range 1 up to the first value, 0 from the second. */
const ramp = (value, [full, none]) => Math.max(0, Math.min(1, (none - value) / (none - full)));
/** @param {ArrayLike<number>} sorted @param {number} index */
const at = (sorted, index) => sorted[Math.floor(index)];

/** @type {import("./framing.js").zoomLimit} */
export function zoomLimit({ columns, images, data }, frame, shape, focus) {
  // Everything the widest window can show along its whole movement.
  const kept = (frame.height * shape.width) / shape.height;
  const widest = Math.min(frame.width, Math.round(kept / (1 - MAX_ZOOM / 100)));
  const lefts = focus.map((point) => cropLeft(frame.width, widest, point));
  const first = Math.floor((Math.min(...lefts) * columns) / frame.width);
  const last = Math.min(columns, Math.ceil(((Math.max(...lefts) + widest) * columns) / frame.width));

  /** @param {number} edge 0 is the top one. */
  const gapAt = (edge) => {
    const errors = new Float64Array(images);
    const textures = new Float64Array(images);
    for (let image = 0; image < images; image++) {
      const start = (image * 4 + edge * 2) * columns;
      const error = data.slice(start + first, start + last).sort();
      const mean = error.reduce((sum, value) => sum + value, 0) / error.length;
      errors[image] = (mean + at(error, error.length * 0.9)) / 200;
      let texture = 0;
      for (let x = first; x < last; x++) texture += data[start + columns + x];
      textures[image] = texture / (last - first) / 100;
    }
    const usual = (/** @type {Float64Array} */ values) => at(values.sort(), (images - 1) * 0.8);
    const gap = images > 0 ? MAX_GAP * Math.min(ramp(usual(errors), ERROR), ramp(usual(textures), TEXTURE)) : 0;
    return gap < MIN_GAP ? 0 : gap;
  };
  const gaps = { top: gapAt(0), bottom: gapAt(1) };
  // Nor can it show more than the whole width.
  const trims = (gaps.top > 0 ? TRIM : 0) + (gaps.bottom > 0 ? TRIM : 0);
  const room = 100 * (1 - (kept * (1 - trims)) / frame.width);
  const limit = Math.floor(Math.min(gaps.top + gaps.bottom, room));
  return { gaps, limit: limit < MIN_GAP ? 0 : limit };
}
