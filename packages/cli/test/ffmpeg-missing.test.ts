import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { gzipSync } from "node:zlib";
import { parseManifest } from "@scrollframe/core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadFfmpeg, moveWhenFree } from "../src/ffmpeg-missing.js";
import { generateSequence, resolveFfmpeg, runCli, type RunDeps } from "../src/index.js";

const require = createRequire(import.meta.url);
const windows = process.platform === "win32";
const NAME = windows ? "ffmpeg.exe" : "ffmpeg";
const ffmpeg = resolveFfmpeg();
const hasFfmpeg = spawnSync(ffmpeg, ["-version"]).status === 0;
const scratch = mkdtempSync(join(tmpdir(), "scrollframe-missing-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 10 }));
const newFolder = () => mkdtempSync(join(scratch, "d-"));
const video = join(scratch, "hero.mp4");
beforeAll(() => {
  if (!hasFfmpeg) return writeFileSync(video, "");
  spawnSync(ffmpeg, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=10:duration=1", video]);
});

const forget = () => delete require.cache[require.resolve("ffmpeg-static")];
/** Where the bundled ffmpeg should be, in a folder without it, and with none on PATH. */
let missing: string;
beforeEach(() => {
  missing = join(newFolder(), NAME);
  vi.stubEnv("FFMPEG_BIN", missing);
  vi.stubEnv("FFMPEG_PATH", "");
  vi.stubEnv("PATH", newFolder());
  forget();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  forget();
});
const beside = (path = missing) => readdirSync(join(path, "..")).sort();

const QUESTION = "Download it now from github.com/eugeneware/ffmpeg-static? (Y/n) ";
const WHY = "Scrollframe reads videos with ffmpeg, which is not on this computer: npm blocked its download.\n";
const ways = (command: string) =>
  [
    "",
    `  npx --allow-scripts=ffmpeg-static -p "@scrollframe/cli" -p ffmpeg-static scrollframe ${command}`,
    "  npm install-scripts approve ffmpeg-static && npm rebuild ffmpeg-static   (installed in a project)",
    "  install ffmpeg on your system, or pass --ffmpeg <path>",
    "",
  ].join("\n");
const notFound = (command: string) =>
  `ffmpeg not found. The ffmpeg bundled with scrollframe (ffmpeg-static) was not downloaded, usually because
its install script was blocked (npm 12+ blocks dependency install scripts by default). Fix it with one of:
${ways(command)}`;

const fakeGenerate: RunDeps["generate"] = async (options) => ({
  manifestPath: join(options.out, "manifest.json"),
  manifest: parseManifest({
    version: 1,
    frameCount: 10,
    baseUrl: options.baseUrl,
    pattern: "frame-{index}.webp",
    padding: 4,
    poster: "poster.webp",
    sets: [{ name: "desktop", maxViewportWidth: null, width: 960, height: 540, dir: "desktop" }],
  }),
  bytesBySet: {},
});

/** A run in an empty folder with a person who gives `answers`, and then ends the input. */
function person(answers: (string | null)[], overrides: Partial<RunDeps> = {}) {
  const out = { stdout: "", stderr: "" };
  const questions: string[] = [];
  const generate = vi.fn(fakeGenerate);
  const download = vi.fn(async (_path: string, _signal: AbortSignal) => {});
  const deps: Partial<RunDeps> = {
    cwd: newFolder(),
    interactive: true,
    ask: async (question) => {
      questions.push(question);
      return answers.shift() ?? null;
    },
    generate,
    downloadFfmpeg: download,
    ...overrides,
  };
  const io = { stdout: { write: (chunk: string) => (out.stdout += chunk) }, stderr: { write: (chunk: string) => (out.stderr += chunk) } };
  return { out, questions, generate, download, run: (...argv: string[]) => runCli(argv, io, deps) };
}

describe("S2: asking in a terminal", () => {
  it.each(["", "y", "YES"])("downloads it after %j and carries on with the same run", async (answer) => {
    const cli = person([answer, "n"]);
    expect(await cli.run(video)).toBe(0);
    expect(cli.questions).toEqual([QUESTION, "Framework? (next / react / angular / vue / html, or n = frames only) "]);
    expect(cli.out.stdout.startsWith(WHY)).toBe(true);
    expect(cli.download.mock.calls.map(([path]) => path)).toEqual([missing]);
    expect(cli.generate).toHaveBeenCalledTimes(1);
    expect(cli.out.stderr).toBe("");
  });

  it.each([["n"], ["No"], [null]])("%j downloads nothing, prints the other ways and exits 1", async (answer) => {
    const cli = person([answer]);
    expect(await cli.run(video)).toBe(1);
    expect(cli.out).toEqual({ stdout: `${WHY}Nothing was downloaded or changed. Other ways to get ffmpeg:\n${ways(quoted(video))}`, stderr: "" });
    expect(cli.download).not.toHaveBeenCalled();
    expect(cli.generate).not.toHaveBeenCalled();
    expect(beside()).toEqual([]);
  });

  it("asks again after any other answer: only a yes downloads", async () => {
    const cli = person(["what?", "n"]);
    expect(await cli.run(video)).toBe(1);
    expect(cli.questions).toEqual([QUESTION, QUESTION]);
    expect(cli.download).not.toHaveBeenCalled();
  });

  it("asks also with --yes, which is no consent to download", async () => {
    const cli = person(["n"]);
    expect(await cli.run(video, "--yes")).toBe(1);
    expect(cli.questions).toEqual([QUESTION]);
    expect(cli.download).not.toHaveBeenCalled();
  });

  it("asks for edit before preparing anything, and prints commands with edit", async () => {
    const cli = person(["n"]);
    expect(await cli.run("edit", video)).toBe(1);
    expect(cli.questions).toEqual([QUESTION]);
    expect(cli.out.stdout).toBe(`${WHY}Nothing was downloaded or changed. Other ways to get ffmpeg:\n${ways(`edit ${quoted(video)}`)}`);
  });

  it("asks a deprecated `confirm` too", async () => {
    const confirm = vi.fn(async () => false);
    const cli = person([], { ask: undefined, confirm });
    expect(await cli.run(video)).toBe(1);
    expect(confirm.mock.calls).toEqual([[QUESTION]]);
  });

  it.skipIf(!hasFfmpeg)("makes the frames with it, in the same run", async () => {
    const cwd = newFolder();
    const downloadFfmpeg = async (path: string) => copyFileSync(ffmpeg, path);
    const out = join(cwd, "frames");
    const cli = person(["", "n"], { cwd, downloadFfmpeg, generate: generateSequence });
    expect(await cli.run(video, "-o", out, "--frames", "3")).toBe(0);
    expect(existsSync(join(out, "manifest.json"))).toBe(true);
  }, 60_000);

  it.skipIf(!hasFfmpeg)("uses it for edit", async () => {
    const text = join(newFolder(), "text.mp4");
    writeFileSync(text, "no video");
    const cli = person(["y"], { downloadFfmpeg: async (path: string) => copyFileSync(ffmpeg, path) });
    expect(await cli.run("edit", text)).toBe(2);
    expect(cli.out.stderr).toBe(`Could not read the video duration of ${text}.\n`); // said after running it
  }, 60_000);

  it("does not ask before an error that needs no ffmpeg", async () => {
    const cli = person([""]);
    expect(await cli.run("edit", "no-such.mp4")).toBe(2);
    expect(await cli.run("edit", video, "--yes")).toBe(2);
    expect(await cli.run(video, "--base-url", "a b")).toBe(2);
    await cli.run("no-such.mp4");
    expect(cli.questions).not.toContain(QUESTION);
    expect(cli.download).not.toHaveBeenCalled();
  });
});

/** The path as the commands print it. */
function quoted(path: string) {
  return /^[A-Za-z0-9_./:+=-]+$/.test(path) ? path : `"${path}"`;
}

describe("S2: one prompt for the whole run", () => {
  function tty() {
    const stdin = Object.assign(new PassThrough(), { isTTY: true });
    let written = "";
    const stdout = Object.assign(new PassThrough(), { isTTY: true, columns: 200 });
    stdout.on("data", (chunk: Buffer) => (written += chunk));
    return { stdin, stdout, output: () => written };
  }

  it("keeps the answers typed ahead for the questions that follow", async () => {
    const { stdin, stdout, output } = tty();
    const cwd = newFolder();
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ dependencies: { next: "16", react: "19" } }));
    mkdirSync(join(cwd, "app"));
    const download = vi.fn(async () => {
      stdin.write("y\n"); // while it downloads
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const io = { stdin, stdout, stderr: { write: () => true } };
    const done = runCli([video, "--no-install"], io, { cwd, generate: fakeGenerate, downloadFfmpeg: download });
    stdin.write("\n");
    expect(await done).toBe(0);
    expect(download).toHaveBeenCalledTimes(1);
    expect(output()).toContain("Continue? (Y = yes / e = edit / n = frames only) ");
    expect(existsSync(join(cwd, "components/HeroSequence.jsx"))).toBe(true);
  });

  it("Ctrl+C while it downloads stops the download and ends as cancelled", async () => {
    const { stdin, stdout, output } = tty();
    const generate = vi.fn(fakeGenerate);
    const download = (_path: string, signal: AbortSignal) =>
      new Promise<void>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("stopped")));
        stdin.write("\x03");
      });
    let stderr = "";
    const io = { stdin, stdout, stderr: { write: (chunk: string) => (stderr += chunk) } };
    const done = runCli([video], io, { cwd: newFolder(), generate, downloadFfmpeg: download });
    stdin.write("y\n");
    expect(await done).toBe(1);
    expect(output().replaceAll("\r\n", "\n")).toContain(`Nothing was downloaded or changed. Other ways to get ffmpeg:\n${ways(quoted(video))}`);
    expect(stderr).toBe("");
    expect(generate).not.toHaveBeenCalled();
  });
});

describe("S4: it cannot be downloaded", () => {
  it.each([[[]], [["edit"]]])("says why in one sentence, then the other ways, and exits 2 (%j)", async (edit) => {
    const cli = person([""], { downloadFfmpeg: async () => Promise.reject(new Error("the server could not be reached")) });
    expect(await cli.run(...edit, video)).toBe(2);
    const command = [...edit, quoted(video)].join(" ");
    expect(cli.out.stderr).toBe(`\nffmpeg could not be downloaded: the server could not be reached. Nothing was changed. Other ways to get it:\n${ways(command)}`);
    expect(cli.generate).not.toHaveBeenCalled();
  });

  it("does not offer a download for a platform without one", async () => {
    vi.stubEnv("FFMPEG_BIN", "");
    vi.stubEnv("npm_config_platform", "sunos");
    forget();
    const cli = person([""]);
    expect(await cli.run(video)).toBe(2);
    expect(cli.questions).toEqual([]);
    expect(cli.out).toEqual({
      stdout: "",
      stderr: `ffmpeg not found, and there is none to download for this computer (${process.platform} ${process.arch}). Install ffmpeg on your system, or pass --ffmpeg <path>.\n`,
    });
  });
});

describe("S5: without a terminal", () => {
  const script = (...argv: string[]) => {
    const cli = person([], { interactive: false, generate: generateSequence });
    return cli.run(...argv).then((code) => ({ code, ...cli }));
  };

  it.each([
    [[], ""],
    [["--focus", "26%-74%,50%", "--zoom-out=15%", "-o", "my frames", "--force"], ' --focus "26-74,50" --zoom-out=15 -o "my frames" --force'],
    [["--yes", "--framework", "react", "-o", "public/x", "-b", "/x"], " --yes --framework react -o public/x -b /x"],
  ])("prints the command to copy with the arguments given: %j", async (more, printed) => {
    const { code, out, questions, download } = await script(video, ...more);
    expect(code).toBe(2);
    expect(out.stderr).toBe(notFound(quoted(video) + printed));
    expect(out.stdout).not.toContain("ffmpeg"); // only the plan, with --yes
    expect(questions).toEqual([]);
    expect(download).not.toHaveBeenCalled();
    expect(beside()).toEqual([]);
  });

  it("includes edit when it was used", async () => {
    const { code, out } = await script("edit", video, "--focus", "70%");
    expect(code).toBe(2);
    expect(out.stderr).toBe(notFound(`edit ${quoted(video)} --focus 70`));
  });

  it("prints <video> when something cannot be quoted", async () => {
    const odd = join(newFolder(), "50% $off.mp4");
    writeFileSync(odd, "");
    expect((await script(odd)).out.stderr).toBe(notFound("<video>"));
    expect((await script("edit", odd)).out.stderr).toBe(notFound("edit <video>"));
  });
});

describe("S3: moving it into place while something else has it open", () => {
  const failing = (code: string, times: number) => {
    let left = times;
    return vi.fn(async () => {
      if (left-- > 0) throw Object.assign(new Error(code), { code });
    });
  };

  it.each(["EPERM", "EACCES", "EBUSY"])("tries again after %s, as an antivirus causes on Windows", async (code) => {
    const move = failing(code, 2);
    await moveWhenFree("a", "b", move, 1);
    expect(move.mock.calls).toEqual([["a", "b"], ["a", "b"], ["a", "b"]]);
  });

  it("gives up in the end, and at once when waiting cannot help", async () => {
    const held = failing("EBUSY", Infinity);
    await expect(moveWhenFree("a", "b", held, 1)).rejects.toMatchObject({ code: "EBUSY" });
    expect(held).toHaveBeenCalledTimes(6);
    const full = failing("ENOSPC", Infinity);
    await expect(moveWhenFree("a", "b", full, 1)).rejects.toMatchObject({ code: "ENOSPC" });
    expect(full).toHaveBeenCalledTimes(1);
  });
});

describe("S6: ffmpeg is there", () => {
  const quiet = async (...argv: string[]) => {
    const cli = person([]);
    await cli.run(video, "--yes", ...argv);
    expect(cli.questions).toEqual([]);
    expect(cli.download).not.toHaveBeenCalled();
    expect(cli.out.stdout).not.toContain("on this computer");
    expect(cli.generate).toHaveBeenCalledTimes(1);
  };

  it("does not ask when the bundled one is there", async () => {
    writeFileSync(missing, "");
    await quiet();
  });
  it("does not ask with --ffmpeg", () => quiet("--ffmpeg", "mine"));
  it("does not ask with FFMPEG_PATH", () => {
    vi.stubEnv("FFMPEG_PATH", "mine");
    return quiet();
  });
  it.skipIf(windows)("does not ask when one on PATH works, and asks when it does not", async () => {
    const onPath = join(process.env.PATH!, "ffmpeg");
    writeFileSync(onPath, '#!/bin/sh\necho "ffmpeg version 7"\n');
    chmodSync(onPath, 0o755);
    await quiet();
    writeFileSync(onPath, "#!/bin/sh\nexit 1\n");
    const cli = person(["n"]);
    expect(await cli.run(video)).toBe(1);
    expect(cli.questions).toEqual([QUESTION]);
  });
});

describe("S3: the download itself, from a local server", { timeout: 60_000 }, () => {
  const program = () => (windows ? readFileSync(ffmpeg) : Buffer.concat([Buffer.from('#!/bin/sh\necho "ffmpeg version fake"\nexit 0\n#'), Buffer.alloc(200_000, "x")]));
  let server: Server;
  let gz: Buffer;
  let answer: (response: ServerResponse) => void;
  let notes: (response: ServerResponse, name: string) => void;
  const complete = (response: ServerResponse) => response.end(gz);
  /** GitHub sends an ETag: ffmpeg-static then reads the answer in another way. */
  const half = (response: ServerResponse, etag: boolean) => {
    response.writeHead(200, { "content-length": gz.length, ...(etag ? { etag: '"1"' } : {}) });
    response.write(gz.subarray(0, gz.length / 2));
  };

  beforeEach(async () => {
    gz = gzipSync(program(), { level: 0 });
    answer = complete;
    notes = (response, name) => response.end(name);
    server = createServer((request, response) => {
      if (request.url!.endsWith(".gz")) answer(response);
      else notes(response, request.url!.split(".").at(-1)!);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    vi.stubEnv("FFMPEG_BINARIES_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    // Its cache of downloads goes to the home folder, and a proxy would not find this server.
    const home = newFolder();
    for (const name of ["HOME", "XDG_CACHE_HOME", "LOCALAPPDATA", "APPDATA"]) vi.stubEnv(name, home);
    for (const name of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"]) vi.stubEnv(name, "");
  });
  afterEach(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  const download = (signal = new AbortController().signal) => downloadFfmpeg(missing, signal);
  const FILES = [NAME, `${NAME}.LICENSE`, `${NAME}.README`];

  it("leaves a program that runs, with its README and LICENSE, and nothing else", async () => {
    await download();
    expect(beside()).toEqual(FILES);
    expect(readFileSync(missing).equals(program())).toBe(true);
    expect(readFileSync(`${missing}.LICENSE`, "utf8")).toBe("LICENSE");
    expect(spawnSync(missing, ["-version"], { encoding: "utf8" }).stdout).toMatch(/^ffmpeg version/);
  });

  it("does not need the README", async () => {
    notes = (response, name) => response.writeHead(name === "README" ? 404 : 200).end(name);
    await download();
    expect(beside()).toEqual([NAME, `${NAME}.LICENSE`]);
  });

  it.each([true, false])("refuses one cut half way (with an ETag: %s)", async (etag) => {
    answer = (response) => {
      half(response, etag);
      setTimeout(() => response.destroy(), 100);
    };
    await expect(download()).rejects.toThrow(/^the connection was cut before the end$/);
    expect(beside()).toEqual([]);
  });

  it.each<[string, (response: ServerResponse) => void, RegExp]>([
    ["a 404", (response) => response.writeHead(404).end(), /^the server answered 404$/],
    ["something that is not the file", (response) => response.end("<html>"), /^what was downloaded is damaged$/],
    ["something that is not a program", (response) => response.end(gzipSync("not a program")), /^what was downloaded does not run on this computer$/],
  ])("refuses %s", async (_name, given, why) => {
    answer = given;
    await expect(download()).rejects.toThrow(why);
    expect(beside()).toEqual([]);
  });

  it("says that there is no connection", async () => {
    vi.stubEnv("FFMPEG_BINARIES_URL", "http://127.0.0.1:1");
    await expect(download()).rejects.toThrow(/^the server could not be reached; check your connection$/);
    expect(beside()).toEqual([]);
  });

  it.skipIf(windows || process.getuid?.() === 0)("says that the folder cannot be written", async () => {
    const folder = join(missing, "..");
    chmodSync(folder, 0o555);
    try {
      await expect(download()).rejects.toThrow(`there is no permission to write in ${folder}`);
      expect(beside()).toEqual([]);
    } finally {
      chmodSync(folder, 0o755);
    }
  });

  it("leaves nothing when it is stopped", async () => {
    const stop = new AbortController();
    answer = (response) => {
      half(response, true);
      setTimeout(() => stop.abort(), 100);
    };
    await expect(download(stop.signal)).rejects.toThrow("Interrupted.");
    expect(beside()).toEqual([]);
  });

  it("leaves nothing when a signal stops it, and raises it again", async () => {
    const kill = vi.spyOn(process, "kill").mockReturnValue(true);
    const listeners = process.listenerCount("SIGINT");
    answer = (response) => {
      half(response, true);
      setTimeout(() => process.emit("SIGINT", "SIGINT"), 100);
    };
    await expect(download()).rejects.toThrow("Interrupted.");
    expect(kill.mock.calls).toEqual([[process.pid, "SIGINT"]]);
    expect(process.listenerCount("SIGINT")).toBe(listeners);
    expect(beside()).toEqual([]);
  });

  it("lets two runs download at once", async () => {
    await Promise.all([download(), download()]);
    expect(beside()).toEqual(FILES);
    expect(readFileSync(missing).equals(program())).toBe(true);
  });

  it("leaves one that another run put there first", async () => {
    answer = (response) => {
      writeFileSync(missing, "theirs");
      complete(response);
    };
    await download();
    expect(beside()).toEqual([NAME]);
    expect(readFileSync(missing, "utf8")).toBe("theirs");
  });

  it("is what a run uses after a yes", async () => {
    const cli = person([""], { downloadFfmpeg });
    expect(await cli.run(video, "--yes")).toBe(0);
    expect(beside()).toEqual(FILES);
    expect(cli.generate).toHaveBeenCalledTimes(1);
  });
});
