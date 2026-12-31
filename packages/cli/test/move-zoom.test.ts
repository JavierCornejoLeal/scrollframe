import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_ZOOM, viewAt, zoomLimit, type Path } from "../editor/framing.js";
import { cropVideos } from "../src/crop-video.js";
import { joinEdges, measureEdges } from "../src/edges.js";
import { generateSequence, resolveFfmpeg } from "../src/generate.js";
import { HELP, UsageError, parseCliArgs, type GenerateOptions } from "../src/options.js";
import { runCli, type RunDeps } from "../src/run.js";

const ffmpeg = resolveFfmpeg();
const hasFfmpeg = spawnSync(ffmpeg, ["-version"]).status === 0;
const scratch = mkdtempSync(join(tmpdir(), "scrollframe-move-zoom-"));
sharp.cache(false); // it keeps the files it read open, and Windows cannot replace or remove those
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const at = (...names: string[]) => join(scratch, ...names);
const options = (...argv: string[]) => parseCliArgs(["a.mp4", ...argv]) as GenerateOptions;

async function cli(argv: string[], deps: Partial<RunDeps> = {}) {
  let stdout = "";
  let stderr = "";
  const io = { stdout: { write: (chunk: string) => (stdout += chunk) }, stderr: { write: (chunk: string) => (stderr += chunk) } };
  const code = await runCli(argv, io, { cwd: scratch, interactive: false, ...deps });
  return { code, stdout, stderr };
}

const files = (dir: string) =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true })
      .map(String)
      .sort()
      .filter((file) => statSync(join(dir, file)).isFile())
      .map((file) => [file, readFileSync(join(dir, file)).toString("base64")]),
  );

describe("--focus with a range and --zoom-out: options", () => {
  it.each([
    ["26%-74%", [26, 74], [26, 74]],
    ["26-74", [26, 74], [26, 74]],
    ["74%-26%", [74, 26], [74, 26]],
    ["left-right", [0, 100], [0, 100]],
    ["26% - 74%, 50%", [26, 74], 50],
    ["50%,33.5%-60%", 50, [33.5, 60]],
    ["40%-40%", 40, 40],
  ])("--focus %s", (value, mobile, tablet) => {
    expect(options("--focus", value).focus).toEqual({ mobile, tablet });
  });

  it.each([
    ["20%", 20, 20],
    ["12.5", 12.5, 12.5],
    ["0%,30%", 0, 30],
  ])("--zoom-out %s", (value, mobile, tablet) => {
    expect(options("--zoom-out", value).zoomOut).toEqual({ mobile, tablet });
  });

  it("are optional and documented", () => {
    expect(options().zoomOut).toBeUndefined();
    expect(HELP).toMatch(/26%-74%/);
    expect(HELP).toMatch(/--zoom-out <0-30%>/);
  });

  it.each(["26%-", "-26%", "26%-74%-80%", "26%-101%", "26%--74%", "1-2,3-4,5-6"])('--focus "%s" is an error', async (value) => {
    const { code, stdout, stderr } = await cli(["a.mp4", `--focus=${value}`]);
    expect([code, stdout]).toEqual([2, ""]);
    expect(stderr).toContain(`For example: --focus 70%, --focus 70%,60% or --focus 26%-74% (got "${value}").`);
  });

  it.each(["31%", "-1", "", "ten", "10%,10%,10%", "5-10"])('--zoom-out "%s" is an error with an example', async (value) => {
    const message = `--zoom-out must be a percentage from 0% to 30%; two values are phone,tablet. For example: --zoom-out 15% or --zoom-out 15%,10% (got "${value}").`;
    expect(await cli(["a.mp4", `--zoom-out=${value}`])).toEqual({ code: 2, stdout: "", stderr: `${message}\n\n${HELP}` });
  });

  it("--zoom-out with --widths is an error, for callers of the API too", async () => {
    const message =
      "--zoom-out cannot be used with --widths: those sizes are not cropped, so there is nothing to zoom out. Leave out --widths to get crops for phones and tablets.";
    expect(await cli(["a.mp4", "--zoom-out", "10%", "-w", "720,1280,1920"])).toEqual({ code: 2, stdout: "", stderr: `${message}\n\n${HELP}` });
    writeFileSync(at("exists.mp4"), "");
    const given = { ...options("-w", "720,1280,1920"), input: at("exists.mp4"), zoomOut: { mobile: 10, tablet: 10 } };
    await expect(generateSequence(given)).rejects.toThrow(new UsageError(message));
  });

  it.each([
    [["--focus", "26%-74%"], " --focus 26-74 "],
    [["--focus", "26%-74%,50%"], ' --focus "26-74,50" '],
    [["--zoom-out", "12.5%"], " --zoom-out 12.5 "],
    [["--zoom-out", "12%,0"], " --zoom-out 12,0 "],
  ])("the retry command repeats %j", async (flag, printed) => {
    const generate: RunDeps["generate"] = async () => ({ manifestPath: "m", bytesBySet: {}, manifest: { frameCount: 2 } as never });
    const { stdout } = await cli(["hero.mp4", ...flag], { interactive: true, ask: async () => "n", generate });
    expect(stdout).toContain(printed);
  });
});

describe("the crop of each frame", () => {
  const frame = { width: 1920, height: 1080 };
  const gaps = { top: 15, bottom: 10 };

  it("goes straight from one position to the other, always inside the video", () => {
    for (const shape of [{ width: 648, height: 1080 }, { width: 864, height: 1080 }]) {
      for (const zoom of [0, 5, 25]) {
        for (const focus of [[0, 100], [100, 0], [26, 74], [50, 50]] as Path[]) {
          const steps = Array.from({ length: 121 }, (_, index) => viewAt(frame, { shape, focus, zoom, gaps }, index / 120));
          const [first, last] = [steps[0]!, steps.at(-1)!];
          for (const [index, view] of steps.entries()) {
            expect(view.left >= 0 && view.left + view.width <= frame.width && view.top >= 0 && view.top + view.height <= frame.height).toBe(true);
            expect(Math.abs(view.left - (first.left + ((last.left - first.left) * index) / 120))).toBeLessThanOrEqual(0.5);
            const height = view.above + view.height + view.below;
            expect(Math.abs(view.width / height - shape.width / shape.height)).toBeLessThan(0.001); // never deformed
          }
        }
      }
    }
  });

  it("shares the gap in proportion to what each edge allows, and trims only the edges continued", () => {
    const crop = { shape: { width: 648, height: 1080 }, focus: [50, 50] as Path };
    const both = viewAt(frame, { ...crop, zoom: 20, gaps }, 0);
    const height = both.above + both.height + both.below;
    expect([both.top, both.height]).toEqual([11, 1058]);
    expect(both.above / height).toBeCloseTo(0.12, 2);
    expect(both.below / height).toBeCloseTo(0.08, 2);
    expect(viewAt(frame, { ...crop, zoom: 10, gaps: { top: 10, bottom: 0 } }, 0)).toMatchObject({ top: 11, height: 1069, below: 0 });
    expect(viewAt(frame, { ...crop, zoom: 0, gaps }, 0)).toEqual({ left: 636, from: 636, to: 636, top: 0, width: 648, height: 1080, above: 0, below: 0 });
  });
});

describe("the limit of the zoom", () => {
  const size = { width: 640, height: 360 };
  const frame = { width: 1920, height: 1080 };
  const shape = { width: 648, height: 1080 };
  /** Grey images: `value` gives each pixel. */
  const edges = (count: number, value: (x: number, y: number, image: number) => number) =>
    joinEdges(
      Array.from({ length: count }, (_, image) => {
        const rgb = new Uint8Array(size.width * size.height * 3);
        for (let i = 0; i < size.width * size.height; i++) rgb.fill(value(i % size.width, Math.floor(i / size.width), image), i * 3, i * 3 + 3);
        return measureEdges(rgb, size);
      }),
      size.width,
    );
  const still: Path = [50, 50];

  it("is 15% for each edge that continues without it showing, and nothing for the others", () => {
    expect(zoomLimit(edges(3, () => 90), frame, shape, still)).toEqual({ gaps: { top: 15, bottom: 15 }, limit: MAX_ZOOM });
    const stripes = (y: number) => (y % 2 ? 60 : 120);
    expect(zoomLimit(edges(3, (_x, y) => (y < 180 ? 90 : stripes(y))), frame, shape, still)).toEqual({ gaps: { top: 15, bottom: 0 }, limit: 15 });
    expect(zoomLimit(edges(3, (_x, y) => (y < 180 ? stripes(y) : 90)), frame, shape, still)).toEqual({ gaps: { top: 0, bottom: 15 }, limit: 15 });
    expect(zoomLimit(edges(0, () => 90), frame, shape, still).limit).toBe(0); // nothing seen, nothing allowed
  });

  it.each([
    // Colour error: a step of `value` between the inner row and the edge. Full up to 4, none from 7, under 3% is none.
    [4, 0, 15],
    [5.5, 0, 7.5],
    [6.25, 0, 3.75],
    [6.5, 0, 0],
    [7, 0, 0],
    // Vertical texture: full up to 1.1, none from 1.8.
    [0, 1.1, 15],
    [0, 1.45, 7.5],
    [0, 1.8, 0],
    [5.5, 1.7, 0],
  ])("a colour error of %d and a texture of %d allow %d%%", (error, texture, gap) => {
    const data = new Uint16Array(4 * 640);
    for (const edge of [0, 1]) data.fill(error * 100, edge * 1280, edge * 1280 + 640).fill(texture * 100, edge * 1280 + 640, edge * 1280 + 1280);
    expect(zoomLimit({ columns: 640, images: 1, data }, frame, shape, still).gaps.top).toBeCloseTo(gap, 5);
  });

  it("looks at everything the widened crop can show, along its whole movement", () => {
    const busyAt = (from: number, to: number) => edges(2, (x, y) => (x >= from && x < to && y % 2 ? 200 : 90));
    const right = busyAt(560, 640);
    expect(zoomLimit(right, frame, shape, [20, 20]).limit).toBe(30);
    expect(zoomLimit(right, frame, shape, [80, 80]).limit).toBe(0);
    expect(zoomLimit(right, frame, shape, [20, 80]).limit).toBeLessThan(30);
    expect(zoomLimit(right, frame, shape, [80, 20])).toEqual(zoomLimit(right, frame, shape, [20, 80]));
    // 3:5 of 1080 is 636-1284; widened by 30%, 497-1423, which are the columns 165 to 475.
    expect(zoomLimit(busyAt(440, 640), frame, shape, still).limit).toBeLessThan(30);
  });

  it("the worst image decides: it has to look right in all of them", () => {
    const some = (bad: number) => edges(10, (_x, y, image) => (image < bad && y % 2 ? 200 : 90));
    expect(zoomLimit(some(0), frame, shape, still).limit).toBe(30);
    expect(zoomLimit(some(1), frame, shape, still).limit).toBe(0);
  });

  it("never wider than the video", () => {
    const narrow = { width: 780, height: 1080 };
    const { gaps, limit } = zoomLimit(edges(1, () => 90), narrow, shape, still);
    expect(limit).toBeLessThan(20);
    const view = viewAt(narrow, { shape, focus: still, zoom: limit, gaps }, 0);
    expect(view.width / (view.above + view.height + view.below)).toBeCloseTo(0.6, 2);
  });
});

describe.skipIf(!hasFfmpeg)("moving and zooming out: generation", { timeout: 60_000 }, () => {
  const make = (name: string, size: string, luma: string, duration = 1) => {
    const source = `color=black:size=${size}:rate=10:duration=${duration},format=yuv420p,geq=lum='${luma}':cb=128:cr=128`;
    const made = spawnSync(ffmpeg, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", source, "-crf", "4", at(name)]);
    if (made.status !== 0) throw new Error(made.stderr.toString());
  };
  beforeAll(() => {
    // How bright a point is says where it is across the video.
    make("ramp.mp4", "640x360", "16+219*X/W");
    // Plain above, stripes below, and a white line in the middle.
    make("sky.mp4", "1600x900", "if(between(Y,445,454),235,if(lt(Y,450),90,if(mod(floor(Y/10),2),60,200)))");
    make("busy.mp4", "640x360", "if(mod(floor(Y/4),2),60,200)");
    make("phone.mp4", "180x320", "90");
  }, 60_000);

  /** Mean brightness of a part of an image, 0-255; by default a column of its centre. */
  async function brightness(file: string | Buffer, x = 0.5, y = 0.5) {
    const { data, info } = await sharp(file).greyscale().raw().toBuffer({ resolveWithObject: true });
    return data[Math.floor(info.height * y) * info.width * info.channels + Math.floor(info.width * x) * info.channels]!;
  }
  const position = async (file: string | Buffer) => ((await brightness(file)) / 255) * 100;
  const run = async (video: string, out: string, ...argv: string[]) => {
    const result = await cli([at(video), "-o", at(out), "-b", "/s", "-f", "10", ...argv]);
    expect([result.code, result.stderr]).toEqual([0, ""]);
    return result.stdout;
  };

  it("the crop, its light set and its poster go from Start to End along the frames", async () => {
    const plain = await run("ramp.mp4", "plain");
    const stdout = await run("ramp.mp4", "moved", "--focus", "26%-74%,70%-30%");
    expect(plain).not.toContain("%");
    expect(stdout).toContain("\n  (crops centred by --focus: mobile from 26% to 74%, tablet from 70% to 30%)\n");
    for (const [set, from, to] of [["mobile", 26, 74], ["tablet", 70, 30], ["desktop", 50, 50]] as const) {
      for (let index = 0; index < 10; index++) {
        const expected = from + ((to - from) * index) / 9;
        expect(Math.abs((await position(at("moved", set, `frame-000${index}.webp`))) - expected)).toBeLessThan(1.5);
      }
      expect(readFileSync(at("moved", set, "poster.webp"))).toEqual(readFileSync(at("moved", set, "frame-0000.webp")));
    }
    expect(Math.abs((await position(at("moved/tablet/poster.webp"))) - 70)).toBeLessThan(1.5);
    expect(readFileSync(at("moved/manifest.json"))).toEqual(readFileSync(at("plain/manifest.json")));
    await run("ramp.mp4", "still", "--focus", "26%-26%");
    await run("ramp.mp4", "fixed", "--focus", "26%");
    expect(files(at("still"))).toEqual(files(at("fixed")));
  });

  it("the last frame is at End even when the video gives fewer than planned", async () => {
    // Stands for a video whose metadata says one frame too many.
    const wrapper = at("short-ffmpeg");
    writeFileSync(wrapper, `#!/bin/sh\nfor a in "$@"; do case "$a" in 10) a=9;; esac; set -- "$@" "$a"; shift; done\nexec "${ffmpeg}" "$@"\n`, { mode: 0o755 });
    if (process.platform === "win32") return;
    await run("ramp.mp4", "short", "--focus", "26%-74%", "--ffmpeg", wrapper);
    expect(existsSync(at("short/mobile/frame-0009.webp"))).toBe(false);
    expect(Math.abs((await position(at("short/mobile/frame-0008.webp"))) - 74)).toBeLessThan(1.5); // unnoticed, it would be 68.7
  });

  it("zooms out only on the edge that allows it, lowers what is too much and says so", async () => {
    const plain = await run("sky.mp4", "sky-plain");
    const stdout = await run("sky.mp4", "sky", "--zoom-out", "30%,10%");
    expect(plain).not.toMatch(/zoom(ed )?-?out|Checking/);
    expect(stdout).toContain("\n--zoom-out is 15% on phones instead of 30%: more would not look right in this video.\n");
    expect(stdout).toContain("\n  (zoomed out by --zoom-out: mobile 15%, tablet 10%)\n");
    expect(stdout.indexOf("--zoom-out is 15%")).toBeLessThan(stdout.indexOf("Extracting"));
    expect(readFileSync(at("sky/manifest.json"))).toEqual(readFileSync(at("sky-plain/manifest.json")));
    for (const [set, zoom] of [["mobile", 0.15], ["mobile-light", 0.15], ["tablet", 0.1]] as const) {
      const image = at("sky", set, "frame-0005.webp");
      const { width, height } = await sharp(image).metadata();
      expect([width, height]).toEqual(await sharp(at("sky-plain", set, "frame-0005.webp")).metadata().then((m) => [m.width, m.height]));
      expect(await brightness(image, 0.5, zoom + ((1 - zoom) * (180 / 360 - 0.011)) / 0.989)).toBeGreaterThan(200); // the line, lower
      expect(Math.abs((await brightness(image, 0.5, 0.01)) - (await brightness(image, 0.5, 0.3)))).toBeLessThan(3); // plain above
      expect(await brightness(image, 0.5, 0.5)).toBeLessThan(100);
    }
  });

  it("where nothing is allowed the frames are the plain ones", async () => {
    await run("busy.mp4", "busy-plain");
    const stdout = await run("busy.mp4", "busy", "--zoom-out", "20%");
    expect(stdout).toContain("\nWithout --zoom-out on phones: it would not look right in this video.\nWithout --zoom-out on tablets: it would not look right in this video.\n");
    expect(files(at("busy"))).toEqual(files(at("busy-plain")));
  });

  it("ignores screens with their own video, and measures nothing for them", async () => {
    await run("sky.mp4", "own-plain", "--mobile", at("phone.mp4"), "--tablet", at("phone.mp4"));
    const stdout = await run("sky.mp4", "own", "--mobile", at("phone.mp4"), "--tablet", at("phone.mp4"), "--zoom-out", "20%", "--focus", "26%-74%");
    expect(stdout).toContain("\n  (--zoom-out had nothing to zoom out: no set is a crop)\n");
    expect(files(at("own"))).toEqual(files(at("own-plain")));
    const one = await run("sky.mp4", "one", "--mobile", at("phone.mp4"), "--zoom-out", "10%");
    expect(one).toContain("\n  (zoomed out by --zoom-out: tablet 10%)\n");
  });

  /** The frames of a video, as PNG. */
  const framesOf = (file: string) => {
    const { stdout } = spawnSync(ffmpeg, ["-loglevel", "error", "-i", file, "-f", "image2pipe", "-c:v", "png", "pipe:1"], { maxBuffer: 2 ** 28 });
    const starts: number[] = [];
    for (let i = stdout.indexOf("\x89PNG", 0, "latin1"); i >= 0; i = stdout.indexOf("\x89PNG", i + 4, "latin1")) starts.push(i);
    return starts.map((start, index) => stdout.subarray(start, starts[index + 1]));
  };

  it("the cropped videos land where the frames do, and have the same gaps", async () => {
    const work = { ffmpeg, duration: 1, frames: 10, replace: new Set<string>(), started: () => {}, check: () => {}, progress: () => {} };
    const still = { gaps: { top: 0, bottom: 0 }, zoom: 0 };
    await cropVideos({
      ...work,
      input: at("ramp.mp4"),
      crops: [
        { screen: "mobile", shape: { width: 216, height: 360 }, focus: [26, 74], ...still },
        { screen: "tablet", shape: { width: 288, height: 360 }, focus: [70, 30], ...still },
      ],
    });
    await run("ramp.mp4", "beside", "--focus", "26%-74%,70%-30%");
    for (const set of ["mobile", "tablet"] as const) {
      const video = framesOf(at(`ramp-${set}.mp4`));
      expect(video.length).toBe(10);
      for (const [index, image] of video.entries()) {
        expect(Math.abs((await position(image)) - (await position(at("beside", set, `frame-000${index}.webp`))))).toBeLessThan(1);
      }
    }

    const gaps = { top: 15, bottom: 0 };
    await cropVideos({ ...work, input: at("sky.mp4"), crops: [{ screen: "mobile", shape: { width: 540, height: 900 }, focus: [26, 74], zoom: 15, gaps }] });
    await run("sky.mp4", "sky-moved", "--focus", "26%-74%", "--zoom-out", "15%");
    const [image] = framesOf(at("sky-mobile.mp4"));
    expect(await sharp(image).metadata()).toMatchObject({ width: 540, height: 900 });
    for (const y of [0.01, 0.1, 0.14, 0.16, 0.3, 0.57, 0.75]) {
      const [video, still] = [await brightness(image!, 0.5, y), await brightness(at("sky-moved/mobile/frame-0000.webp"), 0.5, y)];
      expect(Math.abs(video - still)).toBeLessThan(25); // the stripes are sharp
    }
  });
});
