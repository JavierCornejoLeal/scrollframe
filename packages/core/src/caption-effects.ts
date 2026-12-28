import { clamp } from "./math.js";

/** Inline styles by CSS name. */
export type Styles = Record<string, string | number>;

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** One layer per rectangle; `layers` says which word each belongs to. */
export interface WordMask {
  count: number;
  layers: number[];
  position: string;
  size: string;
}

/** A text where the page put it: its place in the pinned viewport and the page's own computed styles. */
export interface Rest {
  top: number;
  bottom: number;
  translate?: string;
  scale?: string;
  filter?: string;
  words?: WordMask;
}

export interface View {
  /** Pixels of scroll from progress 0 to 1, never 0. */
  distance: number;
  width: number;
  height: number;
}

export const HIDDEN: Styles = { opacity: 0, "pointer-events": "none" };
export const SHOWN: Styles = { opacity: 1 };

const round = (value: number): number => Number(value.toFixed(4));
const px = (value: number): string => `${Number(value.toFixed(2))}px`;
const ease = (share: number): number => 1 - (1 - share) ** 3;
/** The values of a computed style, without splitting inside `calc()`. */
const values = (style?: string): string[] => (!style || style === "none" ? [] : style.split(/ (?![^(]*\))/));

/** On top of the page's own `translate`, which may be what centres the text. */
function translate(rest: Rest, x: string, y: string): Styles {
  const own = values(rest.translate);
  return { translate: [x, y].map((move, axis) => (own[axis] ? `calc(${own[axis]} + ${move})` : move)).join(" ") };
}

/**
 * Splits the text into one rectangle per word, wide enough for accents, tails and shadows but ending
 * halfway to the next word and line, so a word never shows a slice of one that has yet to appear.
 */
export function wordMask(words: Box[][]): WordMask {
  const boxes = words.flat();
  const areas = boxes.map((box) => {
    const room = (box.bottom - box.top) / 2;
    let left = box.left - room;
    let top = box.top - room;
    let right = box.right + room;
    let bottom = box.bottom + room;
    for (const other of boxes) {
      const middle = (box.top + box.bottom + other.top + other.bottom) / 4;
      const below = 2 * (middle - box.top - room);
      if (below > room) bottom = Math.min(bottom, Math.max(middle, box.bottom - room / 2));
      else if (below < -room) top = Math.max(top, Math.min(middle, box.top + room / 2));
      else if (other.left > box.right - 1) right = Math.min(right, (box.right + other.left) / 2);
      else if (other.right < box.left + 1) left = Math.max(left, (box.left + other.right) / 2);
    }
    return [`${px(left)} ${px(top)}`, `${px(right - left)} ${px(bottom - top)}`];
  });
  return {
    count: words.length,
    layers: words.flatMap((rects, word) => rects.map(() => word)),
    position: areas.map(([position]) => position).join(", "),
    size: areas.map(([, size]) => size).join(", "),
  };
}

function maskStyles({ count, layers, position, size }: WordMask, enter: number): Styles {
  const image = layers.map((word) => {
    const color = `rgba(0,0,0,${round(ease(clamp(enter * (count + 1) - word)))})`;
    return `linear-gradient(${color},${color})`;
  });
  const styles: Styles = {};
  for (const prefix of ["-webkit-", ""]) {
    styles[`${prefix}mask-image`] = image.join(", ");
    styles[`${prefix}mask-position`] = position;
    styles[`${prefix}mask-size`] = size;
    styles[`${prefix}mask-repeat`] = "no-repeat";
    styles[`${prefix}mask-clip`] = "no-clip";
  }
  return styles;
}

/**
 * The inline styles of a text at `progress`; without `rest` it is only shown or hidden.
 * A range that starts at 0 has no entrance, and one that ends at 1 no exit.
 */
export function captionLook(
  effect: string | null,
  progress: number,
  from: number,
  to: number,
  { distance, width, height }: View,
  rest?: Rest,
): Styles {
  if (from >= to || progress < from || (progress >= to && to < 1)) return HIDDEN;
  if (!rest) return SHOWN;
  const range = (to - from) * distance;
  const entered = (progress - from) * distance;
  const share = (pixels: number, length: number): number =>
    round(clamp(pixels / Math.min(length * 0.4 * height, range / 2)));
  const enter = from ? share(entered, effect === "words" ? 1.8 : 1) : 1;
  const leave = to < 1 ? round(1 - share(range - entered, 1)) : 0;
  /** From 1, not here yet, to 0 at rest and -1, gone. */
  const away = enter < 1 ? (1 - enter) ** 3 : -(leave ** 2);
  const far = Math.abs(away);
  const faded = { opacity: round(enter < 1 ? 1 - away : 1 - leave) };
  let look: Styles;

  switch (effect) {
    case "fade":
      look = faded;
      break;
    case "rise":
      look = { ...faded, ...translate(rest, "0px", px(0.09 * height * away)) };
      break;
    case "slide":
      look = { ...faded, ...translate(rest, px(-0.22 * width * away), "0px") };
      break;
    case "zoom": {
      const scale = 1 - away * (away > 0 ? 0.28 : 0.35);
      const own = values(rest.scale);
      look = { ...faded, scale: (own.length ? own : [1]).map((value) => round(Number(value) * scale)).join(" ") };
      break;
    }
    case "blur":
      look = { ...faded, filter: [...values(rest.filter), `blur(${px(22 * far)})`].join(" ") };
      break;
    case "words": {
      const { words } = rest;
      if (enter === 1 || !words?.count) look = faded;
      else look = enter * (words.count + 1) < words.count ? { opacity: 1, ...maskStyles(words, enter) } : SHOWN;
      break;
    }
    case "reveal": {
      // The line is a little outside the box, so that it does not cut tails or shadows.
      const move = (share: number): string => `calc(${round(share)} * (100% + .6em))`;
      const cut = `calc(${round(far)} * (100% + .6em) - .3em)`;
      look = {
        opacity: 1,
        ...translate(rest, "0px", move(away)),
        "clip-path": away > 0 ? `inset(-.3em -1em ${cut})` : `inset(${cut} -1em -.3em)`,
      };
      break;
    }
    default: {
      const below = from ? Math.max(0, height - rest.top) : 0;
      const above = to < 1 ? Math.max(0, rest.bottom) : 0;
      // Always as fast as the page, and always with a stop: without room for the whole way, it fades in nearer.
      const fit = Math.min(1, (0.8 * range) / (below + above || 1));
      const part = (way: number, moved: number): [y: number, opacity: number] => [
        Math.max(0, way * fit - moved),
        fit < 1 && way ? clamp(moved / (0.4 * way * fit)) : 1,
      ];
      const [up, coming] = part(below, entered);
      const [out, going] = part(above, range - entered);
      return up || out ? { opacity: round(coming * going), ...translate(rest, "0px", px(up - out)) } : SHOWN;
    }
  }
  if (!enter || leave === 1) return HIDDEN;
  // At rest nothing is needed, whatever the effect.
  return away ? look : SHOWN;
}
