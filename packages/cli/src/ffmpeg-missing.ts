import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rename, rm, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { bundledFfmpegPath, otherFfmpegs, run, watchInterrupts } from "./generate.js";
import { SCREENS, type GenerateOptions } from "./options.js";
import type { CliIO, RunDeps } from "./run.js";

type Started = (child: ChildProcess) => void;

/** Generous: the first run of a new program waits for the system to check it. */
const VERSION_MS = 60_000;

/** Whether this is an ffmpeg that runs. */
async function works(ffmpeg: string, started: Started = () => {}): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const { code, stdout } = await run(ffmpeg, ["-version"], (child) => {
      timer = setTimeout(() => child.kill(), VERSION_MS);
      started(child);
    });
    return code === 0 && /^ffmpeg version/m.test(stdout);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Asks to download the bundled ffmpeg when there is none to use, before a run that needs it. Resolves
 * with null to carry on, or with the exit code. `command` is what was typed, for the other ways.
 * `stop` is Ctrl+C while the prompt has the terminal.
 */
export async function ensureFfmpeg(
  options: GenerateOptions,
  command: string,
  io: CliIO,
  deps: RunDeps,
  ask: (question: string) => Promise<string | null>,
  stop: AbortSignal,
): Promise<number | null> {
  if (!deps.interactive || options.ffmpeg || process.env.FFMPEG_PATH) return null;
  // Without its video the run stops anyway, and says so.
  if ([options.input, ...SCREENS.map((screen) => options[screen])].some((video) => video !== undefined && !existsSync(video))) return null;
  const path = bundledFfmpegPath();
  if (path && existsSync(path)) return null;
  if (await works("ffmpeg")) return null;
  if (!path) {
    io.stderr.write(
      `ffmpeg not found, and there is none to download for this computer (${process.platform} ${process.arch}). Install ffmpeg on your system, or pass --ffmpeg <path>.\n`,
    );
    return 2;
  }

  const cancelled = () => {
    io.stdout.write(`Nothing was downloaded or changed. Other ways to get ffmpeg:\n\n${otherFfmpegs(command)}\n`);
    return 1;
  };
  io.stdout.write("Scrollframe reads videos with ffmpeg, which is not on this computer: npm blocked its download.\n");
  for (;;) {
    const answer = (await ask("Download it now from github.com/eugeneware/ffmpeg-static? (Y/n) "))?.trim().toLowerCase();
    if (answer === undefined || answer === "n" || answer === "no") return cancelled();
    if (answer === "" || answer === "y" || answer === "yes") break;
  }
  io.stdout.write("Downloading ffmpeg. Press Ctrl+C to stop.\n");
  try {
    await deps.downloadFfmpeg(path, stop);
  } catch (error) {
    // The progress bar can leave the cursor after it.
    if (stop.aborted) {
      io.stdout.write("\n");
      return cancelled();
    }
    io.stderr.write(
      `\nffmpeg could not be downloaded: ${(error as Error).message}. Nothing was changed. Other ways to get it:\n\n${otherFfmpegs(command)}\n`,
    );
    return 2;
  }
  io.stdout.write("ffmpeg is ready.\n\n");
  return null;
}

/** What install.js reports when it fails. */
interface Failure {
  code?: string;
  status?: number;
  message: string;
}

/** Runs install.js with its errors as data on stdout. Stderr stays the terminal, for its progress bar. */
const INSTALL = `
const { writeSync } = require("node:fs");
console.error = (error) => writeSync(1, JSON.stringify({
  code: error.timeout ? "ETIMEDOUT" : error.code,
  status: error.statusCode,
  message: String(error.message || error),
}));
console.warn = () => {};
require(process.argv[1]);
`;

const UNREACHABLE = ["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "ETIMEDOUT"];
const CUT = "the connection was cut before the end";

function whyNotDownloaded({ code = "", status, message }: Failure): string {
  if (UNREACHABLE.includes(code)) return "the server could not be reached; check your connection";
  if (code === "ECONNRESET" || code === "ERR_STREAM_PREMATURE_CLOSE") return CUT;
  if (code.startsWith("Z_")) return "what was downloaded is damaged";
  if (code === "ENOSPC") return "the disk is full";
  if (status !== undefined && status !== 200) return `the server answered ${status}`;
  return message.split("\n")[0]!.replace(/\.$/, "");
}

function whyNotWritten(error: unknown, folder: string): Error {
  const { code, message } = error as NodeJS.ErrnoException;
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") return new Error(`there is no permission to write in ${folder}`);
  return new Error(code === "ENOSPC" ? "the disk is full" : message);
}

/** ffmpeg-static's own install script, writing to `file` instead of its usual place. */
async function runInstaller(file: string, started: Started): Promise<void> {
  const installer = createRequire(import.meta.url).resolve("ffmpeg-static/install.js");
  const child = spawn(process.execPath, ["-e", INSTALL, installer], {
    env: { ...process.env, FFMPEG_BIN: file },
    stdio: ["ignore", "pipe", "inherit"],
  });
  started(child);
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => (output += chunk));
  const code = await new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  if (code === 0) return;
  let failure: Failure = { message: "its install script failed" };
  try {
    failure = JSON.parse(output) as Failure;
  } catch {
    // It ended without saying why.
  }
  throw new Error(whyNotDownloaded(failure));
}

/**
 * install.js can end well with half a file: when a connection is cut, its cache never tells it. Only
 * after the whole file does it make it executable (nothing to see on Windows) and get its README and LICENSE.
 */
async function isComplete(file: string): Promise<boolean> {
  if (existsSync(`${file}.README`) || existsSync(`${file}.LICENSE`)) return true;
  return existsSync(file) && ((await stat(file)).mode & 0o100) !== 0;
}

/** Renames, waiting a little (about 3 s in all) while an antivirus has the new program open, as happens on Windows. */
export async function moveWhenFree(from: string, to: string, move: (from: string, to: string) => Promise<void> = rename, wait = 200): Promise<void> {
  for (let tries = 1; ; tries++) {
    try {
      return await move(from, to);
    } catch (error) {
      if (tries > 5 || !["EPERM", "EACCES", "EBUSY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait * tries));
    }
  }
}

/**
 * Downloads ffmpeg to `path`, where nothing appears until it is complete and runs. Rejects with why
 * not, as the end of a sentence.
 */
export async function downloadFfmpeg(path: string, stop: AbortSignal): Promise<void> {
  const target = resolve(path);
  const folder = dirname(target);
  let child: ChildProcess | null = null;
  const interruption = watchInterrupts(() => child);
  const kill = () => child?.kill();
  stop.addEventListener("abort", kill);
  const stopped = () => stop.aborted || interruption.signal !== null;
  const started: Started = (process) => {
    child = process;
    if (stopped()) process.kill();
  };
  const check = () => {
    if (stopped()) throw new Error("Interrupted.");
  };
  let temporary: string | null = null;
  try {
    temporary = await mkdtemp(join(folder, ".scrollframe-ffmpeg-")).catch((error) => {
      throw whyNotWritten(error, folder);
    });
    const file = join(temporary, basename(target));
    try {
      await runInstaller(file, started);
    } finally {
      check(); // stopped: whatever it said is because of that
    }
    if (!(await isComplete(file))) throw new Error(CUT);
    const runs = await works(file, started);
    check();
    if (!runs) throw new Error("what was downloaded does not run on this computer");
    if (existsSync(target)) return; // another run was faster
    await moveWhenFree(file, target).catch((error) => {
      if (!existsSync(target)) throw whyNotWritten(error, folder);
    });
    for (const note of [".README", ".LICENSE"]) await rename(file + note, target + note).catch(() => {});
  } finally {
    stop.removeEventListener("abort", kill);
    interruption.stop();
    if (temporary) await rm(temporary, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }).catch(() => {});
    if (interruption.signal) process.kill(process.pid, interruption.signal);
  }
}
