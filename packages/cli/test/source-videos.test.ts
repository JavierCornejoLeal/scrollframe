import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseManifest } from "@scrollframe/core";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { selectFrameSet } from "../../core/src/manifest.js";
import { generateSequence, resolveFfmpeg } from "../src/generate.js";
import { HELP, UsageError, parseCliArgs, planOutputSets, type GenerateOptions } from "../src/options.js";
import { runCli } from "../src/run.js";
import { withoutQuality } from "./before-swap.js";

function options(argv: string[]): GenerateOptions {
  const parsed = parseCliArgs(argv);
  if (parsed === "help") throw new Error("unexpected help");
  return parsed;
}

async function cli(argv: string[]) {
  let stdout = "";
  let stderr = "";
  const code = await runCli(
    argv,
    { stdout: { write: (chunk) => (stdout += chunk) }, stderr: { write: (chunk) => (stderr += chunk) } },
    { cwd: scratch, interactive: false },
  );
  return { code, stdout, stderr };
}

const ffmpeg = resolveFfmpeg();
const hasFfmpeg = spawnSync(ffmpeg, ["-version"]).status === 0;
const scratch = mkdtempSync(join(tmpdir(), "scrollframe-sources-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const at = (name: string) => join(scratch, name);
const WIDTHS_ERROR =
  "--mobile and --tablet cannot be used with --widths: --widths makes three uncropped sizes of one video. Leave out --widths to use one video per screen.";

describe("--mobile and --tablet: options", () => {
  it("are optional and documented", () => {
    expect(options(["a.mp4", "--mobile", "m.mp4", "--tablet", "t.mp4"])).toMatchObject({ input: "a.mp4", mobile: "m.mp4", tablet: "t.mp4" });
    expect(options(["a.mp4"]).mobile).toBeUndefined();
    expect(HELP).toMatch(/--mobile <video>/);
    expect(HELP).toMatch(/--tablet <video>/);
  });

  it.each(["--mobile", "--tablet"])("%s with --widths is an error that explains why", async (flag) => {
    const argv = ["a.mp4", flag, "m.mp4", "-w", "720,1280,1920"];
    expect(() => parseCliArgs(argv)).toThrowError(new UsageError(WIDTHS_ERROR));
    expect(await cli(argv)).toEqual({ code: 2, stdout: "", stderr: `${WIDTHS_ERROR}\n\n${HELP}` });
    // Also for callers of the API, which do not go through the parser.
    const video = at("exists.mp4");
    writeFileSync(video, "");
    await expect(generateSequence({ ...options([video, "-w", "720,1280,1920"]), mobile: video })).rejects.toThrow(WIDTHS_ERROR);
  });
});

describe("--mobile and --tablet: planning", () => {
  const plan = (width: number, height: number, own: Parameters<typeof planOutputSets>[3], argv: string[] = []) =>
    planOutputSets(options(["a.mp4", ...argv]), width, height, own);
  const rows = (sets: ReturnType<typeof plan>["sets"]) =>
    sets.map((s) => [s.name, s.dir, s.width, s.height, s.maxViewportWidth, s.maxAspectRatio, s.quality]);

  it("replaces only the crop of that name, keeping its rule and quality", () => {
    const today = rows(plan(3840, 2160, {}).sets);
    const { sets, lightSets } = plan(3840, 2160, { mobile: { width: 1080, height: 1920 } });
    expect(rows(sets)).toEqual([["mobile", "mobile", 1080, 1920, 767, 0.6, 82], ...today.slice(1)]);
    expect(lightSets[0]).toEqual({ name: "mobile-light", dir: "mobile-light", width: 648, height: 1152, base: "mobile", quality: 82 });
    expect(plan(3840, 2160, { mobile: { width: 1080, height: 1920 } }, ["-q", "60", "--no-light-sets"])).toMatchObject({
      sets: [{ quality: 60 }, { quality: 60 }, { quality: 60 }, { quality: 60 }],
      lightSets: [],
    });
  });

  it.each([
    ["capped by width", { width: 2160, height: 2880 }, [1296, 1728]],
    ["capped by height", { width: 2160, height: 3840 }, [1214, 2160]],
    ["never upscaled, down to even", { width: 541, height: 961 }, [540, 960]],
    ["landscape stays whole", { width: 1920, height: 1080 }, [1296, 728]],
  ])("the size is %s", (_name, mobile, size) => {
    const [set] = plan(1280, 720, { mobile }).sets;
    expect([set!.width, set!.height]).toEqual(size);
  });

  it("a portrait main video still covers every other screen", () => {
    const own = { width: 1200, height: 1600 };
    const pick = (mainWidth: number, mainHeight: number, sizes: Parameters<typeof plan>[2], width: number, height: number) => {
      const { sets } = plan(mainWidth, mainHeight, sizes);
      const manifest = parseManifest({ version: 1, frameCount: 2, baseUrl: "/s", pattern: "{index}", padding: 4, poster: "p", sets });
      return selectFrameSet(manifest, width, height, 1).name;
    };
    for (const [w, h] of [[2160, 3840], [720, 1280]] as const) {
      // Only a tablet video: phones keep the main one instead of falling into the tablet rule.
      expect(pick(w, h, { tablet: own }, 390, 844)).toBe("mobile");
      expect(pick(w, h, { tablet: own }, 820, 1180)).toBe("tablet");
      expect(["desktop", "large"]).toContain(pick(w, h, { tablet: own }, 1440, 900));
      const { sets } = plan(w, h, { tablet: own });
      expect(sets[0]!.width / sets[0]!.height).toBeCloseTo(w / h, 2);
      // Only a mobile video: tablets and desktops keep the main one.
      expect(pick(w, h, { mobile: own }, 390, 844)).toBe("mobile");
      expect(["desktop", "large"]).toContain(pick(w, h, { mobile: own }, 820, 1180));
      expect(plan(w, h, { mobile: own }).sets.filter((set) => set.name === "mobile")).toHaveLength(1);
    }
  });
});

describe("--mobile and --tablet: printed commands", () => {
  it("the retry repeats them, quoted when needed", async () => {
    let stdout = "";
    await runCli(
      ["hero.mp4", "--mobile", "my phone.mp4", "--tablet=-t.mp4"],
      { stdout: { write: (chunk) => (stdout += chunk) }, stderr: { write: () => {} } },
      {
        cwd: scratch,
        interactive: true,
        ask: async () => "n",
        generate: async (given) => ({
          manifestPath: "m",
          bytesBySet: {},
          manifest: { ...parseManifest({ version: 1, frameCount: 2, baseUrl: given.baseUrl, pattern: "{index}", padding: 4, poster: "p", sets: [{ name: "d", dir: "d", width: 2, height: 2, maxViewportWidth: null }] }), lightSets: undefined },
        }),
      },
    );
    expect(stdout).toContain('npx @scrollframe/cli hero.mp4 --force --mobile "my phone.mp4" --tablet ./-t.mp4 ');
  });
});

describe.skipIf(!hasFfmpeg)("--mobile and --tablet: generation", () => {
  const make = (name: string, source: string, ...extra: string[]) => {
    const made = spawnSync(ffmpeg, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", source, ...extra, at(name)]);
    if (made.status !== 0) throw new Error(made.stderr.toString());
  };
  beforeAll(() => {
    make("main.mp4", "testsrc2=size=640x360:rate=30:duration=2");
    // Other duration and rate; blue edges that a crop would lose.
    make("phone.mp4", "testsrc2=size=180x320:rate=24:duration=3.3", "-vf", "drawbox=w=12:color=blue:t=fill,drawbox=x=168:w=12:color=blue:t=fill");
    make("tablet.mp4", "testsrc2=size=300x400:rate=30000/1001:duration=2.1");
    make("short.mp4", "testsrc2=size=180x320:rate=10:duration=2");
    make("fps12.mp4", "testsrc2=size=300x400:rate=12:duration=2");
    // Its metadata says 3 s, the length of the audio; the picture ends at 2 s.
    make("audio.mp4", "testsrc2=size=640x360:rate=30:duration=2", "-f", "lavfi", "-i", "sine=duration=3");
    make("wide.mp4", "testsrc2=size=320x180:rate=25:duration=2");
    // Uneven timestamps, like a phone recording.
    make("vfr.mp4", "testsrc2=size=180x320:rate=30:duration=3", "-vf", "setpts='PTS+0.3*N*N/30/60/TB'", "-vsync", "vfr");
    // Stored as 320x180 with a rotation: players show 180x320.
    const rotated = spawnSync(ffmpeg, ["-y", "-loglevel", "error", "-display_rotation", "90", "-i", at("wide.mp4"), "-c", "copy", at("rotated.mp4")]);
    if (rotated.status !== 0) throw new Error(rotated.stderr.toString());
  }, 60_000);

  const manifestOf = (out: string) => JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  const frames = (out: string, set: string) => readdirSync(join(out, set)).filter((file) => file.startsWith("frame-"));
  const tree = (out: string) => readdirSync(out, { recursive: true }).map(String).sort();
  /** How different a written frame is from the clip at that moment. */
  const distance = async (frame: string, clip: string, seconds: string) => {
    const raw = (image: Buffer) => sharp(image).resize(160, 160, { fit: "fill" }).removeAlpha().raw().toBuffer();
    const png = spawnSync(ffmpeg, ["-loglevel", "error", "-ss", seconds, "-i", at(clip), "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1"], { maxBuffer: 1e8 });
    const [written, source] = await Promise.all([raw(readFileSync(frame)), raw(png.stdout)]);
    return written.reduce((sum, value, i) => sum + Math.abs(value - source[i]!), 0);
  };
  /** An ffmpeg that writes down the arguments of every call. */
  const spy = (name: string) => {
    const log = at(`${name}.log`);
    const bin = at(name);
    writeFileSync(bin, `#!/bin/sh\nprintf '%s\\n' "$@" '--' >> "${log}"\nexec "${ffmpeg}" "$@"\n`);
    chmodSync(bin, 0o755);
    return { bin, calls: () => readFileSync(log, "utf8").split("\n--\n").filter(Boolean).map((call) => call.split("\n")) };
  };

  it.skipIf(process.platform === "win32")("one video: same ffmpeg calls, output and manifest as before", async () => {
    const { bin, calls } = spy("ffmpeg-one");
    const out = at("one");
    const { code, stdout, stderr } = await cli([at("main.mp4"), "-o", out, "-b", "/one", "--ffmpeg", bin]);
    expect([code, stderr]).toEqual([0, ""]);
    // The rest measure the quality, once the frames are made.
    expect(calls().filter((args: string[]) => args.includes(at("main.mp4")))).toEqual([
      ["-hide_banner", "-i", at("main.mp4")],
      [
        "-hide_banner", "-loglevel", "error", "-i", at("main.mp4"),
        "-vf", "fps=30,scale='min(3840,iw)':-2:flags=lanczos",
        "-frames:v", "60", "-f", "image2pipe", "-c:v", "ppm", "-pix_fmt", "rgb24", "pipe:1",
      ],
    ]);
    expect(withoutQuality(stdout).split("\nDone:")[0]!.replace(/\d+\.\d MB/g, "# MB")).toBe(
      [
        "Extracting 60 frames from 2.00s of video...",
        "  mobile   216x360  # MB",
        "  tablet   288x360  # MB",
        "  desktop  640x360  # MB",
        "  desktop-light 384x216  # MB",
        "  (*-light: used instead of their set only on a slow connection)",
        "",
      ]
        .map((line) => line.replace(/^ {2}(mobile|tablet|desktop) +/, (_all, name: string) => `  ${name.padEnd(13)} `))
        .join("\n"),
    );
    expect(manifestOf(out)).toEqual({
      version: 1,
      frameCount: 60,
      baseUrl: "/one",
      pattern: "frame-{index}.webp",
      padding: 4,
      poster: "poster.webp",
      blockOverscroll: false,
      sets: [
        { name: "mobile", dir: "mobile", maxViewportWidth: 767, maxAspectRatio: 0.6, width: 216, height: 360 },
        { name: "tablet", dir: "tablet", maxViewportWidth: 1023, maxAspectRatio: 0.8, width: 288, height: 360 },
        { name: "desktop", dir: "desktop", maxViewportWidth: null, width: 640, height: 360 },
      ],
      lightSets: [{ name: "desktop-light", dir: "desktop-light", width: 384, height: 216, base: "desktop" }],
      scrollLength: "300vh",
    });
  }, 60_000);

  it("three videos of different durations and rates share the frame count", async () => {
    const out = at("three");
    const { code, stdout, stderr } = await cli([at("main.mp4"), "--mobile", at("phone.mp4"), "--tablet", at("tablet.mp4"), "-o", out]);
    expect([code, stderr]).toEqual([0, ""]);
    const manifest = parseManifest(manifestOf(out));
    expect(manifest.frameCount).toBe(60);
    expect(manifestOf(out).sets).toEqual([
      { name: "mobile", dir: "mobile", maxViewportWidth: 767, maxAspectRatio: 0.6, width: 180, height: 320 },
      { name: "tablet", dir: "tablet", maxViewportWidth: 1023, maxAspectRatio: 0.8, width: 300, height: 400 },
      { name: "desktop", dir: "desktop", maxViewportWidth: null, width: 640, height: 360 },
    ]);
    for (const set of ["mobile", "tablet", "desktop"]) {
      expect(frames(out, set)).toHaveLength(60);
      expect(existsSync(join(out, set, "poster.webp"))).toBe(true);
    }
    expect(readdirSync(out).sort()).toEqual(["desktop", "desktop-light", "manifest.json", "mobile", "tablet"]);

    // Whole: both blue edges are there, in the first and the last frame.
    for (const file of ["frame-0000.webp", "frame-0059.webp"]) {
      const { data, info } = await sharp(readFileSync(join(out, "mobile", file))).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      for (const x of [4, info.width - 5]) {
        const [r, , b] = data.subarray((160 * info.width + x) * 3);
        expect(b! - r!).toBeGreaterThan(150);
      }
    }
    // Sampled over the whole video: the last frame looks like the end of the clip, not like its middle.
    expect(await distance(join(out, "mobile", "frame-0059.webp"), "phone.mp4", "3.27")).toBeLessThan(
      (await distance(join(out, "mobile", "frame-0059.webp"), "phone.mp4", "2.6")) / 2,
    );

    // The summary says where each set came from, and that the scenes may not match (3.33 s against 2 s).
    expect(withoutQuality(stdout)).toMatch(new RegExp(`mobile +180x320 .* MB {2}from ${at("phone.mp4").replace(/[\\.]/g, "\\$&")}\n`));
    expect(withoutQuality(stdout)).toMatch(/desktop-light +384x216 .* MB {2}from .*main\.mp4\n/);
    expect(stdout).toContain(`The --mobile video (${at("phone.mp4")}) lasts 3.33s and the main one 2.00s: the scenes may not match.\n`);
    expect(stdout.match(/may not match/g)).toHaveLength(1);
    expect(stdout).not.toContain("Warning");
  }, 60_000);

  it.each([
    ["phone.mp4", 59],
    ["phone.mp4", 7],
    ["tablet.mp4", 60],
    ["short.mp4", 20],
    ["short.mp4", 19],
    ["vfr.mp4", 60],
    ["vfr.mp4", 31],
  ])("%s gives exactly %d frames", async (name, count) => {
    const out = at(`exact-${name}-${count}`);
    const { manifest } = await generateSequence(options([at("main.mp4"), "--mobile", at(name), "-o", out, "-f", String(count), "--no-light-sets"]));
    expect([manifest.frameCount, frames(out, "mobile").length, frames(out, "desktop").length]).toEqual([count, count, count]);
  }, 60_000);

  it.each(["main.mp4", "audio.mp4"])("an automatic count is lowered to what every video has (%s)", async (main) => {
    const out = at(`lowered-${main}`);
    const { code, stdout, stderr } = await cli([at(main), "--mobile", at("short.mp4"), "--tablet", at("fps12.mp4"), "-o", out]);
    expect([code, stderr]).toEqual([0, ""]);
    expect(stdout.match(/^Using .*$/gm)).toEqual([`Using 20 frames: ${at("short.mp4")} has no more.`]);
    expect(stdout).toContain("Extracting 20 frames from ");
    const manifest = manifestOf(out);
    expect([manifest.frameCount, manifest.padding, manifest.scrollLength]).toEqual([20, 4, "300vh"]);
    for (const { dir } of [...manifest.sets, ...manifest.lightSets]) expect(frames(out, dir)).toHaveLength(20);
    // The main video is still used from its start to its end.
    const [first, last] = [join(out, "desktop", "frame-0000.webp"), join(out, "desktop", "frame-0019.webp")];
    expect(await distance(first, main, "0.03")).toBeLessThan((await distance(first, main, "0.3")) / 2);
    expect(await distance(last, main, "1.93")).toBeLessThan((await distance(last, main, "1.6")) / 2);
  }, 60_000);

  it("an automatic count every video can give is not lowered", async () => {
    const { stdout } = await cli([at("main.mp4"), "--tablet", at("tablet.mp4"), "-o", at("not-lowered")]);
    expect(manifestOf(at("not-lowered")).frameCount).toBe(60);
    expect(stdout).not.toContain("Using ");
  }, 60_000);

  it("an explicit --frames that a video cannot give fails before the previous sequence is replaced", async () => {
    const out = at("too-few");
    await generateSequence(options([at("main.mp4"), "-o", out, "-f", "4"]));
    const before = [tree(out), readFileSync(join(out, "manifest.json"), "utf8")];
    const { code, stderr } = await cli([at("main.mp4"), "--mobile", at("short.mp4"), "-o", out, "-f", "60", "--force"]);
    expect([code, stderr]).toEqual([
      2,
      `The --mobile video (${at("short.mp4")}) only has 20 frames, and every screen needs 60. Use a longer video or --frames 20.\n`,
    ]);
    expect([tree(out), readFileSync(join(out, "manifest.json"), "utf8")]).toEqual(before);
  }, 60_000);

  it("rotation metadata counts: the size is the one players show", async () => {
    const out = at("rotated");
    const { stdout } = await cli([at("main.mp4"), "--mobile", at("rotated.mp4"), "-o", out, "-f", "5"]);
    expect(manifestOf(out).sets[0]).toMatchObject({ name: "mobile", width: 180, height: 320 });
    const { width, height } = await sharp(readFileSync(join(out, "mobile", "frame-0004.webp"))).metadata();
    expect([width, height]).toEqual([180, 320]);
    expect(stdout).not.toContain("Warning");
  }, 60_000);

  it("a shape that does not suit the screen is a warning, not an error", async () => {
    const out = at("shape");
    const { code, stdout } = await cli([at("main.mp4"), "--mobile", at("wide.mp4"), "--tablet", at("wide.mp4"), "-o", out, "-f", "5"]);
    expect(code).toBe(0);
    expect(stdout).toContain(`Warning: the --mobile video (${at("wide.mp4")}) is 320x180, wider than tall: phones will only show its centre.\n`);
    expect(stdout).toContain(`Warning: the --tablet video (${at("wide.mp4")}) is 320x180, wider than 4:3: tablets will only show its centre.\n`);
    expect(manifestOf(out).sets[0]).toMatchObject({ name: "mobile", width: 320, height: 180 });
  }, 60_000);

  it.skipIf(process.platform === "win32")("each distinct video is extracted once", async () => {
    const { bin, calls } = spy("ffmpeg-shared");
    const extractions = () => calls().filter((call) => call.includes("image2pipe")).map((call) => call[call.indexOf("-i") + 1]);
    await cli([at("main.mp4"), "--mobile", at("phone.mp4"), "--tablet", at("phone.mp4"), "-o", at("shared"), "-f", "5", "--ffmpeg", bin]);
    expect(extractions()).toEqual([at("main.mp4"), at("phone.mp4")]);
    // The main video again: nothing else to extract, and no other video to name.
    const { stdout } = await cli([at("main.mp4"), "--mobile", at("main.mp4"), "-o", at("same"), "-f", "5", "--ffmpeg", bin]);
    expect(extractions()).toEqual([at("main.mp4"), at("phone.mp4"), at("main.mp4")]);
    expect(manifestOf(at("same")).sets[0]).toMatchObject({ name: "mobile", width: 640, height: 360 });
    expect(stdout).not.toContain(" from /");
  }, 60_000);

  it("a missing or unreadable file names the flag and changes nothing", async () => {
    const out = at("unreadable");
    expect(await cli([at("main.mp4"), "--mobile", "nope.mp4", "-o", out])).toEqual({ code: 2, stdout: "", stderr: "--mobile video not found: nope.mp4\n" });
    writeFileSync(at("broken.mp4"), "not a video");
    expect(await cli([at("main.mp4"), "--tablet", at("broken.mp4"), "-o", out])).toEqual({
      code: 2,
      stdout: `Reading ${at("broken.mp4")}...\n`,
      stderr: `Could not read the --tablet video: ${at("broken.mp4")}\n`,
    });
    expect(existsSync(out)).toBe(false);
  }, 60_000);

  it.each([
    ["reading", /^Reading /],
    ["extracting", /^Extracting .*phone\.mp4/],
  ])("Ctrl+C while %s another video keeps the previous sequence and leaves nothing behind", async (_step, moment) => {
    const out = at("cancelled");
    await generateSequence(options([at("main.mp4"), "-o", out, "-f", "4", "--force"]));
    const before = [tree(out), readFileSync(join(out, "manifest.json"), "utf8")];
    const listeners = process.listenerCount("SIGINT");
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);
    try {
      const run = generateSequence(options([at("main.mp4"), "--mobile", at("phone.mp4"), "-o", out, "-f", "6", "--force"]), (line) => {
        if (moment.test(line)) process.emit("SIGINT", "SIGINT");
      });
      await expect(run).rejects.toThrow("Interrupted by SIGINT.");
      expect(kill.mock.calls).toEqual([[process.pid, "SIGINT"]]);
    } finally {
      kill.mockRestore();
    }
    expect([tree(out), readFileSync(join(out, "manifest.json"), "utf8")]).toEqual(before);
    expect(process.listenerCount("SIGINT")).toBe(listeners);
  }, 60_000);
});
