export interface Size {
  width: number;
  height: number;
}
/** Where a crop is centred at the start and at the end, in percent of the width. The same twice when it does not move. */
export type Path = readonly [start: number, end: number];
/** How far each edge of the picture can be continued, in percent of the height shown. */
export interface Gaps {
  top: number;
  bottom: number;
}
export interface Framing {
  /** The size of the frames: only its proportions count. */
  shape: Size;
  focus: Path;
  /** Percent of the height left to the gaps: 0 for a plain crop. Not above the limit of `zoomLimit`. */
  zoom: number;
  gaps: Gaps;
}
/** In pixels of the frame. The picture kept, and the gaps above and below it. */
export interface View extends Size {
  left: number;
  top: number;
  /** `left` at the start and at the end. */
  from: number;
  to: number;
  above: number;
  below: number;
}
/** How each column of the video ends at the top and at the bottom, in preview images (see edges.ts). */
export interface Edges {
  columns: number;
  images: number;
  /** For each image and edge (top, then bottom): the colour error of every column and then its texture, in hundredths. */
  data: Uint16Array;
}
export const MAX_ZOOM: number;
export const SOFT_COLUMNS: number;
export function cropLeft(width: number, kept: number, focus: number): number;
/** What is kept of a frame at `progress` (0 to 1) of the movement: linear, and always inside the frame. */
export function viewAt(frame: Size, framing: Framing, progress: number): View;
/** How far this crop can be zoomed out without it showing, in whole percent, and how the gaps are shared. */
export function zoomLimit(edges: Edges, frame: Size, shape: Size, focus: Path): { gaps: Gaps; limit: number };
