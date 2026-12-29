import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { request as httpRequest, type ClientRequest, type OutgoingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { openBrowser, openCommand } from "../src/browser.js";
import { cropBox } from "../src/crop-video.js";
import { HELP, generateSequence, parseCliArgs, resolveFfmpeg, runCli, type GenerateOptions, type RunDeps } from "../src/index.js";

const ffmpeg = resolveFfmpeg();
const hasFfmpeg = spawnSync(ffmpeg, ["-version"]).status === 0;
const scratch = mkdtempSync(join(tmpdir(), "scrollframe-edit-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const at = (...names: string[]) => join(scratch, ...names);
const posixIt = it.skipIf(process.platform === "win32");

function ff(...args: string[]) {
  const made = spawnSync(ffmpeg, ["-y", "-loglevel", "error", ...args]);
  if (made.status !== 0) throw new Error(made.stderr.toString());
}

/** A clip whose left, middle and right thirds are red, green and blue. */
function thirds(file: string, width: number, height: number, ...more: string[]) {
  const third = Math.floor(width / 3);
  const boxes = `format=rgb24,drawbox=x=${third}:w=${third}:color=lime:t=fill,drawbox=x=${2 * third}:w=${width}:color=blue:t=fill`;
  ff("-f", "lavfi", "-i", `color=red:size=${width}x${height}:rate=10:duration=1`, ...more, "-vf", boxes, file);
}

interface Session {
  video: string;
  folder: string;
  videos: string[];
  images: number;
  ratio: number;
  screens: Record<"mobile" | "tablet", { half: number; focus: number; suggested: number } | null>;
}
interface State {
  busy: boolean;
  doing: string;
  message: string;
}
interface Reply {
  status: number;
  headers: Record<string, unknown>;
  body: Buffer;
  json(): any;
}

function send(url: string, options: { method?: string; headers?: OutgoingHttpHeaders; body?: string } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, { method: options.method ?? "GET", headers: options.headers }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("error", reject);
      response.on("end", () => {
        const body = Buffer.concat(chunks);
        resolve({ status: response.statusCode!, headers: response.headers, body, json: () => JSON.parse(body.toString()) });
      });
    });
    request.on("error", reject);
    request.end(options.body);
  });
}
const post = (url: string, body: unknown, headers: OutgoingHttpHeaders = {}) =>
  send(`${url}generate`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: new URL(url).origin, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

/** What the page sends. */
const asking = (ask: Ask = {}) => {
  const { mobile, tablet } = ask.focus ?? { mobile: 50, tablet: 50 };
  return { mobile: { focus: mobile }, tablet: { focus: tablet }, videos: ask.videos ?? false, replace: ask.replace ?? false };
};
interface Ask {
  focus?: { mobile: number; tablet: number };
  videos?: boolean;
  replace?: boolean;
}

/** A page left open: what it hears through its events connection. */
class Page {
  states: State[] = [];
  text = "";
  private request: ClientRequest;
  constructor(url: string) {
    this.request = httpRequest(`${url}events`, (response) => {
      response.on("error", () => {});
      response.on("data", (chunk: Buffer) => {
        this.text += chunk;
        this.states = [...this.text.matchAll(/event: state\ndata: (.*)\n\n/g)].map((match) => JSON.parse(match[1]!));
      });
    });
    this.request.on("error", () => {});
    this.request.end();
  }
  get last(): State {
    return this.states.at(-1)!;
  }
  close() {
    this.request.destroy();
  }
}

const until = (check: () => unknown) => vi.waitFor(() => expect(check()).toBeTruthy(), { timeout: 30_000, interval: 10 });

const running: { page?: Page; done: Promise<unknown> }[] = [];

/** Starts the CLI and waits for its address, or for its end when there is none. */
async function launch(argv: string[], deps: Partial<RunDeps> = {}) {
  const out = { stdout: "", stderr: "" };
  let code: number | undefined;
  const done = runCli(
    argv,
    { stdout: { write: (chunk) => (out.stdout += chunk) }, stderr: { write: (chunk) => (out.stderr += chunk) } },
    { cwd: scratch, interactive: false, ...deps },
  ).then((result) => (code = result));
  running.push({ done });
  const address = () => /http:\/\/127\.0\.0\.1:\d+\/[\w-]+\//.exec(out.stdout)?.[0];
  await until(() => address() || code !== undefined);
  return { out, done, url: address()!, code: () => code };
}
const ctrlC = () => process.emit("SIGINT", "SIGINT");

async function edit(argv: string[], deps: Partial<RunDeps> = {}) {
  const cli = await launch(["edit", ...argv], deps);
  expect(cli.out.stderr).toBe("");
  const page = new Page(cli.url);
  await until(() => page.states.length > 0);
  return {
    ...cli,
    page,
    session: async (): Promise<Session> => (await send(`${cli.url}session`)).json(),
    /** Asks for files and waits for the end. Resolves with the final message, or with what was refused. */
    async generate(ask: Ask = {}) {
      const seen = page.states.length;
      const reply = await post(cli.url, asking(ask));
      if (reply.status !== 202) return reply.json();
      const ended = () => page.states.slice(seen).find((state) => !state.busy && state.message);
      await until(ended);
      return ended()!.message;
    },
    async end() {
      ctrlC();
      return cli.done;
    },
  };
}

afterEach(async () => {
  vi.restoreAllMocks();
  // A failed test must not leave its editor open for the next one.
  if (process.listenerCount("SIGINT") > 0) ctrlC();
  await Promise.all(running.splice(0).map(({ done }) => done));
});

/** Every file of a folder, with its content. */
const files = (dir: string) =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true })
      .map(String)
      .sort()
      .filter((file) => statSync(join(dir, file)).isFile())
      .map((file) => [file, readFileSync(join(dir, file)).toString("base64")]),
  );

/** The colours at 10%, 50% and 90% of the width of an image, such as "RGB". */
async function colours(file: string | Buffer) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return [0.1, 0.5, 0.9]
    .map((x) => {
      const from = (Math.floor(info.height / 2) * info.width + Math.floor(x * info.width)) * 3;
      const pixel = [...data.subarray(from, from + 3)];
      return "RGB"[pixel.indexOf(Math.max(...pixel))];
    })
    .join("");
}
/** The first frame of a video. */
function frame(file: string): Buffer {
  const { stdout } = spawnSync(ffmpeg, ["-loglevel", "error", "-i", file, "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1"], { maxBuffer: 2 ** 26 });
  return stdout;
}
const about = (file: string) => spawnSync(ffmpeg, ["-hide_banner", "-i", file]).stderr.toString();

describe("scrollframe edit: the command", () => {
  it("alone, `edit` is still a video", async () => {
    for (const argv of [["edit"], ["edit", "--frames", "4"], ["edit", "-o", "somewhere"]]) {
      const { out, done } = await launch(argv);
      expect([await done, out]).toEqual([2, { stdout: "", stderr: "Video not found: edit\n" }]);
    }
  });

  it("is in the help", () => {
    expect(HELP).toContain("scrollframe edit <video>");
  });

  it.each([
    [["--widths", "320,640,960"], "--widths cannot be used with edit: those sizes are not cropped, so there is nothing to choose."],
    [["--mobile", "m.mp4"], "--mobile cannot be used with edit: that video is used whole, so there is nothing to crop for that screen."],
    [["--tablet", "t.mp4"], "--tablet cannot be used with edit: that video is used whole, so there is nothing to crop for that screen."],
    [["--yes"], "--yes cannot be used with edit: it only makes frames and videos, and never sets up the project."],
    [["--framework", "vue"], "--framework cannot be used with edit: it only makes frames and videos, and never sets up the project."],
    [["--name", "Hero"], "--name cannot be used with edit: it only makes frames and videos, and never sets up the project."],
    [["--no-install"], "--no-install cannot be used with edit: it only makes frames and videos, and never sets up the project."],
  ])("refuses %j", async (argv, message) => {
    const { out, done } = await launch(["edit", "hero.mp4", ...argv]);
    expect([await done, out]).toEqual([2, { stdout: "", stderr: `${message}\nNothing was changed.\n` }]);
  });

  it("explains a missing video, a wrong option and a URL that cannot be used", async () => {
    const missing = await launch(["edit", "nope.mp4"]);
    expect([await missing.done, missing.out.stderr]).toEqual([2, "Video not found: nope.mp4\n"]);
    const extra = await launch(["edit", "a.mp4", "b.mp4"]);
    expect([await extra.done, extra.out.stderr]).toEqual([2, `Unexpected arguments: b.mp4\n\n${HELP}`]);
    const url = await launch(["edit", "a.mp4", "-b", "/a b"]);
    expect(await url.done).toBe(2);
    expect(url.out.stderr).toContain('--base-url must be /path, ./path or https://host/path, without spaces, commas or quotes (got "/a b").');
  });

  it.each([
    ["darwin", "open", ["http://127.0.0.1:1/a/"]],
    ["win32", "rundll32", ["url.dll,FileProtocolHandler", "http://127.0.0.1:1/a/"]],
    ["linux", "xdg-open", ["http://127.0.0.1:1/a/"]],
  ])("on %s the browser opens without a shell", (platform, command, args) => {
    expect(openCommand(platform as NodeJS.Platform, "http://127.0.0.1:1/a/")).toEqual([command, args]);
  });
});

posixIt("opening the browser passes the address as it is, and rejects without one", async () => {
  const bin = at("bin");
  mkdirSync(bin);
  const [command] = openCommand(process.platform, "");
  writeFileSync(join(bin, command), `#!/bin/sh\nprintf '%s' "$1" > "${at("opened")}"\n`);
  chmodSync(join(bin, command), 0o755);
  const url = "http://127.0.0.1:1/a$(id)&b/";
  try {
    vi.stubEnv("PATH", bin);
    await openBrowser(url);
    await until(() => existsSync(at("opened")) && readFileSync(at("opened"), "utf8") === url);
    vi.stubEnv("PATH", at("no-such-folder"));
    await expect(openBrowser(url)).rejects.toThrow("ENOENT");
  } finally {
    vi.unstubAllEnvs();
  }
});

describe("the crop of a video", () => {
  it.each([
    ["4K wider than what frames are made from", 4096, 2160, 1296, 2160],
    ["odd", 641, 361, 216, 360],
    ["tiny", 32, 18, 11, 18],
    ["barely wider than the crop", 109, 180, 108, 180],
    ["narrower than the crop asked", 100, 180, 108, 180],
  ])("always fits in the frame, with even sides: %s", (_name, width, height, shapeWidth, shapeHeight) => {
    for (const focus of [0, 12.5, 50, 100]) {
      const box = cropBox({ width, height }, { shape: { width: shapeWidth, height: shapeHeight }, focus });
      expect([box.width % 2, box.height % 2, box.left >= 0, box.left + box.width <= width, box.height <= height && box.height >= height - 1]).toEqual([0, 0, true, true, true]);
    }
  });
});

describe.skipIf(!hasFfmpeg)("scrollframe edit", { timeout: 60_000 }, () => {
  const video = at("clip.mp4");
  beforeAll(() => {
    thirds(video, 640, 360);
    thirds(at("tall.mp4"), 180, 320);
    // Wider than a phone's crop, not than a tablet's.
    thirds(at("almost.mp4"), 252, 360);
    // The subject: moving detail around 25% of a flat picture.
    ff("-f", "lavfi", "-i", "color=gray:size=640x360:rate=10:duration=1", "-f", "lavfi", "-i", "testsrc2=size=100x200:rate=10:duration=1", "-filter_complex", "overlay=110:80", at("left.mp4"));
    ff("-f", "lavfi", "-i", "testsrc=size=1920x1080:rate=30:duration=4", at("long.mp4"));
    ff("-display_rotation", "90", "-i", at("tall.mp4"), "-c", "copy", at("rotated.mp4"));
  }, 60_000);

  describe("starting", () => {
    it("only prints the address without a terminal; in one it also opens the browser, which may fail", async () => {
      const openBrowser = vi.fn(async () => {
        throw new Error("no browser");
      });
      const quiet = await edit([video, "-o", at("never")], { openBrowser });
      expect(openBrowser).not.toHaveBeenCalled();
      expect(await quiet.end()).toBe(1);
      const cli = await edit([video, "-o", at("never")], { openBrowser, interactive: true });
      expect(openBrowser.mock.calls).toEqual([[cli.url]]);
      expect(await cli.end()).toBe(1);
      expect(cli.out.stderr).toBe("");
      expect(cli.out.stdout).toMatch(/Nothing was changed\.\n$/);
      expect(existsSync(at("never"))).toBe(false);
    });

    it("a video that needs no crop gets the ordinary command and no server", async () => {
      const origin = process.cwd();
      process.chdir(scratch);
      const { out, done, url } = await launch(["edit", "tall.mp4", "--focus", "20%", "-q", "70", "--ffmpeg", ffmpeg]);
      expect([await done, url]).toEqual([2, undefined]);
      expect(out.stderr).toBe(
        `tall.mp4 needs no crop: phones and tablets use the whole video. Make its frames with:\n  npx @scrollframe/cli tall.mp4 --quality 70 --ffmpeg "${ffmpeg}" -o public/sequence\n`,
      );
      process.chdir(origin);
    });

    it("tells the page about the video, with previews of it as players show it", async () => {
      const cli = await edit([video, "-o", at("told")]);
      const session = await cli.session();
      expect(session).toEqual({
        video: "clip.mp4",
        folder: `${at("told")}/`,
        videos: ["clip-phone.mp4", "clip-tablet.mp4"],
        images: 10,
        ratio: 640 / 360,
        screens: { mobile: { half: (216 / 640) * 50, focus: 50, suggested: 50 }, tablet: { half: (288 / 640) * 50, focus: 50, suggested: 50 } },
      });
      for (const index of [0, 9]) {
        const image = await send(`${cli.url}frames/${index}.jpg`);
        expect([image.status, image.headers["content-type"]]).toEqual([200, "image/jpeg"]);
        expect(await sharp(image.body).metadata()).toMatchObject({ format: "jpeg", width: 640, height: 360 });
        expect(await colours(image.body)).toBe("RGB");
      }
      expect((await send(`${cli.url}frames/10.jpg`)).status).toBe(404);
      await cli.end();

      const rotated = await edit([at("rotated.mp4"), "-o", at("told")]);
      expect((await rotated.session()).ratio).toBe(320 / 180);
      expect(await sharp((await send(`${rotated.url}frames/0.jpg`)).body).metadata()).toMatchObject({ width: 320, height: 180 });
      await rotated.end();
    });

    it("60 previews of 960 px at most", async () => {
      const cli = await edit([at("long.mp4"), "-o", at("told")]);
      expect((await cli.session()).images).toBe(60);
      expect(await sharp((await send(`${cli.url}frames/59.jpg`)).body).metadata()).toMatchObject({ width: 960, height: 540 });
      await cli.end();
    });

    it("starts on what it suggests, or where --focus says, decimals included", async () => {
      const suggested = await edit([at("left.mp4"), "-o", at("told")]);
      const { mobile, tablet } = (await suggested.session()).screens;
      expect([Math.abs(mobile!.focus - 25) <= 5, mobile!.focus, tablet!.focus]).toEqual([true, mobile!.suggested, tablet!.suggested]);
      await suggested.end();
      const given = await edit([at("left.mp4"), "--focus", "33.5%,right", "-o", at("told")]);
      const { screens } = await given.session();
      expect([screens.mobile!.focus, screens.tablet!.focus, screens.mobile!.suggested]).toEqual([33.5, 100, mobile!.suggested]);
      await given.end();
    });

    it("a screen that needs no crop has no frame and no video", async () => {
      const cli = await edit([at("almost.mp4"), "-o", at("told")]);
      const session = await cli.session();
      expect([session.screens.mobile === null, session.screens.tablet, session.videos]).toEqual([false, null, ["almost-phone.mp4"]]);
      await cli.end();
    });
  });

  describe("the command printed", () => {
    const origin = process.cwd();
    afterEach(() => process.chdir(origin));

    it("repeats the options given with the focus chosen, and gives the same frames", async () => {
      const cwd = at("repeats");
      mkdirSync(cwd);
      cpSync(video, join(cwd, "my clip.mp4"));
      process.chdir(cwd);
      const cli = await edit(["my clip.mp4", "-f", "4", "-q", "70", "--no-light-sets", "-o", "out", "-b", "s"], { cwd });
      await cli.generate({ focus: { mobile: 33.5, tablet: 70 } });
      const command = 'npx @scrollframe/cli "my clip.mp4" --force --focus "33.5,70" --frames 4 --quality 70 --no-light-sets -o out --base-url ./s';
      expect(cli.out.stdout).toContain(`\nThe same frames from the terminal:\n  ${command}\n`);
      await cli.end();
      const made = files(join(cwd, "out"));
      rmSync(join(cwd, "out"), { recursive: true });
      const argv = command.replace("npx @scrollframe/cli ", "").match(/"[^"]*"|\S+/g)!.map((arg) => arg.replaceAll('"', ""));
      const { code } = { code: await runCli(argv, { stdout: { write: () => {} }, stderr: { write: () => {} } }, { cwd, interactive: false }) };
      expect([code, files(join(cwd, "out"))]).toEqual([0, made]);
    });

    it("is left out when it cannot be quoted", async () => {
      cpSync(video, at("it's $5.mp4"));
      const cli = await edit([at("it's $5.mp4"), "-o", at("unquoted"), "-f", "4"]);
      expect(await cli.generate()).toMatch(/^Done/);
      await cli.end();
      expect(cli.out.stdout).not.toContain("npx");
    });

    it("goes to the folder and URL suggested for the project, and changes nothing else in it", async () => {
      const cwd = at("site");
      mkdirSync(cwd);
      writeFileSync(join(cwd, "index.html"), "<!doctype html><html><body></body></html>");
      cpSync(video, join(cwd, "clip.mp4"));
      process.chdir(cwd);
      const cli = await edit(["clip.mp4", "-f", "4"], { cwd });
      expect((await cli.session()).folder).toBe("sequence/");
      expect(await cli.generate()).toBe("Done: the frames are in sequence/. You can close this page or keep adjusting.");
      expect(await cli.end()).toBe(0);
      expect(cli.out.stdout).toMatch(
        /To set it up, run this in a terminal, where it asks:\n {2}npx @scrollframe\/cli clip\.mp4 --force --focus 50 --frames 4 -o sequence\nNot set up: only the frames were generated\.\n$/,
      );
      expect(readdirSync(cwd).sort()).toEqual(["clip.mp4", "index.html", "sequence"]);
      expect(JSON.parse(readFileSync(join(cwd, "sequence/manifest.json"), "utf8")).baseUrl).toBe("/sequence");
    });

    it("a project that cannot be read gets the usual folder", async () => {
      const cwd = at("broken");
      mkdirSync(cwd);
      writeFileSync(join(cwd, "package.json"), "{");
      const cli = await edit([video], { cwd });
      expect((await cli.session()).folder).toBe("public/sequence/");
      await cli.end();
    });
  });

  describe("safety", () => {
    it("serves the page, its files and nothing else, with a strict policy", async () => {
      const cli = await edit([video, "-o", at("told")]);
      const page = await send(cli.url);
      expect([page.status, page.headers["content-type"]]).toEqual([200, "text/html; charset=utf-8"]);
      const policy = String(page.headers["content-security-policy"]);
      expect(policy).toContain("default-src 'none'");
      expect(policy).toContain("frame-ancestors 'none'");
      expect(policy).not.toMatch(/unsafe|http|\*/);
      expect(page.headers["x-content-type-options"]).toBe("nosniff");
      expect(page.body.toString()).not.toMatch(/https?:\/\/|style=|onclick=|<script>/);
      expect((await send(`${cli.url}style.css`)).headers["content-type"]).toBe("text/css; charset=utf-8");
      expect((await send(`${cli.url}editor.js`)).headers["content-type"]).toBe("text/javascript; charset=utf-8");
      const { origin } = new URL(cli.url);
      for (const path of ["/", "/session", `/${"x".repeat(32)}/session`]) expect([path, (await send(origin + path)).status]).toEqual([path, 404]);
      for (const path of ["package.json", "..%2fpackage.json", "frames/../editor.js/", "frames/x.jpg", "session?a"]) {
        expect([path, (await send(cli.url + path)).status]).toEqual([path, 404]);
      }
      await cli.end();
      await expect(send(cli.url)).rejects.toThrow();
    });

    it("refuses any other Host or Origin", async () => {
      const cli = await edit([video, "-o", at("told")]);
      const { port, origin } = new URL(cli.url);
      for (const host of ["evil.example", `evil.example:${port}`, `localhost:${port}`, "127.0.0.1"]) {
        expect([host, (await send(`${cli.url}session`, { headers: { host } })).status]).toEqual([host, 403]);
      }
      const ask = asking({ replace: true });
      for (const other of ["https://evil.example", "null", `http://localhost:${port}`, `${origin}0`]) {
        expect([other, (await post(cli.url, ask, { origin: other })).status]).toEqual([other, 403]);
        expect((await send(`${cli.url}session`, { headers: { origin: other } })).status).toBe(403);
      }
      expect((await send(`${cli.url}session`, { headers: { origin } })).status).toBe(200);
      expect(existsSync(at("told"))).toBe(false);
      expect(await cli.end()).toBe(1);
    });

    it("changes things only through POST with JSON of numbers and yes or no", async () => {
      const cli = await edit([video, "-o", at("told")]);
      const good = asking();
      expect((await send(`${cli.url}generate`)).status).toBe(405);
      expect((await send(`${cli.url}session`, { method: "POST" })).status).toBe(405);
      expect((await post(cli.url, good, { "content-type": "text/plain" })).status).toBe(415);
      expect((await post(cli.url, `${JSON.stringify(good)}${" ".repeat(5000)}`)).status).toBe(413);
      for (const bad of [
        "{", "null", "[]", {},
        { ...good, out: "/etc" },
        { ...good, videos: "yes" },
        { ...good, mobile: { focus: "50" } },
        { ...good, mobile: { focus: 101 } },
        { ...good, mobile: { focus: -1 } },
        { ...good, mobile: {} },
        { ...good, tablet: 50 },
        { ...good, tablet: { focus: 50, path: "x" } },
        { mobile: { focus: 50 }, videos: false, replace: false },
      ]) {
        expect([bad, (await post(cli.url, bad)).status]).toEqual([bad, 400]);
      }
      expect(existsSync(at("told"))).toBe(false);
      expect(await cli.end()).toBe(1);
    });
  });

  describe("generating frames", () => {
    it("writes byte for byte what --focus gives, with progress", async () => {
      const cli = await edit([video, "-o", at("frames/a"), "-b", "/s", "-f", "6"]);
      expect(await cli.generate({ focus: { mobile: 25, tablet: 70 } })).toBe(
        `Done: the frames are in ${at("frames/a")}/. You can close this page or keep adjusting.`,
      );
      expect(cli.page.states.map((state) => state.doing)).toContain("frame 6 of 6");
      expect(await cli.end()).toBe(0);
      expect(cli.out.stdout).toContain(`Done: 6 frames -> ${at("frames/a/manifest.json")}`);
      expect(await runCli([video, "-o", at("frames/b"), "-b", "/s", "-f", "6", "--focus", "25%,70%"], { stdout: { write: () => {} }, stderr: { write: () => {} } }, { cwd: scratch, interactive: false })).toBe(0);
      expect(files(at("frames/a"))).toEqual(files(at("frames/b")));
    });

    it("asks before replacing, keeps blockOverscroll, and does not ask about its own", async () => {
      const out = at("existing");
      const first = await edit([video, "-o", out, "-f", "4"]);
      await first.generate();
      await first.end();
      const manifest = join(out, "manifest.json");
      writeFileSync(manifest, readFileSync(manifest, "utf8").replace('"blockOverscroll": false', '"blockOverscroll": true'));
      const before = files(out);

      const cli = await edit([video, "-o", out, "-f", "5"]);
      expect(await cli.generate()).toEqual({ exists: [`${out}/`] });
      expect(files(out)).toEqual(before);
      await until(() => !cli.page.last.busy);
      expect(cli.page.last.message).toBe("");
      await cli.generate({ replace: true });
      expect(JSON.parse(readFileSync(manifest, "utf8"))).toMatchObject({ frameCount: 5, blockOverscroll: true });
      const replaced = files(out);
      expect(await cli.generate({ focus: { mobile: 20, tablet: 20 } })).toMatch(/^Done/);
      await until(() => files(out)["mobile/poster.webp"] !== replaced["mobile/poster.webp"]);
      expect(await cli.end()).toBe(0);

      const forced = await edit([video, "-o", out, "-f", "4", "--force"]);
      expect(await forced.generate()).toMatch(/^Done/);
      await forced.end();
    });

    it("one generation at a time, seen by every page", async () => {
      let release = () => {};
      const generate: RunDeps["generate"] = async (options, log, progress) => {
        await new Promise<void>((resolve) => (release = resolve));
        return generateSequence(options, log, progress);
      };
      const cli = await edit([video, "-o", at("one"), "-f", "4"], { generate });
      const other = new Page(cli.url);
      const generated = cli.generate();
      await until(() => other.last?.busy);
      expect(await cli.generate({ videos: true })).toEqual({ error: "Something is already being generated. Wait until it ends." });
      release();
      await generated;
      await until(() => other.last.message.startsWith("Done"));
      const late = new Page(cli.url);
      await until(() => late.last?.message.startsWith("Done"));
      await cli.end();
    });

    it("a failure is told in plain words, in the terminal too, and one can try again", async () => {
      let fail = true;
      const generate: RunDeps["generate"] = async (options, log, progress) => {
        if (fail) throw new Error("ffmpeg failed:\nbad data");
        return generateSequence(options, log, progress);
      };
      const cli = await edit([video, "-o", at("again"), "-f", "4"], { generate });
      expect(await cli.generate()).toBe("The frames could not be made. The terminal says why. You can try again.");
      expect(cli.out.stderr).toBe("The frames could not be made: ffmpeg failed:\nbad data\n");
      fail = false;
      expect(await cli.generate()).toMatch(/^Done/);
      await cli.end();
      writeFileSync(at("a-file"), "");
      const blocked = await edit([video, "-o", at("a-file"), "-f", "4"]);
      expect(await blocked.generate()).toEqual({ error: `Output path is not a folder: ${at("a-file")}` });
      expect(await blocked.end()).toBe(1);
    });
  });

  describe("cropped videos", () => {
    const folder = (name: string, source = video) => {
      mkdirSync(at(name));
      cpSync(source, at(name, "clip.mp4"));
      return at(name, "clip.mp4");
    };

    it("next to the video: the crop of the frames, full height, ready for the web", async () => {
      const cli = await edit([folder("videos"), "-o", at("none"), "-f", "4", "--force"]);
      expect(await cli.generate({ videos: true, focus: { mobile: 0, tablet: 100 } })).toBe(
        `Done: the frames are in ${at("none")}/ and the two videos are next to clip.mp4. You can close this page or keep adjusting.`,
      );
      expect(cli.page.states.some((state) => /^the phone video: \d+%$/.test(state.doing))).toBe(true);
      expect(await cli.end()).toBe(0);
      expect(readdirSync(at("videos")).sort()).toEqual(["clip-phone.mp4", "clip-tablet.mp4", "clip.mp4"]);
      for (const [name, size, seen] of [["phone", "216x360", "RRR"], ["tablet", "288x360", "GBB"]] as const) {
        const file = at("videos", `clip-${name}.mp4`);
        expect(about(file)).toMatch(new RegExp(`Video: h264.*yuv420p.*${size}`));
        expect(about(file)).not.toContain("Audio:");
        expect(about(file)).toContain("Duration: 00:00:01.00");
        expect(await colours(frame(file))).toBe(seen);
        const bytes = readFileSync(file).toString("latin1");
        expect(bytes.indexOf("moov")).toBeLessThan(bytes.indexOf("mdat"));
      }
    });

    it("keeps the sound, applies the rotation and copes with odd sizes", async () => {
      const odd = at("odd.mkv");
      thirds(odd, 641, 361, "-f", "lavfi", "-i", "sine=duration=1", "-shortest", "-c:v", "ffv1");
      const cli = await edit([folder("sound", odd), "-o", at("none"), "-f", "4", "--force"]);
      expect(await cli.generate({ videos: true, focus: { mobile: 100, tablet: 0 } })).toMatch(/^Done/);
      await cli.end();
      expect(about(at("sound/clip-phone.mp4"))).toMatch(/Video: h264.*yuv420p.*216x360[\s\S]*Audio: aac/);
      expect(await colours(frame(at("sound/clip-phone.mp4")))).toBe("BBB");

      const turned = await edit([folder("turned", at("rotated.mp4")), "-o", at("none"), "-f", "4", "--force"]);
      expect(await turned.generate({ videos: true })).toMatch(/^Done/);
      await turned.end();
      expect(about(at("turned/clip-phone.mp4"))).toMatch(/108x180/);
      expect(about(at("turned/clip-phone.mp4"))).not.toContain("rotation");
    });

    it("a video larger than the frames keeps its own height", async () => {
      ff("-f", "lavfi", "-i", "testsrc=size=4096x2160:rate=5:duration=0.6", "-preset", "ultrafast", at("huge.mp4"));
      const cli = await edit([folder("huge", at("huge.mp4")), "-o", at("none"), "-f", "2", "--force"]);
      expect(await cli.generate({ videos: true, focus: { mobile: 100, tablet: 0 } })).toMatch(/^Done/);
      await cli.end();
      expect(about(at("huge/clip-phone.mp4"))).toContain("1296x2160");
      expect(about(at("huge/clip-tablet.mp4"))).toContain("1728x2160");
    });

    posixIt("when ffmpeg fails, the page and the terminal say so and nothing is left", async () => {
      const broken = at("ffmpeg-without-h264");
      writeFileSync(broken, `#!/bin/sh\ncase "$*" in *libx264*) echo "Invalid too big size" >&2; exit 1;; esac\nexec "${ffmpeg}" "$@"\n`);
      chmodSync(broken, 0o755);
      const cli = await edit([folder("fails"), "-o", at("fails-out"), "-f", "4", "--ffmpeg", broken]);
      expect(await cli.generate({ videos: true })).toBe(
        `The frames are in ${at("fails-out")}/. The videos could not be made. The terminal says why. You can try again.`,
      );
      expect(cli.out.stderr).toBe("The videos could not be made: ffmpeg failed:\nInvalid too big size\n\n");
      expect(readdirSync(at("fails"))).toEqual(["clip.mp4"]);
      expect(await cli.end()).toBe(0);
    });

    it("asks before replacing one, with and without the frames, and never touches the input", async () => {
      const input = folder("asks");
      writeFileSync(at("asks/clip-tablet.mp4"), "mine");
      const cli = await edit([input, "-o", at("asks-out"), "-f", "4"]);
      expect(await cli.generate({ videos: true })).toEqual({ exists: ["clip-tablet.mp4"] });
      expect([readdirSync(at("asks")).sort(), existsSync(at("asks-out"))]).toEqual([["clip-tablet.mp4", "clip.mp4"], false]);
      expect(await cli.generate({ videos: true, replace: true })).toBe(
        `Done: the frames are in ${at("asks-out")}/ and the two videos are next to clip.mp4. You can close this page or keep adjusting.`,
      );
      expect(about(at("asks/clip-tablet.mp4"))).toContain("288x360");
      expect(await cli.generate({ videos: true })).toMatch(/^Done/);
      await cli.end();
      expect(readFileSync(input)).toEqual(readFileSync(video));
    });

    posixIt("never writes over the input, even through a link", async () => {
      mkdirSync(at("linked"));
      cpSync(video, at("linked/clip-phone.mp4"));
      symlinkSync("clip-phone.mp4", at("linked/clip.mp4"));
      const cli = await edit([at("linked/clip.mp4"), "-o", at("none"), "-f", "4", "--force"]);
      expect(await cli.generate({ videos: true, replace: true })).toEqual({ error: "clip-phone.mp4 is the video being edited, so it cannot be replaced." });
      await cli.end();
      expect(readFileSync(at("linked/clip-phone.mp4"))).toEqual(readFileSync(video));
    });

    it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("a folder that cannot be written is told before making anything", async () => {
      const input = folder("locked");
      chmodSync(at("locked"), 0o555);
      try {
        const cli = await edit([input, "-o", at("locked-out"), "-f", "4"]);
        expect(await cli.generate({ videos: true })).toBe(
          `The videos could not be made: there is no permission to write in ${at("locked")}. You can try again.`,
        );
        expect(existsSync(at("locked-out"))).toBe(false);
        expect(cli.out.stderr).toMatch(/^The videos could not be made: EACCES/);
        expect(await cli.generate()).toMatch(/^Done/);
        await cli.end();
      } finally {
        chmodSync(at("locked"), 0o755);
      }
    });
  });

  describe("ending", () => {
    /** Stands in for the real signal, which generateSequence raises again once it has cleaned up. */
    const echo = () =>
      vi.spyOn(process, "kill").mockImplementation((_pid, signal) => {
        setImmediate(() => process.emit(signal as NodeJS.Signals, signal as NodeJS.Signals));
        return true;
      });

    it("when the page has been closed for a few seconds; a reload does not count", async () => {
      const cli = await edit([video, "-o", at("told")]);
      const second = new Page(cli.url);
      await until(() => second.states.length > 0);
      cli.page.close();
      await new Promise((resolve) => setTimeout(resolve, 5500));
      expect(cli.code()).toBeUndefined(); // the other one is still open
      second.close();
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const reloaded = new Page(cli.url);
      await new Promise((resolve) => setTimeout(resolve, 5500));
      expect(cli.code()).toBeUndefined();
      reloaded.close();
      expect(await cli.done).toBe(1);
      expect(cli.out.stdout).toMatch(/Nothing was changed\.\n$/);
    });

    it("not while something is being generated", async () => {
      const generate: RunDeps["generate"] = async (options, log, progress) => {
        await new Promise((resolve) => setTimeout(resolve, 6000));
        return generateSequence(options, log, progress);
      };
      const cli = await edit([video, "-o", at("closed"), "-f", "4"], { generate });
      await post(cli.url, asking());
      cli.page.close();
      expect(await cli.done).toBe(0);
      expect(existsSync(at("closed/manifest.json"))).toBe(true);
    });

    it("Ctrl+C while preparing", async () => {
      const listeners = process.listenerCount("SIGINT");
      const launched = launch(["edit", at("long.mp4"), "-o", at("told")]);
      await until(() => process.listenerCount("SIGINT") > listeners);
      ctrlC();
      const { out, done, url } = await launched;
      expect([await done, url, out.stderr]).toEqual([1, undefined, ""]);
      expect(out.stdout).toMatch(/Nothing was changed\.\n$/);
      expect(process.listenerCount("SIGINT")).toBe(listeners);
    });

    it("Ctrl+C while making the frames leaves nothing", async () => {
      const kill = echo();
      const cli = await edit([at("long.mp4"), "-o", at("cut")]);
      await post(cli.url, asking({ videos: true }));
      await until(() => /^frame [1-9]/.test(cli.page.last.doing));
      ctrlC();
      expect(await cli.done).toBe(1);
      await new Promise((resolve) => setImmediate(resolve)); // the raised one
      expect(kill.mock.calls).toEqual([[process.pid, "SIGINT"]]);
      expect(readdirSync(at("cut"))).toEqual([]);
      expect(readdirSync(scratch).filter((name) => name.startsWith("long"))).toEqual(["long.mp4"]);
      expect(cli.out.stderr).toBe("");
      expect(cli.out.stdout).toMatch(/Nothing was changed\.\n$/);
    });

    it("Ctrl+C before the generator listens to it still stops it", async () => {
      const generate: RunDeps["generate"] = async (options, log, progress) => {
        ctrlC();
        return generateSequence(options, log, progress);
      };
      const cli = await edit([video, "-o", at("early")], { generate });
      await post(cli.url, asking());
      expect(await cli.done).toBe(1);
      expect(readdirSync(at("early"))).toEqual([]);
    });

    it("Ctrl+C while making a video leaves nothing", async () => {
      mkdirSync(at("cutting"));
      ff("-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=30:duration=20", "-preset", "ultrafast", at("cutting/clip.mp4"));
      const cli = await edit([at("cutting/clip.mp4"), "-o", at("none"), "-f", "4", "--force"]);
      await post(cli.url, asking({ videos: true }));
      await until(() => readdirSync(at("cutting")).some((name) => name.startsWith(".scrollframe-")) && cli.page.last.doing.startsWith("the phone video"));
      ctrlC();
      expect(await cli.done).toBe(0); // the frames were already complete
      expect(readdirSync(at("cutting"))).toEqual(["clip.mp4"]);
      expect(cli.out.stderr).toBe("");
      await until(() => cli.page.text.includes("event: end"));
    });

    it("a second Ctrl+C does not wait", async () => {
      const kill = vi.spyOn(process, "kill").mockImplementation(() => true);
      let release = () => {};
      const generate: RunDeps["generate"] = () => new Promise((_resolve, reject) => (release = () => reject(new Error("Interrupted by SIGINT."))));
      const cli = await edit([video, "-o", at("told")], { generate });
      await post(cli.url, asking());
      ctrlC();
      expect(kill).not.toHaveBeenCalled();
      ctrlC();
      expect(kill.mock.calls).toEqual([[process.pid, "SIGINT"]]);
      release();
      expect(await cli.done).toBe(1);
    });
  });

  it("generateSequence without the progress argument writes and says the same", async () => {
    const options = (out: string): GenerateOptions => parseCliArgs([video, "-o", at(out), "-b", "/s", "-f", "4"]) as GenerateOptions;
    const lines: string[][] = [[], []];
    const steps: [number, number][] = [];
    await generateSequence(options("api-a"), (line) => lines[0]!.push(line));
    await generateSequence(options("api-b"), (line) => lines[1]!.push(line), (done, total) => steps.push([done, total]));
    expect(lines[1]).toEqual(lines[0]);
    expect(files(at("api-b"))).toEqual(files(at("api-a")));
    expect(steps).toEqual([[1, 4], [2, 4], [3, 4], [4, 4]]);
  });
});
