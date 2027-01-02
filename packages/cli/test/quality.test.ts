import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { resolveFfmpeg } from "../src/generate.js";
import { picturesOf, scoreIn } from "../src/quality.js";
import { runCli } from "../src/run.js";

const ffmpeg = resolveFfmpeg();
const hasVmaf = / libvmaf /.test(spawnSync(ffmpeg, ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout ?? "");
const scratch = mkdtempSync(join(tmpdir(), "scrollframe-figures-"));
sharp.cache(false); // it keeps the files it read open, and Windows cannot replace or remove those
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());
const at = (...names: string[]) => join(scratch, ...names);

async function cli(...argv: string[]) {
  const out = { stdout: "", stderr: "" };
  const code = await runCli(
    argv,
    { stdout: { write: (text) => (out.stdout += text) }, stderr: { write: (text) => (out.stderr += text) } },
    { cwd: scratch, interactive: false },
  );
  return { code, ...out };
}
const files = (out: string) =>
  Object.fromEntries(
    readdirSync(out, { recursive: true })
      .map(String)
      .sort()
      .filter((file) => statSync(join(out, file)).isFile())
      .map((file) => [file, readFileSync(join(out, file)).toString("base64")]),
  );
/** The figure of each size listed, or null when it has none. */
const figures = (stdout: string) =>
  Object.fromEntries(
    [...stdout.matchAll(/^ {2}([\w-]+) +\d+x\d+ {2}\d+\.\d MB(?: {2}quality (\d+)\/100)?(?: {2}from .*)?$/gm)].map(([, name, figure]) => [
      name,
      figure === undefined ? null : Number(figure),
    ]),
  );
const MEANING = "  (quality: how close each size is to the video at that same size, measured with VMAF; 100 is identical. *-light: to the set they replace)\n";

describe("what is compared", () => {
  it.each([
    [300, [30, 90, 150, 210, 270]],
    [5, [0, 1, 2, 3, 4]],
    [6, [0, 1, 3, 4, 5]],
    [2, [0, 1]],
  ])("of %d frames, a few spread over the video", (frames, pictures) => {
    expect(picturesOf(frames)).toEqual(pictures);
  });

  it.each([
    ["VMAF score: 93.967", 96], // 96.45: never better than it is
    ["VMAF score: 97.427499", 100], // the same picture
    ["VMAF score: 97.2", 99],
    ["VMAF score: 100.000000", 100],
    ["VMAF score: 0.3", 0],
    ["VMAF score: nan", null],
    ["nothing", null],
  ])("reads %s as %j", (text, score) => {
    expect(scoreIn(text)).toBe(score);
  });
});

describe.skipIf(!hasVmaf)("the quality of each size", () => {
  const video = at("clip.mp4");
  const phone = at("phone.mp4");
  beforeAll(() => {
    // Noise that changes, so that compressing and making it smaller both show.
    for (const [file, size] of [[video, "1280x720"], [phone, "540x900"]]) {
      spawnSync(ffmpeg, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `testsrc2=size=${size}:rate=10:duration=1,noise=alls=12:allf=t`, "-crf", "10", file!]);
    }
  });

  it("is next to its weight, with one line that says what it means", async () => {
    const { code, stdout, stderr } = await cli(video, "-o", at("default"), "-f", "8");
    expect([code, stderr]).toEqual([0, ""]);
    const found = figures(stdout);
    expect(Object.keys(found)).toEqual(["mobile", "tablet", "desktop", "tablet-light", "desktop-light"]);
    expect(stdout.split(MEANING)).toHaveLength(2);
    for (const figure of Object.values(found)) expect(figure).toBeGreaterThan(0);
    for (const name of ["mobile", "tablet", "desktop"]) expect(found[name]).toBeLessThan(100);
    expect(found["tablet-light"]!).toBeLessThan(found.tablet!);
    expect(found["desktop-light"]!).toBeLessThan(found.desktop!);
    expect(readdirSync(at("default")).sort()).toEqual(["desktop", "desktop-light", "manifest.json", "mobile", "tablet", "tablet-light"]);
  }, 60_000);

  it("is lower when it is compressed more", async () => {
    const high = figures((await cli(video, "-o", at("q95"), "-f", "4", "-q", "95")).stdout);
    const low = figures((await cli(video, "-o", at("q20"), "-f", "4", "-q", "20")).stdout);
    for (const name of ["mobile", "tablet", "desktop"]) expect(low[name]!).toBeLessThan(high[name]! - 3);
  }, 60_000);

  it("compares moved crops, another video for phones, and --widths with what each one is made from", async () => {
    const own = await cli(video, "--mobile", phone, "--focus", "20%-80%", "-o", at("own"), "-f", "4", "-q", "95");
    const widths = await cli(video, "-w", "320,640,1280", "-o", at("widths"), "-f", "4", "-q", "95");
    expect(own.stdout).toMatch(/^ {2}mobile +540x900 {2}\d\.\d MB {2}quality \d+\/100 {2}from .*phone\.mp4$/m);
    for (const { stdout } of [own, widths]) {
      const found = figures(stdout);
      for (const name of ["mobile", "tablet", "desktop"]) expect([name, found[name]! > 80]).toEqual([name, true]);
    }
    expect(widths.stdout).toContain("  (quality: how close each size is to the video at that same size, measured with VMAF; 100 is identical)\n");
  }, 60_000);

  it("with --lossless each size is identical, and a lighter one still loses", async () => {
    const found = figures((await cli(video, "-o", at("lossless"), "-f", "2", "--lossless")).stdout);
    expect(found).toMatchObject({ mobile: 100, tablet: 100, desktop: 100 });
    expect(found["desktop-light"]!).toBeLessThan(97);
    expect(figures((await cli(video, "-o", at("lossless-only"), "-f", "2", "--lossless", "--no-light-sets")).stdout)).toEqual({ mobile: 100, tablet: 100, desktop: 100 });
  }, 60_000);

  // Shell scripts, which Windows cannot run.
  describe.skipIf(process.platform === "win32")("when it cannot be measured", () => {
    const real = `exec "${ffmpeg}" "$@"`;
    const wrapper = (name: string, body: string) => {
      const file = at(name);
      writeFileSync(file, `#!/bin/sh\n${body}\n${real}\n`, { mode: 0o755 });
      return file;
    };
    const run = (out: string, program: string) => cli(video, "-o", at(out), "-b", "/s", "-f", "4", "--ffmpeg", program);

    it.each([
      ["has no such filter", `case "$*" in *-filters*) "${ffmpeg}" "$@" | grep -v libvmaf; exit 0;; esac`],
      ["cannot list its filters", 'case "$*" in *-filters*) exit 1;; esac'],
      ["never ends listing them", 'case "$*" in *-filters*) sleep 30; exit 0;; esac'],
      ["fails", 'case "$*" in *libvmaf=*) echo "could not load model" >&2; exit 1;; esac'],
      ["says something else", 'case "$*" in *libvmaf=*) cat >/dev/null; echo "VMAF score: nan" >&2; exit 0;; esac'],
      ["never ends", 'case "$*" in *libvmaf=*) sleep 30; exit 0;; esac'],
    ])("because ffmpeg %s, it says nothing and ends as always", async (name, body) => {
      const timeout = AbortSignal.timeout.bind(AbortSignal);
      if (name.startsWith("never")) vi.spyOn(AbortSignal, "timeout").mockImplementation(() => timeout(300));
      const started = performance.now();
      const { code, stdout, stderr } = await run(name, wrapper(`ffmpeg ${name}`, body));
      expect(performance.now() - started).toBeLessThan(20_000);
      vi.restoreAllMocks();
      expect([code, stderr]).toEqual([0, ""]);
      expect(stdout).not.toMatch(/quality|vmaf/i);
      expect(figures(stdout)).toEqual({ mobile: null, tablet: null, desktop: null, "tablet-light": null, "desktop-light": null });
      expect(stdout).toContain(`\nDone: 4 frames -> ${at(name, "manifest.json")}\n`);
      if (!existsSync(at("measured"))) await run("measured", ffmpeg);
      expect(files(at(name))).toEqual(files(at("measured")));
    }, 60_000);

    /** An ffmpeg that stays measuring, and how to know that it has started. */
    const endless = (name: string) => {
      const started = at(`${name}-started`);
      return { program: wrapper(name, `case "$*" in *libvmaf=*) : > "${started}"; sleep 30; exit 0;; esac`), started: () => existsSync(started) };
    };

    it("Ctrl+C leaves the new sequence in place and nothing else", async () => {
      await cli(video, "-o", at("cut"), "-f", "3");
      mkdirSync(at("cut/mine"));
      const { program, started } = endless("endless");
      const listeners = process.listenerCount("SIGINT");
      const kill = vi.spyOn(process, "kill").mockImplementation(() => true);
      const ended = cli(video, "-o", at("cut"), "-f", "4", "--force", "--ffmpeg", program);
      await vi.waitFor(() => expect(started()).toBe(true), { timeout: 30_000, interval: 10 });
      process.emit("SIGINT", "SIGINT");
      const { stderr } = await ended;
      expect(kill.mock.calls).toEqual([[process.pid, "SIGINT"]]);
      expect(stderr).toBe("");
      expect(readdirSync(at("cut")).sort()).toEqual(["desktop", "desktop-light", "manifest.json", "mine", "mobile", "tablet", "tablet-light"]);
      expect(JSON.parse(readFileSync(at("cut/manifest.json"), "utf8")).frameCount).toBe(4);
      expect(process.listenerCount("SIGINT")).toBe(listeners);
    }, 60_000);

    it("Ctrl+C in edit says that the frames are there", async () => {
      const { program, started } = endless("endless-edit");
      const kill = vi.spyOn(process, "kill").mockImplementation((_pid, signal) => {
        process.emit(signal as "SIGINT", signal as "SIGINT");
        return true;
      });
      let stdout = "";
      let stderr = "";
      const ended = runCli(
        ["edit", video, "-o", at("cut-edit"), "-f", "4", "--ffmpeg", program],
        { stdout: { write: (text) => (stdout += text) }, stderr: { write: (text) => (stderr += text) } },
        { cwd: scratch, interactive: false },
      );
      const url = await vi.waitFor(() => /http:\S+/.exec(stdout)![0], { timeout: 30_000, interval: 10 });
      const crop = { focus: 50, move: false, end: 50, zoom: 0 };
      const body = JSON.stringify({ mobile: crop, tablet: crop, videos: false, replace: false });
      await fetch(`${url}generate`, { method: "POST", headers: { "content-type": "application/json", origin: new URL(url).origin }, body });
      await vi.waitFor(() => expect(started()).toBe(true), { timeout: 30_000, interval: 10 });
      process.emit("SIGINT", "SIGINT");
      expect([await ended, stderr]).toEqual([0, ""]);
      expect(kill).toHaveBeenCalledTimes(1);
      expect(stdout).toContain(`Done: 4 frames -> ${at("cut-edit", "manifest.json")}\n`);
      expect(stdout).not.toContain("Nothing was changed");
      expect(readdirSync(at("cut-edit")).filter((name) => name.startsWith("."))).toEqual([]);
    }, 60_000);
  });
});
