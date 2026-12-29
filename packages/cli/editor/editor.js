// @ts-check
// The page of `scrollframe edit`. It has no build step: this file is served as it is.

import { viewAt, zoomLimit } from "./framing.js";

/**
 * @typedef {"mobile" | "tablet"} ScreenName
 * @typedef {{ shape: import("./framing.js").Size, half: number, suggested: number, focus: number, move: boolean, end: number, zoom: number }} Crop `half` is half of the crop's width and `focus` its centre, in percent of the video's width; it goes to `end` if it has to move. `zoom` is what was asked: `framing` has what is allowed.
 * @typedef {{ video: string, folder: string, videos: string[], images: number, frame: import("./framing.js").Size, ratio: number, screens: Record<ScreenName, Crop | null> }} Session
 * @typedef {{ busy: boolean, doing: string, message: string }} State
 */

/** What a common screen of each kind shows, as width / height. It is narrower than the crop, which also has to fill others. */
const SCREENS = {
  mobile: { label: "Phone", width: 390, height: 844 },
  tablet: { label: "Tablet", width: 768, height: 1024 },
};

/** @param {string} id @returns {any} */
const $ = (id) => document.getElementById(id);
/** @param {HTMLElement} element @param {string} text Only when it changes, so it is not announced again. */
const say = (element, text) => {
  if (element.textContent !== text) element.textContent = text;
};

/** @type {Session} */
const session = await (await fetch("session")).json();
const { screens, ratio } = session;
/** What limits the zoom out, asked once: dragging must not wait for anything. */
const data = new Uint16Array(await (await fetch("edges")).arrayBuffer());
const edges = { data, images: session.images, columns: data.length / session.images / 4 };

/** The screen whose frame is on the video: always one with a crop. @type {ScreenName} */
let current = screens.mobile ? "mobile" : "tablet";
const chosen = () => /** @type {Crop} */ (screens[current]);
/** @type {any[]} */
const results = [...document.querySelectorAll(".result")];
let position = 0;

const images = Array.from({ length: session.images }, (_, index) => {
  const image = new Image();
  image.onload = () => index === position && draw();
  image.src = `frames/${index}.jpg`;
  return image;
});

// --- The crop ---

/** @type {Record<string, { key: string, limit: number, gaps: import("./framing.js").Gaps }>} The last one of each screen. */
const limits = {};
/** The crop as the CLI will cut it, with the zoom out it allows there. @param {ScreenName} name */
function framing(name) {
  const { shape, focus: start, move, end, zoom } = /** @type {Crop} */ (screens[name]);
  /** @type {import("./framing.js").Path} */
  const focus = [start, move ? end : start];
  const key = focus.join();
  if (limits[name]?.key !== key) limits[name] = { key, ...zoomLimit(edges, session.frame, shape, focus) };
  const { limit, gaps } = limits[name];
  return { shape, focus, zoom: Math.min(zoom, limit), gaps, limit };
}
/** How far the video is, from 0 to 1. */
const progress = () => position / (images.length - 1);
/** Which of the two positions is nearer. */
const atEnd = () => chosen().move && progress() > 0.5;

/** Half of the crop's width, which grows with the zoom. @param {ScreenName} name */
const halfOf = (name) => (viewAt(session.frame, framing(name), 0).width / session.frame.width) * 50;
/** Whole numbers inside the range in which the crop can move. */
function range() {
  const half = halfOf(current);
  return { min: Math.ceil(half), max: Math.floor(100 - half) };
}
/** @param {number} value @param {number} min @param {number} max */
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** The position being edited: --focus can point nearer to an edge than the crop reaches, and it stops there. */
function centre() {
  const half = halfOf(current);
  return clamp(atEnd() ? chosen().end : chosen().focus, half, 100 - half);
}

/** The part of the video a screen shows and the gaps above and below it, in fractions of the video. @param {ScreenName} name */
function shown(name) {
  const shape = SCREENS[name].width / SCREENS[name].height;
  if (!screens[name]) {
    const [width, height] = [Math.min(1, shape / ratio), Math.min(1, ratio / shape)];
    return { left: (1 - width) / 2, top: (1 - height) / 2, width, height, above: 0, below: 0 };
  }
  // A common screen is narrower than the crop: it shows the middle of it.
  const { width: w, height: h } = session.frame;
  const view = viewAt(session.frame, framing(name), progress());
  const width = Math.min(view.width, (view.above + view.height + view.below) * shape);
  const left = view.left + (view.width - width) / 2;
  return { left: left / w, top: view.top / h, width: width / w, height: view.height / h, above: view.above / h, below: view.below / h };
}

/** Moves the position being edited. @param {number} to */
function move(to) {
  const { min, max } = range();
  chosen()[atEnd() ? "end" : "focus"] = clamp(Math.round(to), min, max);
  draw();
}
/** The zoom that was lowered on the way stays lowered. */
function settle() {
  chosen().zoom = framing(current).zoom;
}
/** @param {number} focus One place, without moving or zooming out. */
function reset(focus) {
  Object.assign(chosen(), { move: false, zoom: 0 });
  move(focus);
}

// --- Drawing ---

const layer = () => document.createElement("canvas");
const [row, soft, gap] = [layer(), layer(), layer()];
/** Continues the picture from its row at `edge` to fill `from`-`to`: its own colours, softer outwards. @param {any} canvas @param {number} from @param {number} to @param {number} edge */
function extend(canvas, from, to, edge) {
  const { width } = canvas;
  const height = to - from;
  if (height < 1) return;
  const context = canvas.getContext("2d");
  Object.assign(row, { width, height: 1 });
  /** @type {any} */ (row.getContext("2d")).drawImage(canvas, 0, edge, width, 3, 0, 0, width, 1);
  Object.assign(soft, { width: 130, height: 1 });
  const blurred = /** @type {any} */ (soft.getContext("2d"));
  blurred.imageSmoothingQuality = "high";
  blurred.drawImage(row, 0, 0, 130, 1);
  context.drawImage(row, 0, 0, width, 1, 0, from, width, height);
  Object.assign(gap, { width, height });
  const over = /** @type {any} */ (gap.getContext("2d"));
  over.drawImage(soft, 0, 0, 130, 1, 0, 0, width, height);
  const up = from === 0;
  const fade = over.createLinearGradient(0, up ? height : 0, 0, up ? 0 : height);
  fade.addColorStop(0, "transparent");
  fade.addColorStop(0.5, "#000");
  over.globalCompositeOperation = "destination-in";
  over.fillStyle = fade;
  over.fillRect(0, 0, width, height);
  context.drawImage(gap, 0, from);
}

function draw() {
  const image = images[position];
  if (image?.complete && image.naturalWidth) {
    const { naturalWidth: w, naturalHeight: h } = image;
    const whole = $("whole");
    if (whole.width !== w || whole.height !== h) Object.assign(whole, { width: w, height: h });
    whole.getContext("2d").drawImage(image, 0, 0);
    for (const result of results) {
      const { left, top, width, height, above, below } = shown(result.dataset.screen);
      const canvas = result.querySelector("canvas");
      const scale = canvas.height / (above + height + below);
      const [from, to] = [Math.round(above * scale), Math.round((above + height) * scale)];
      canvas.getContext("2d").drawImage(image, left * w, top * h, width * w, height * h, 0, from, canvas.width, to - from);
      extend(canvas, 0, from, from);
      extend(canvas, to, canvas.height, to - 3);
    }
  }
  const crop = chosen();
  const { left, width } = shown(current);
  $("frame").style.left = `${left * 100}%`;
  $("frame").style.width = `${width * 100}%`;
  $("before").style.width = `${left * 100}%`;
  $("after").style.left = `${(left + width) * 100}%`;
  const { min, max } = range();
  const value = atEnd() ? crop.end : crop.focus;
  $("frame").setAttribute("aria-valuemin", min);
  $("frame").setAttribute("aria-valuemax", max);
  $("frame").setAttribute("aria-valuenow", clamp(value, min, max));
  $("frame").setAttribute("aria-valuetext", `${crop.move ? (atEnd() ? "End: " : "Start: ") : ""}${value}% across the video`);
  const { zoom, limit } = framing(current);
  const still = !crop.move && zoom === 0;
  $("suggested").setAttribute("aria-pressed", String(still && crop.focus === crop.suggested));
  $("centre").setAttribute("aria-pressed", String(still && crop.focus === 50));
  $("move").checked = crop.move;
  $("ends").hidden = !crop.move;
  $("start").setAttribute("aria-pressed", String(!atEnd()));
  $("end").setAttribute("aria-pressed", String(atEnd()));
  $("zoomer").hidden = limit === 0;
  $("nozoom").hidden = limit > 0;
  $("instead").hidden = crop.move;
  if ($("zoom").max !== String(limit)) $("zoom").max = String(limit);
  $("zoom").value = String(zoom);
  $("zoom").setAttribute("aria-valuetext", zoom ? `${zoom}%` : "Off");
  say($("zoomed"), zoom ? `${zoom}%` : "Off");
}

/** @param {ScreenName} name */
function choose(name) {
  current = name;
  const { label } = SCREENS[name];
  for (const result of results) result.setAttribute("aria-pressed", String(result.dataset.screen === name));
  $("stage").className = `stage ${name}`;
  say($("tag"), label);
  $("frame").setAttribute("aria-label", `${label} frame`);
  $("tools").setAttribute("aria-label", label);
  $("suggested").hidden = chosen().suggested === 50;
  draw();
}

$("suggested").onclick = () => reset(chosen().suggested);
$("centre").onclick = () => reset(50);

$("move").onchange = () => {
  const crop = chosen();
  const { min, max } = range();
  if ($("move").checked) {
    Object.assign(crop, { move: true, focus: clamp(crop.focus - 24, min, max), end: clamp(crop.focus + 24, min, max) });
    play(false);
    seek(0);
  } else {
    Object.assign(crop, { move: false, focus: clamp(Math.round((crop.focus + crop.end) / 2), min, max) });
    draw();
  }
  settle();
};
/** @param {boolean} end Shows the position that will be edited. */
function jump(end) {
  play(false);
  seek(end ? images.length - 1 : 0);
}
$("start").onclick = () => jump(false);
$("end").onclick = () => jump(true);
/** Editing a position that is not on screen would be blind. */
const snap = () => chosen().move && jump(atEnd());
$("zoom").oninput = () => {
  chosen().zoom = Number($("zoom").value);
  draw();
};

// --- Moving the frame ---

const frame = $("frame");
/** @type {{ x: number, focus: number } | null} Where the drag started. */
let grabbed = null;
frame.addEventListener("pointerdown", (/** @type {PointerEvent} */ event) => {
  if (event.button !== 0) return;
  snap();
  grabbed = { x: event.clientX, focus: centre() };
  frame.setPointerCapture(event.pointerId);
});
frame.addEventListener("pointermove", (/** @type {PointerEvent} */ event) => {
  if (grabbed && event.clientX !== grabbed.x) move(grabbed.focus + ((event.clientX - grabbed.x) / $("stage").clientWidth) * 100);
});
for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) {
  frame.addEventListener(end, () => {
    if (grabbed) settle();
    grabbed = null;
  });
}
frame.addEventListener("keydown", (/** @type {KeyboardEvent} */ event) => {
  const crop = chosen();
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const { min, max } = range();
  const from = atEnd() ? crop.end : crop.focus;
  const step = event.shiftKey ? 5 : 1;
  /** @type {Record<string, number>} */
  const to = {
    ArrowLeft: from - step,
    ArrowDown: from - step,
    ArrowRight: from + step,
    ArrowUp: from + step,
    Home: min,
    End: max,
  };
  const focus = to[event.key];
  if (focus === undefined) return;
  event.preventDefault();
  snap();
  move(focus);
  settle();
});

// --- Time ---

/** @type {ReturnType<typeof setInterval> | undefined} */
let playing;
/** @param {number} index */
function seek(index) {
  position = index;
  $("position").value = String(index);
  $("position").setAttribute("aria-valuetext", `${Math.round((index / (images.length - 1)) * 100)}%`);
  draw();
}
/** @param {boolean} on */
function play(on) {
  clearInterval(playing);
  playing = on ? setInterval(() => seek((position + 1) % images.length), 110) : undefined;
  say($("play"), on ? "Pause" : "Play");
}
$("play").onclick = () => play(playing === undefined);
$("position").oninput = () => {
  play(false);
  seek(Number($("position").value));
};

// --- Generating ---

/** Something is being made, for this page or another one: the events say it. */
let busy = false;
/** This page has asked and has no answer yet. */
let asking = false;
let connected = false;
/** What to say when nothing is being made: a refusal of this page, or how the last generation ended. */
function idle(/** @type {string} */ message, canReplace = false) {
  say($("status"), message);
  say($("doing"), "");
  $("replace").hidden = !canReplace;
}
function ready() {
  $("generate").setAttribute("aria-disabled", String(busy || asking || !connected));
}

/** @param {boolean} replace */
async function generate(replace) {
  if (busy || asking || !connected) return;
  asking = true;
  ready();
  $("replace").hidden = true;
  // A screen that is not cropped has nothing to say: it repeats the other.
  const cropOf = (/** @type {ScreenName} */ name) => {
    const { focus, zoom } = framing(screens[name] ? name : current);
    return { focus: focus[0], move: focus[0] !== focus[1], end: focus[1], zoom };
  };
  const body = JSON.stringify({ mobile: cropOf("mobile"), tablet: cropOf("tablet"), videos: $("videos").checked, replace });
  try {
    const response = await fetch("generate", { method: "POST", headers: { "Content-Type": "application/json" }, body });
    if (response.ok) return; // the events tell the rest
    const { exists, error } = await response.json();
    if (busy) return; // another page was first, and the events are telling it
    if (exists) idle(`${exists.join(" and ")} already ${exists.length > 1 ? "exist" : "exists"}. Nothing was changed.`, true);
    else idle(error);
  } catch {
    idle(CLOSED);
  } finally {
    asking = false;
    ready();
  }
}
$("generate").onclick = () => generate(false);
$("replace").onclick = () => {
  $("generate").focus(); // this button goes away
  generate(true);
};
// "Replace" was offered for what it named, not for what the checkbox adds.
$("videos").onchange = () => {
  if (!$("replace").hidden) idle("");
};

const CLOSED = "The editor is no longer running. Run the command again to go on.";
const events = new EventSource("events");
let last = "";
events.addEventListener("state", (event) => {
  /** @type {State} */
  const state = JSON.parse(event.data);
  const wasBusy = busy;
  busy = state.busy;
  if (busy) {
    say($("status"), "Generating");
    say($("doing"), state.doing);
    $("replace").hidden = true;
  } else if (state.message !== last || wasBusy || !connected) {
    idle(state.message);
  }
  last = state.message;
  connected = true;
  ready();
});
const closed = () => {
  connected = false;
  idle(CLOSED);
  ready();
};
events.addEventListener("error", closed); // it keeps trying: "state" comes back with the connection
events.addEventListener("end", () => {
  events.close();
  closed();
});

// --- Start ---

document.title = `${session.video} - crop editor`;
say($("video"), session.video);
say($("names"), session.videos.join(", "));
$("position").max = String(images.length - 1);
$("stage").style.setProperty("--ratio", String(ratio));
for (const result of results) {
  /** @type {ScreenName} */
  const name = result.dataset.screen;
  const { width, height } = SCREENS[name];
  Object.assign(result.querySelector("canvas"), { width: width * 2, height: height * 2 }); // sharp on dense displays
  result.disabled = !screens[name];
  result.querySelector("small").hidden = Boolean(screens[name]);
  result.onclick = () => choose(name);
}
$("main").hidden = false;
$("footer").hidden = false;
ready();
choose(current);
seek(0);
