import type { ChildProcess } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { closeFramesOnly, ordinaryCommand, retryCommand } from "./closing.js";
import { zoomLimit, type Framing } from "../editor/framing.js";
import { SCREEN_NAME, checkWritable, cropVideos, croppedPath, isThere } from "./crop-video.js";
import { startEditorServer, type EditorRequest, type EditorServer, type EditorState } from "./editor-server.js";
import { FfmpegNotFound, INTERRUPTS, checkOutside, findSequence } from "./generate.js";
import { SCREENS, UsageError, focusOf, pathOf, type GenerateOptions, type ScaffoldFlags, type Screen } from "./options.js";
import { readPreview, type Preview } from "./preview.js";
import type { CliIO, RunDeps } from "./run.js";
import { flagUrl, framesOnlyPlan, planScaffold, withoutSetup, type ScaffoldPlan } from "./scaffold.js";

/** Longer than a reload, or than a page takes to connect again. */
const PAGE_CLOSED_MS = 5000;
/** Under npx, one Ctrl+C can arrive twice: from the terminal and from npx. */
const SAME_SIGNAL_MS = 1000;

/** Why an option makes no sense here, or null. */
function refusal(options: GenerateOptions, flags: ScaffoldFlags): string | null {
  const because = (flag: string, why: string) => `${flag} cannot be used with edit: ${why}`;
  if (!options.auto?.sets) return because("--widths", "those sizes are not cropped, so there is nothing to choose.");
  for (const screen of SCREENS) {
    if (options[screen] !== undefined) {
      return because(`--${screen}`, "that video is used whole, so there is nothing to crop for that screen.");
    }
  }
  const setUp = flags.yes ? "--yes" : flags.framework ? "--framework" : flags.name ? "--name" : !flags.install ? "--no-install" : null;
  if (setUp) return because(setUp, "it only makes frames and videos, and never sets up the project.");
  if (flags.baseUrlGiven && flagUrl(options.baseUrl) === null) {
    return `--base-url must be /path, ./path or https://host/path, without spaces, commas or quotes (got "${options.baseUrl}").`;
  }
  return null;
}

/** Where the frames go: what the CLI would suggest for this project, without setting it up. */
function planFrames(options: GenerateOptions, flags: ScaffoldFlags, deps: RunDeps): ScaffoldPlan {
  try {
    return withoutSetup(planScaffold(deps.detect(deps.cwd), options, flags));
  } catch (error) {
    return framesOnlyPlan(options, (error as Error).message);
  }
}

/** A failure for the page, where nobody should have to read an error code. */
function inPlainWords(what: string, error: unknown, folder: string): string {
  const { code } = error as NodeJS.ErrnoException;
  let why = ". The terminal says why.";
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") why = `: there is no permission to write in ${folder}.`;
  else if (code === "ENOSPC") why = ": the disk is full.";
  else if (error instanceof UsageError) why = `: ${error.message.replace(/[^.]$/, "$&.")}`;
  return `${what} could not be made${why} You can try again.`;
}

interface Interruption {
  readonly stopped: boolean;
  /** Remembers an ffmpeg process, to stop it. */
  started(child: ChildProcess): void;
  check(): void;
  /** Waits for `work`, a generateSequence, which raises again the signal it was stopped by. */
  sequence<T>(work: Promise<T>): Promise<T>;
  end(): void;
}

/**
 * The whole session listens to Ctrl+C, so that it can end by saying what was changed. The first one
 * stops ffmpeg and lets everything clean up after itself; a later one acts at once.
 */
function watchSession(onStop: () => void): Interruption {
  let child: ChildProcess | null = null;
  let stopped = false;
  let stoppedAt = 0;
  let making = false;
  let echo = false;
  const interrupt = (signal: NodeJS.Signals) => {
    if (!stopped) {
      stopped = true;
      stoppedAt = performance.now();
      echo = making;
      child?.kill();
      onStop();
    } else if (performance.now() - stoppedAt < SAME_SIGNAL_MS) {
      // The same one again, or the one generateSequence raises.
    } else if (echo && !making) {
      echo = false; // generateSequence, once it had cleaned up
    } else {
      end();
      process.kill(process.pid, signal);
    }
  };
  const end = () => {
    for (const signal of INTERRUPTS) process.off(signal, interrupt);
  };
  for (const signal of INTERRUPTS) process.on(signal, interrupt);
  return {
    get stopped() {
      return stopped;
    },
    started(process) {
      child = process;
      if (stopped) process.kill();
    },
    check() {
      if (stopped) throw new Error("Interrupted.");
    },
    async sequence(work) {
      making = true;
      try {
        return await work;
      } finally {
        making = false;
      }
    },
    end,
  };
}

/**
 * `scrollframe edit <video>`: resolves with the exit code when the page is closed or on Ctrl+C.
 * `typed` is the command, to repeat it; `prepare` runs once nothing is wrong with it, and may end the run.
 */
export async function runEditor(
  given: GenerateOptions,
  flags: ScaffoldFlags,
  io: CliIO,
  deps: RunDeps,
  typed: string,
  prepare: () => Promise<number | null>,
): Promise<number> {
  const write = (text: string) => io.stdout.write(text);
  const fail = (message: string, code: number) => {
    io.stderr.write(`${message}\n`);
    return code;
  };
  const refused = refusal(given, flags);
  if (refused) return fail(`${refused}\nNothing was changed.`, 2);
  if (!existsSync(given.input)) return fail(`Video not found: ${given.input}`, 2);

  const plan = planFrames(given, flags, deps);
  try {
    await checkOutside(plan.generate);
  } catch (error) {
    if (error instanceof UsageError) return fail(`${error.message}\nNothing was changed.`, 2);
    throw error;
  }
  const ended = await prepare();
  if (ended !== null) return ended;
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => (finish = resolve));
  const interruption = watchSession(() => finish());
  let server: EditorServer | null = null;
  try {
    write(`Preparing the preview of ${given.input}...\n`);
    let preview: Preview;
    try {
      preview = await readPreview(given.input, given.ffmpeg, interruption.started);
      interruption.check();
    } catch (error) {
      if (interruption.stopped) {
        write("Nothing was changed.\n");
        return 1;
      }
      if (error instanceof FfmpegNotFound) return fail(error.messageFor(typed), 2);
      return error instanceof UsageError ? fail(error.message, 2) : fail(`Unexpected error: ${(error as Error).message}`, 1);
    }
    if (preview.images.length === 0) {
      const command = ordinaryCommand({ ...plan.generate, focus: undefined, zoomOut: undefined }, flags);
      const how = command ? `with:\n  ${command}` : "with the same command without edit.";
      return fail(`${given.input} needs no crop: phones and tablets use the whole video. Make its frames ${how}`, 2);
    }
    try {
      await checkOutside(plan.generate, preview.frame); // now with the names that depend on the video
    } catch (error) {
      if (error instanceof UsageError) return fail(`${error.message}\nNothing was changed.`, 2);
      throw error;
    }

    const session = createSession(plan, flags, preview, interruption, io, deps, () => {
      server?.update();
      endWhenClosed();
    });
    let opened = false;
    let pages = 0;
    let closing: NodeJS.Timeout | undefined;
    const endWhenClosed = () => {
      clearTimeout(closing);
      if (opened && pages === 0 && !session.state().busy) closing = setTimeout(finish, PAGE_CLOSED_MS);
    };
    server = await startEditorServer({
      ...session,
      pages(open) {
        opened = true;
        pages = open;
        endWhenClosed();
      },
    });
    write(`Choose the crops here:\n  ${server.url}\nClose that page or press Ctrl+C to finish.\n`);
    if (deps.interactive) await deps.openBrowser(server.openingUrl).catch(() => {}); // the address is already printed
    await finished;
    clearTimeout(closing);
    await session.settled();
    await server.close();
    clearTimeout(closing);

    const made = session.framesMade();
    if (!made) {
      write("Nothing was changed.\n");
      return 1;
    }
    const what = session.videosMade() ? "the frames and the videos" : "the frames";
    if (retryCommand(made, flags, null)) write(`\n${closeFramesOnly({ ...plan, generate: made }, plan.generate, flags, what)}`);
    else write(`\nNot set up: only ${what} were generated. The ordinary command, without edit, sets the project up.\n`);
    return 0;
  } finally {
    interruption.end();
  }
}

/** What the page shows and asks for. `changed` is called with every new state. */
function createSession(
  plan: ScaffoldPlan,
  flags: ScaffoldFlags,
  preview: Preview,
  interruption: Interruption,
  io: CliIO,
  deps: RunDeps,
  changed: () => void,
) {
  const { generate: options } = plan;
  const { input } = options;
  const write = (text: string) => io.stdout.write(text);
  const folder = `${options.out.replace(/[\\/]+$/, "")}/`;
  const cropped = SCREENS.filter((screen) => preview.screens[screen]);
  const targets = cropped.map((screen) => croppedPath(input, screen));

  let state: EditorState = { busy: false, doing: "", message: "" };
  /** A request is being checked: nobody is told until it is accepted, but no other one gets in. */
  let checking = false;
  let working: Promise<void> = Promise.resolve();
  /** What this session wrote, which it replaces without asking. */
  let made: GenerateOptions | null = null;
  const written = new Set<string>();
  const set = (next: Partial<EditorState>) => {
    state = { ...state, ...next };
    changed();
  };

  /** The crops asked for, never zoomed out beyond the limit. A screen that is not cropped repeats the other one. */
  function framings(request: EditorRequest): Record<Screen, Framing> {
    const framingOf = (screen: Screen): Framing => {
      const { shape } = preview.screens[screen]!;
      const asked = request[screen];
      // Hundredths, so that the printed command can always repeat them.
      const [start, end, zoom] = [asked.focus, asked.move ? asked.end : asked.focus, asked.zoom].map((value) => Math.round(value * 100) / 100);
      const focus = [start!, end!] as const;
      const { gaps, limit } = zoomLimit(preview.edges, preview.frame, shape, focus);
      return { shape, focus, zoom: Math.min(zoom!, limit), gaps };
    };
    const [first, second = first] = cropped.map(framingOf);
    return { mobile: preview.screens.mobile ? first! : second!, tablet: second! };
  }

  /** What generating would replace: how the page names it, and which videos are there. */
  async function alreadyThere({ videos, replace }: EditorRequest): Promise<{ names: string[]; there: string[] }> {
    const names: string[] = [];
    const there: string[] = [];
    await checkOutside(options, preview.frame); // it may have got there with the page open
    const sequence = await findSequence(options.out);
    if (sequence.length > 0 && !made && !options.force) names.push(folder);
    if (videos) {
      for (const target of targets) {
        if (!isThere(target)) continue;
        // The system's own spelling: on macOS and Windows one file can be written in more than one way.
        if (existsSync(target) && realpathSync.native(target) === realpathSync.native(input)) {
          throw new UsageError(`${basename(target)} is the video being edited, so it cannot be replaced.`);
        }
        there.push(target);
        if (!written.has(target)) names.push(basename(target));
      }
    }
    // Not even --force answers for the videos: `hero-mobile.mp4` may be the one the person made for phones.
    return { names: replace ? [] : names, there };
  }

  /** `replace` are the videos there when it was asked, which may be replaced. */
  async function make(request: EditorRequest, replace: string[]): Promise<string> {
    const crops = framings(request);
    const focus = { mobile: focusOf(...crops.mobile.focus), tablet: focusOf(...crops.tablet.focus) };
    const zoomOut = { mobile: crops.mobile.zoom, tablet: crops.tablet.zoom };
    const zoomed = zoomOut.mobile > 0 || zoomOut.tablet > 0;
    const chosen: GenerateOptions = { ...options, focus, zoomOut: zoomed ? zoomOut : undefined, force: options.force || request.replace || made !== null };
    const videosFailed = (error: unknown) => {
      io.stderr.write(`The videos could not be made: ${(error as Error).message}\n`);
      return inPlainWords("The videos", error, resolve(dirname(input)));
    };
    if (request.videos) {
      try {
        await checkWritable(input);
      } catch (error) {
        return videosFailed(error);
      }
    }
    let frameCount = 0;
    try {
      const log = (line: string) => {
        interruption.check(); // Ctrl+C before generateSequence listens to it
        write(`${line}\n`);
      };
      set({ doing: "the frames" }); // the first one of a 4K video takes a moment
      const progress = (done: number, total: number) => set({ doing: `frame ${done} of ${total}` });
      const { manifest, manifestPath } = await interruption.sequence(deps.generate(chosen, log, progress, preview.edges));
      frameCount = manifest.frameCount;
      made = chosen;
      write(`Done: ${manifest.frameCount} frames -> ${manifestPath}\n`);
      const command = retryCommand(chosen, flags, null);
      if (command) write(`\nThe same frames from the terminal:\n  ${command}\n\n`);
    } catch (error) {
      if (interruption.stopped) return "";
      io.stderr.write(`The frames could not be made: ${(error as Error).message}\n`);
      return inPlainWords("The frames", error, folder);
    }
    const frames = `the frames are in ${folder}`;
    const keepGoing = "You can close this page or keep adjusting.";
    if (!request.videos) return `Done: ${frames}. ${keepGoing}`;
    try {
      const files = await cropVideos({
        ffmpeg: preview.ffmpeg,
        input,
        duration: preview.duration,
        frames: frameCount,
        crops: cropped.map((screen) => ({ screen, ...crops[screen] })),
        replace: new Set([...replace, ...written]),
        started: interruption.started,
        check: interruption.check,
        progress: (screen, percent) => set({ doing: `the ${SCREEN_NAME[screen]} video: ${percent}%` }),
      });
      for (const file of files) {
        written.add(file);
        write(`Wrote ${file}\n`);
      }
      const videos = files.length > 1 ? "the two videos are" : "the video is";
      return `Done: ${frames} and ${videos} next to ${basename(input)}. ${keepGoing}`;
    } catch (error) {
      if (interruption.stopped) return "";
      return `T${frames.slice(1)}. ${videosFailed(error)}`;
    }
  }

  return {
    session: {
      video: basename(input),
      folder,
      videos: targets.map((target) => basename(target)),
      images: preview.images.length,
      frame: preview.frame,
      ratio: preview.frame.width / preview.frame.height,
      screens: Object.fromEntries(
        SCREENS.map((screen) => {
          const crop = preview.screens[screen];
          const [focus, end] = pathOf(options.focus?.[screen] ?? crop?.suggested);
          return [screen, crop && { ...crop, focus, move: focus !== end, end, zoom: options.zoomOut?.[screen] ?? 0 }];
        }),
      ),
    },
    images: preview.images,
    edges: Buffer.from(preview.edges.data.buffer),
    state: () => state,
    /** The options of the last frames made, or null. */
    framesMade: () => made,
    videosMade: () => written.size > 0,
    settled: () => working,
    async generate(request: EditorRequest): Promise<{ status: number; body: unknown }> {
      const refused = { status: 409, body: { error: "Something is already being generated. Wait until it ends." } };
      if (state.busy || checking || interruption.stopped) return refused;
      checking = true; // before anything is awaited: another page may ask too
      let there: string[];
      try {
        const found = await alreadyThere(request);
        if (found.names.length > 0) return { status: 409, body: { exists: found.names } };
        if (interruption.stopped) return refused;
        there = found.there;
        set({ busy: true, doing: "", message: "" });
      } catch (error) {
        io.stderr.write(`${(error as Error).message}\n`);
        const message = error instanceof UsageError ? error.message : inPlainWords("The frames", error, folder);
        return { status: 422, body: { error: message } };
      } finally {
        checking = false;
      }
      working = make(request, there).then((message) => set({ busy: false, doing: "", message }));
      return { status: 202, body: {} };
    },
  };
}
