// @ts-check
// The page of `scrollframe edit`. It has no build step: this file is served as it is.

/**
 * @typedef {"mobile" | "tablet"} ScreenName
 * @typedef {{ half: number, suggested: number, focus: number }} Crop In percent of the video's width.
 * @typedef {{ video: string, folder: string, videos: string[], images: number, ratio: number, screens: Record<ScreenName, Crop | null> }} Session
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

/** Whole numbers inside the range in which the crop can move. @param {Crop} crop */
const range = ({ half }) => ({ min: Math.ceil(half), max: Math.floor(100 - half) });
/** @param {number} value @param {number} min @param {number} max */
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** Where the frame is: --focus can point nearer to an edge than the crop reaches, and it stops there. @param {Crop} crop */
const centreOf = ({ focus, half }) => clamp(focus, half, 100 - half);

/** The part of the video a screen shows, in fractions of it. @param {ScreenName} name */
function shown(name) {
  const crop = screens[name];
  const shape = SCREENS[name].width / SCREENS[name].height;
  const width = Math.min(1, shape / ratio);
  const height = Math.min(1, ratio / shape);
  const centre = crop ? centreOf(crop) / 100 : 0.5;
  return { left: centre - width / 2, top: (1 - height) / 2, width, height };
}

/** @param {number} focus */
function move(focus) {
  const { min, max } = range(chosen());
  chosen().focus = clamp(Math.round(focus), min, max);
  draw();
}

// --- Drawing ---

function draw() {
  const image = images[position];
  if (image?.complete && image.naturalWidth) {
    const { naturalWidth: w, naturalHeight: h } = image;
    const whole = $("whole");
    if (whole.width !== w || whole.height !== h) Object.assign(whole, { width: w, height: h });
    whole.getContext("2d").drawImage(image, 0, 0);
    for (const result of results) {
      const { left, top, width, height } = shown(result.dataset.screen);
      const canvas = result.querySelector("canvas");
      canvas.getContext("2d").drawImage(image, left * w, top * h, width * w, height * h, 0, 0, canvas.width, canvas.height);
    }
  }
  const crop = chosen();
  const { left, width } = shown(current);
  $("frame").style.left = `${left * 100}%`;
  $("frame").style.width = `${width * 100}%`;
  $("before").style.width = `${left * 100}%`;
  $("after").style.left = `${(left + width) * 100}%`;
  const { min, max } = range(crop);
  $("frame").setAttribute("aria-valuemin", min);
  $("frame").setAttribute("aria-valuemax", max);
  $("frame").setAttribute("aria-valuenow", clamp(crop.focus, min, max));
  $("frame").setAttribute("aria-valuetext", `${crop.focus}% across the video`);
  $("suggested").setAttribute("aria-pressed", String(crop.focus === crop.suggested));
  $("centre").setAttribute("aria-pressed", String(crop.focus === 50));
}

/** @param {ScreenName} name */
function choose(name) {
  current = name;
  const { label } = SCREENS[name];
  for (const result of results) result.setAttribute("aria-pressed", String(result.dataset.screen === name));
  $("stage").className = `stage ${name}`;
  say($("tag"), label);
  $("frame").setAttribute("aria-label", `${label} frame`);
  $("suggested").hidden = chosen().suggested === 50;
  draw();
}

$("suggested").onclick = () => move(chosen().suggested);
$("centre").onclick = () => move(50);

// --- Moving the frame ---

const frame = $("frame");
/** @type {{ x: number, focus: number } | null} Where the drag started. */
let grabbed = null;
frame.addEventListener("pointerdown", (/** @type {PointerEvent} */ event) => {
  if (event.button !== 0) return;
  grabbed = { x: event.clientX, focus: centreOf(chosen()) };
  frame.setPointerCapture(event.pointerId);
});
frame.addEventListener("pointermove", (/** @type {PointerEvent} */ event) => {
  if (grabbed && event.clientX !== grabbed.x) move(grabbed.focus + ((event.clientX - grabbed.x) / $("stage").clientWidth) * 100);
});
for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) frame.addEventListener(end, () => (grabbed = null));
frame.addEventListener("keydown", (/** @type {KeyboardEvent} */ event) => {
  const crop = chosen();
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const { min, max } = range(crop);
  const step = event.shiftKey ? 5 : 1;
  /** @type {Record<string, number>} */
  const to = {
    ArrowLeft: crop.focus - step,
    ArrowDown: crop.focus - step,
    ArrowRight: crop.focus + step,
    ArrowUp: crop.focus + step,
    Home: min,
    End: max,
  };
  const focus = to[event.key];
  if (focus === undefined) return;
  event.preventDefault();
  move(focus);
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

let busy = false;
let connected = false;
/** What to say when nothing is being made: a refusal of this page, or how the last generation ended. */
function idle(/** @type {string} */ message, canReplace = false) {
  say($("status"), message);
  say($("doing"), "");
  $("replace").hidden = !canReplace;
}
function ready() {
  $("generate").setAttribute("aria-disabled", String(busy || !connected));
}

/** @param {boolean} replace */
async function generate(replace) {
  if (busy || !connected) return;
  busy = true;
  ready();
  $("replace").hidden = true;
  // A screen that is not cropped has nothing to say: it repeats the other.
  const focusOf = (/** @type {ScreenName} */ name) => ({ focus: (screens[name] ?? chosen()).focus });
  const body = JSON.stringify({ mobile: focusOf("mobile"), tablet: focusOf("tablet"), videos: $("videos").checked, replace });
  try {
    const response = await fetch("generate", { method: "POST", headers: { "Content-Type": "application/json" }, body });
    if (response.ok) return; // the events tell the rest
    const { exists, error } = await response.json();
    busy = false;
    if (exists) idle(`${exists.join(" and ")} already ${exists.length > 1 ? "exist" : "exists"}. Nothing was changed.`, true);
    else idle(error);
  } catch {
    busy = false;
    idle(CLOSED);
  }
  ready();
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
