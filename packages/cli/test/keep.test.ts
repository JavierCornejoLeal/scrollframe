import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { generateSequence, resolveFfmpeg } from "../src/generate.js";
import { HELP, parseCliArgs, type GenerateOptions } from "../src/options.js";
import { runCli } from "../src/run.js";

const ffmpeg = resolveFfmpeg();
const hasFfmpeg = spawnSync(ffmpeg, ["-version"]).status === 0;
const scratch = mkdtempSync(join(tmpdir(), "scrollframe-keep-"));
sharp.cache(false); // it keeps the files it read open, and Windows cannot replace or remove those
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const at = (...names: string[]) => join(scratch, ...names);
const posixIt = it.skipIf(process.platform === "win32");

function put(files: Record<string, string>) {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(at(file)), { recursive: true });
    writeFileSync(at(file), text);
  }
}

/** Everything in a folder, with what each file says. */
const tree = (out: string) =>
  Object.fromEntries(
    readdirSync(at(out), { recursive: true })
      .map(String)
      .sort()
      .map((file) => [file, lstatSync(at(out, file)).isFile() ? readFileSync(at(out, file), "base64") : ""]),
  );

async function cli(...argv: string[]) {
  const said = { stdout: "", stderr: "" };
  // An editor that opens its page is closed at once: it would wait for someone.
  const print = (text: string) => {
    said.stdout += text;
    if (text.includes("http://")) setImmediate(() => process.emit("SIGINT", "SIGINT"));
  };
  const code = await runCli(
    argv,
    { stdout: { write: print }, stderr: { write: (text) => (said.stderr += text) } },
    { cwd: scratch, interactive: false },
  );
  return { code, ...said };
}

const taken = (path: string, files: string) =>
  `${at(path)} has files that are not Scrollframe's (${files}), and the new frames need that name. Move them or choose another folder with -o.\n`;
const takenByOther = (path: string) =>
  `${at(path)} is not Scrollframe's, and the new frames need that name. Move it or choose another folder with -o.\n`;
const takenManifest = (out: string) =>
  `${at(out, "manifest.json")} is not Scrollframe's, and the new frames need that name. Choose another folder with -o.\n`;

const sequence = JSON.stringify({ frameCount: 4, sets: [{ dir: "mobile" }] });

it("the help says what --force replaces", () => {
  expect(HELP).toContain(`      --force             Replace the sequence in the output folder. Files that are not
                          Scrollframe's are never replaced\n`);
});

describe.skipIf(!hasFfmpeg)("what is not Scrollframe's in the output", () => {
  const wide = at("wide.mp4"); // mobile, tablet, desktop, desktop-light
  const tall = at("tall.mp4"); // only desktop
  const hd = at("hd.mp4"); // tablet-light too
  beforeAll(() => {
    for (const [file, size] of [[wide, "640x360"], [tall, "90x160"], [hd, "1280x720"]]) {
      spawnSync(ffmpeg, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `testsrc=size=${size}:rate=10:duration=1`, file!]);
    }
  });

  /** Refused with and without --force, before a frame is extracted, with everything as it was. */
  async function refused(out: string, message: string, ...argv: string[]) {
    const before = tree(out);
    for (const force of [[], ["--force"]]) {
      const { code, stdout, stderr } = await cli(...(argv.length > 0 ? argv : [wide]), "-o", at(out), "-f", "4", ...force);
      expect({ code, stderr }).toEqual({ code: 2, stderr: message });
      expect(stdout).not.toContain("Extracting");
      expect(tree(out)).toEqual(before);
    }
  }

  describe("stops the run", () => {
    it("a folder with a photo, in the name of a set every video has", async () => {
      put({ "photo/desktop/photo.jpg": "mine", "photo/desktop/frame-0000.webp": "frame" });
      await refused("photo", taken("photo/desktop", "photo.jpg"));
    });

    it.each(["mobile", "tablet", "desktop-light"])("a folder with a photo in %s, which only some videos have", async (name) => {
      put({ [`some-${name}/${name}/photo.jpg`]: "mine" });
      await refused(`some-${name}`, taken(`some-${name}/${name}`, "photo.jpg"));
    });

    it("in a name of --widths, and in one that a screen's own video needs", async () => {
      put({ "widths/tablet/photo.jpg": "mine", "own/mobile/photo.jpg": "mine", "own-light/tablet-light/photo.jpg": "mine" });
      await refused("widths", taken("widths/tablet", "photo.jpg"), tall, "-w", "40,80,160");
      await refused("own", taken("own/mobile", "photo.jpg"), tall, "--mobile", wide);
      await refused("own-light", taken("own-light/tablet-light", "photo.jpg"), tall, "--tablet", hd);
    });

    it("names a few of the files, without what could repaint the terminal", async () => {
      put(Object.fromEntries(["b.png", "a.png", "raw/x.png", "c.png", "d.png"].map((file) => [`several/desktop/${file}`, "mine"])));
      await refused("several", taken("several/desktop", "a.png, b.png, c.png and 2 more"));
      if (process.platform === "win32") return;
      put({ "control/desktop/\u001b[2Ja.png": "mine" });
      await refused("control", taken("control/desktop", "[2Ja.png"));
    });

    it("a file with that name, or a folder called like a frame", async () => {
      put({ "file/desktop": "mine", "nested/desktop/frame-0000.webp/photo.jpg": "mine" });
      await refused("file", takenByOther("file/desktop"));
      await refused("nested", taken("nested/desktop", "frame-0000.webp"));
    });

    posixIt("a link, even to frames", async () => {
      put({ "elsewhere/frame-0000.webp": "frame" });
      mkdirSync(at("link"));
      symlinkSync(at("elsewhere"), at("link/desktop"));
      await refused("link", takenByOther("link/desktop"));
      expect(existsSync(at("elsewhere/frame-0000.webp"))).toBe(true);
    });

    it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("a folder that cannot be read", async () => {
      put({ "unreadable/desktop/photo.jpg": "mine" });
      chmodSync(at("unreadable/desktop"), 0);
      try {
        const { code, stderr } = await cli(wide, "-o", at("unreadable"), "--force");
        expect({ code, stderr }).toEqual({ code: 2, stderr: takenByOther("unreadable/desktop") });
      } finally {
        chmodSync(at("unreadable/desktop"), 0o755);
      }
      expect(readFileSync(at("unreadable/desktop/photo.jpg"), "utf8")).toBe("mine");
    });

    it.each([
      ["a web app's", '{"name":"My app","icons":[]}'],
      ["not JSON", "not json"],
      ["null", "null"],
      ["a list", "[]"],
      ["without sets", '{"frameCount":4}'],
      ["with other sets", '{"frameCount":4,"sets":["a"]}'],
      ["without frameCount", '{"sets":[]}'],
    ])("a manifest.json %s, even next to frames", async (name, text) => {
      const out = `manifest ${name}`;
      put({ [`${out}/manifest.json`]: text, [`${out}/desktop/frame-0000.webp`]: "frame" });
      await refused(out, takenManifest(out));
    });

    it("a name written in other case, where the system takes it for the same", async () => {
      put({ "cased/Manifest.JSON": "{}" });
      if (existsSync(at("cased/manifest.json"))) await refused("cased", takenManifest("cased"));
    });

    it("what gets there while the frames are made", async () => {
      for (const [out, file] of [["meanwhile", "mobile/photo.jpg"], ["meanwhile-manifest", "manifest.json"]] as const) {
        put({ [`${out}/desktop/frame-0000.webp`]: "old" });
        const options = parseCliArgs([wide, "-o", at(out), "-f", "4", "--force"]) as GenerateOptions;
        const late = (done: number) => {
          if (done === 4) put({ [`${out}/${file}`]: "mine" });
        };
        const message = file === "manifest.json" ? takenManifest(out) : taken(`${out}/mobile`, "photo.jpg");
        await expect(generateSequence(options, () => {}, late)).rejects.toThrow(message.trim());
        expect(readFileSync(at(out, file), "utf8")).toBe("mine");
        expect(readdirSync(at(out)).sort()).toEqual(["desktop", file.split("/")[0]]);
        expect(readdirSync(at(out, "desktop"))).toEqual(["frame-0000.webp"]);
      }
    });
  });

  describe("is left alone", () => {
    it("in a name that this video does not need", async () => {
      const mine = { "unused/mobile/photo.jpg": "a", "unused/tablet/photo.jpg": "b", "unused/large/photo.jpg": "c", "unused/desktop-light": "d" };
      put(mine);
      expect(await cli(tall, "-o", at("unused"), "-f", "4")).toMatchObject({ code: 0, stderr: "" });
      expect((await cli(tall, "-o", at("unused"), "-f", "4")).stderr).toBe(`${at("unused")} already contains a sequence. Use --force to overwrite it.\n`);
      expect(await cli(tall, "-o", at("unused"), "-f", "5", "--force")).toMatchObject({ code: 0, stderr: "" });
      for (const [file, text] of Object.entries(mine)) expect(readFileSync(at(file), "utf8")).toBe(text);
      expect(readdirSync(at("unused/desktop"))).toHaveLength(6);
    });
  });

  it("images named like frames are the user's in the newer names, unless a manifest says otherwise", async () => {
    put({ "loose/large/frame-0001.webp": "mine", "loose/desktop-light/frame-0001.webp": "mine too" });
    expect(await cli(tall, "-o", at("loose"), "-f", "4", "--force")).toMatchObject({ code: 0, stderr: "" });
    expect(readFileSync(at("loose/large/frame-0001.webp"), "utf8")).toBe("mine");
    put({ "loose-needed/desktop-light/frame-0001.webp": "mine" });
    await refused("loose-needed", takenByOther("loose-needed/desktop-light"));
  });

  describe("does not stop a real sequence from being replaced", () => {
    it("whole, with old sets, litter and a manifest edited by hand", async () => {
      const { manifest } = await generateSequence(parseCliArgs([wide, "-o", at("real"), "-f", "4"]) as GenerateOptions);
      const { sets: _sets, ...old } = manifest;
      // As Windows' Notepad saves it, and with a mistake that parseManifest refuses.
      put({
        "real/manifest.json": `\uFEFF${JSON.stringify({ ...manifest, blockOverscroll: true })}`,
        "real/large/frame-0000.webp": "old",
        "real/large/desktop.ini": "litter",
        "real/mobile/.DS_Store": "litter",
        "real/mobile/._frame-0000.webp": "litter", // macOS on exFAT and network drives
        "real/tablet/thumbs.db": "litter",
      });
      const before = tree("real");
      const again = await cli(wide, "-o", at("real"), "-f", "4");
      expect(again).toMatchObject({ code: 2, stderr: `${at("real")} already contains a sequence. Use --force to overwrite it.\n` });
      expect(tree("real")).toEqual(before);
      expect(await cli(tall, "-o", at("real"), "-f", "4", "--force")).toMatchObject({ code: 0, stderr: "" });
      expect(readdirSync(at("real")).sort()).toEqual(["desktop", "manifest.json"]);
      expect(JSON.parse(readFileSync(at("real/manifest.json"), "utf8")).blockOverscroll).toBe(true);
      put({ "real/manifest.json": JSON.stringify({ ...old, sets: [] }) });
      expect(await cli(tall, "-o", at("real"), "-f", "4", "--force")).toMatchObject({ code: 0, stderr: "" });
    });

    it("an empty folder can be used without --force, and is only touched if needed", async () => {
      put({ "empty/desktop/.DS_Store": "litter" });
      mkdirSync(at("empty/large"));
      expect(await cli(tall, "-o", at("empty"), "-f", "4")).toMatchObject({ code: 0, stderr: "" });
      expect(readdirSync(at("empty")).sort()).toEqual(["desktop", "large", "manifest.json"]);
      expect(readdirSync(at("empty/desktop"))).toHaveLength(5);
    });
  });

  describe("edit", () => {
    it.each([
      ["desktop/photo.jpg", taken("editor-desktop/desktop", "photo.jpg")],
      ["mobile/photo.jpg", taken("editor-mobile/mobile", "photo.jpg")],
      ["manifest.json", takenManifest("editor-manifest.json")],
    ])("says it when it starts: %s", async (file, message) => {
      const out = `editor-${file.split("/")[0]}`;
      put({ [`${out}/${file}`]: "mine" });
      for (const force of [[], ["--force"]]) {
        const { code, stdout, stderr } = await cli("edit", wide, "-o", at(out), "-f", "4", ...force);
        expect({ code, stderr }).toEqual({ code: 2, stderr: `${message}Nothing was changed.\n` });
        expect(stdout).not.toContain("http");
        expect(readFileSync(at(out, file), "utf8")).toBe("mine");
        expect(readdirSync(at(out))).toHaveLength(1);
      }
    });

    it.each([
      ["a photo", "edit-later/mobile/photo.jpg", taken("edit-later/mobile", "photo.jpg")],
      ["a file instead of the folder", "edit-file", `Output path is not a folder: ${at("edit-file")}\n`],
    ])("and if it got there later, without offering Replace: %s", async (_what, file, message) => {
      const out = file.split("/")[0]!;
      if (out !== file) put({ [`${out}/desktop/frame-0000.webp`]: "old" });
      let stdout = "";
      let stderr = "";
      const done = runCli(
        ["edit", wide, "-o", at(out), "-f", "4"],
        { stdout: { write: (text) => (stdout += text) }, stderr: { write: (text) => (stderr += text) } },
        { cwd: scratch, interactive: false },
      );
      const url = await vi.waitFor(() => /http:\S+/.exec(stdout)![0], { timeout: 30_000, interval: 10 });
      try {
        put({ [file]: "mine" });
        const crop = { focus: 50, move: false, end: 50, zoom: 0 };
        for (const replace of [false, true]) {
          const reply = await fetch(`${url}generate`, {
            method: "POST",
            headers: { "content-type": "application/json", origin: new URL(url).origin },
            body: JSON.stringify({ mobile: crop, tablet: crop, videos: false, replace }),
          });
          expect([reply.status, await reply.json()]).toEqual([422, { error: message.trim() }]);
        }
      } finally {
        process.emit("SIGINT", "SIGINT");
        await done;
      }
      expect(await done).toBe(1);
      expect(stderr).toBe(message + message);
      expect(readFileSync(at(file), "utf8")).toBe("mine");
      if (out !== file) expect(readdirSync(at(out)).sort()).toEqual(["desktop", "mobile"]);
    });
  });

  posixIt("nothing of the user's is moved when the swap fails", async () => {
    put({ "restore/manifest.json": sequence, "restore/desktop/frame-0000.webp": "old", "restore/large/photo.jpg": "mine", "restore/zz/keep.txt": "mine" });
    const inode = lstatSync(at("restore/large")).ino;
    const before = tree("restore");
    const options = parseCliArgs([tall, "-o", at("restore"), "-f", "4", "--force"]) as GenerateOptions;
    // Something more in the staging folder, which cannot take its place once the frames and the manifest have.
    const log = (line: string) => {
      if (!/^\s+desktop\s/.test(line)) return;
      const staging = readdirSync(at("restore")).find((name) => name.startsWith(".scrollframe-new-"))!;
      mkdirSync(at("restore", staging, "zz"));
    };
    await expect(generateSequence(options, log)).rejects.toThrow("ENOTEMPTY");
    expect(tree("restore")).toEqual(before);
    expect(lstatSync(at("restore/large")).ino).toBe(inode);
  });
}, 120_000);
