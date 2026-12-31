// `scrollframe edit`: the installed CLI serves its page, the phone frame is dragged, and what is generated is what
// the page showed and what the printed command gives.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const ROOT = join(import.meta.dirname, "..");
const CLI = join(ROOT, "node_modules/@scrollframe/cli/dist/cli.js");

let work;
let editor;

/** Runs the installed CLI in the scratch folder. */
function run(args) {
  const child = spawn(process.execPath, [CLI, ...args], { cwd: work, stdio: ["ignore", "pipe", "pipe"] });
  const cli = { child, output: "", ended: new Promise((resolve) => child.once("close", (code) => resolve(code))) };
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (cli.output += chunk));
  return cli;
}

async function open(page, ...options) {
  editor = run(["edit", "clip.mp4", "-f", "6", ...options]);
  const address = () => /http:\/\/127\.0\.0\.1:\d+\/[\w-]+\//.exec(editor.output)?.[0];
  await expect.poll(address, { timeout: 30_000 }).toBeTruthy();
  await page.goto(address());
  await expect(page.getByRole("button", { name: "Generate" })).toBeEnabled();
}

test.beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "scrollframe-editor-"));
  copyFileSync(join(ROOT, "input.mp4"), join(work, "clip.mp4"));
});
test.afterEach(async () => {
  editor?.child.kill();
  await editor?.ended;
  rmSync(work, { recursive: true, force: true });
});

const focusOf = async (frame) => Number(await frame.getAttribute("aria-valuenow"));
const files = (dir) =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .sort()
      .map((file) => [file.slice(dir.length), readFileSync(file).toString("base64")]),
  );

test("the frame dragged is the crop generated, and the printed command repeats it", async ({ page }) => {
  const errors = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(error.message));
  await open(page, "--focus", "50");

  const phone = page.getByRole("button", { name: "Phone" });
  const tablet = page.getByRole("button", { name: "Tablet" });
  await expect(phone).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("slider", { name: "frame" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Start" })).toBeHidden();

  const frame = page.getByRole("slider", { name: "Phone frame" });
  const box = await frame.boundingBox();
  const stage = await page.locator("#stage").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - stage.width / 4, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  expect(await focusOf(frame)).toBe(25);
  // Never beyond what the real crop reaches: 3:5 of 540 px in 960 is 33.75% wide.
  await frame.press("Home");
  expect(await focusOf(frame)).toBe(17);
  await frame.press("ArrowRight");
  await frame.press("Shift+ArrowRight");
  expect(await focusOf(frame)).toBe(23);

  await tablet.click();
  await expect(tablet).toHaveAttribute("aria-pressed", "true");
  await expect(phone).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("slider", { name: "Tablet frame" }).press("Shift+ArrowRight");

  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.target)])).toEqual([]);

  await page.getByLabel("Also save the cropped videos").check();
  await page.getByRole("button", { name: "Generate" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Done: the frames are in public/sequence/ and the two videos are next to clip.mp4. You can close this page or keep adjusting.",
    { timeout: 30_000 },
  );
  expect(readdirSync(work).sort()).toEqual(["clip-mobile.mp4", "clip-tablet.mp4", "clip.mp4", "public"]);
  const made = files(join(work, "public/sequence"));
  expect(JSON.parse(readFileSync(join(work, "public/sequence/manifest.json"), "utf8"))).toMatchObject({ frameCount: 6, baseUrl: "/sequence" });

  const command = /npx @scrollframe\/cli (.*--focus 23,55.*)\n/.exec(editor.output)?.[1];
  expect(command).toBe("clip.mp4 --force --focus 23,55 --frames 6 -o public/sequence");
  await page.close();
  expect(await editor.ended).toBe(0);
  rmSync(join(work, "public"), { recursive: true });
  expect(await run(command.split(" ")).ended).toBe(0);
  expect(files(join(work, "public/sequence"))).toEqual(made);
  expect(errors).toEqual([]);
});

test("a frame that moves and is zoomed out, never past the limit of the CLI", async ({ page }) => {
  const errors = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(error.message));
  // Plain above, except on the right, and stripes below: only the top can be continued.
  const luma = "if(lt(Y,270)*lt(X,800),80+X/20,if(mod(floor(Y/6),2),60,200))";
  const ffmpeg = createRequire(join(ROOT, "node_modules/@scrollframe/cli/dist/cli.js"))("ffmpeg-static");
  const source = `color=black:size=960x540:rate=10:duration=1,format=yuv420p,geq=lum='${luma}':cb=128:cr=128`;
  expect(spawnSync(ffmpeg, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", source, join(work, "clip.mp4")]).status).toBe(0);
  await open(page, "--focus", "50");

  const frame = page.getByRole("slider", { name: "Phone frame" });
  const position = page.getByRole("slider", { name: "Position in the video" });
  const zoom = page.getByLabel("Zoom out");
  const [move, start, end] = [page.getByLabel("Move while scrolling"), page.getByRole("button", { name: "Start" }), page.getByRole("button", { name: "End" })];
  const drag = async (by) => {
    const box = await frame.boundingBox();
    const stage = await page.locator("#stage").boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + stage.width * by, y, { steps: 8 });
    await page.mouse.up();
  };

  await expect(zoom).toHaveAttribute("max", "15");
  await expect(zoom).toHaveValue("0");
  await zoom.fill("15");
  const width = (await frame.boundingBox()).width;
  const asked = [];
  page.on("request", (request) => asked.push(request.url()));
  await drag(0.4); // onto the busy side
  await expect(zoom).toBeHidden();
  await expect(page.getByText("No zoom out here")).toBeVisible();
  expect((await frame.boundingBox()).width).toBeLessThan(width); // no longer zoomed out
  await page.getByRole("button", { name: "Centre" }).click();
  await expect(zoom).toHaveValue("0");
  expect(asked).toEqual([]);

  await move.check();
  await expect(start).toHaveAttribute("aria-pressed", "true");
  expect(await focusOf(frame)).toBe(26);
  await end.click();
  await expect(position).toHaveValue("9");
  expect(await focusOf(frame)).toBe(74);
  await drag(-0.2);
  expect(await focusOf(frame)).toBe(54);
  await position.fill("3"); // nearer to the start
  await frame.press("ArrowRight");
  await expect(position).toHaveValue("0");
  expect(await focusOf(frame)).toBe(27);
  await expect(zoom).toHaveAttribute("max", "15");
  await zoom.fill("12");

  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.target)])).toEqual([]);

  // What the page shows of a frame is what is in the middle of it.
  await end.click();
  const seen = await page.locator(".result.mobile canvas").evaluate((canvas) => {
    const at = (x, y) => canvas.getContext("2d").getImageData(Math.floor(canvas.width * x), Math.floor(canvas.height * y), 1, 1).data[1];
    return [0.02, 0.1, 0.3, 0.5].flatMap((y) => [at(0.05, y), at(0.95, y)]);
  });
  await page.getByRole("button", { name: "Generate" }).click();
  await expect(page.getByRole("status")).toContainText("Done", { timeout: 30_000 });
  const last = readFileSync(join(work, "public/sequence/mobile/frame-0005.webp")).toString("base64");
  const made = await page.evaluate(async (base64) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: "image/webp" }));
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const shown = (image.height * 390) / 844 / image.width;
    const at = (x, y) => context.getImageData(Math.floor(image.width * (0.5 + (x - 0.5) * shown)), Math.floor(image.height * y), 1, 1).data[1];
    return [0.02, 0.1, 0.3, 0.5].flatMap((y) => [at(0.05, y), at(0.95, y)]);
  }, last);
  for (const [index, value] of seen.entries()) expect(Math.abs(value - made[index])).toBeLessThan(5);

  const command = /npx @scrollframe\/cli (.*)\n/.exec(editor.output)?.[1];
  expect(command).toBe('clip.mp4 --force --focus "27-54,50" --zoom-out 12,0 --frames 6 -o public/sequence');
  const sequence = files(join(work, "public/sequence"));
  const args = command.replaceAll('"', "").split(" ");
  const again = run(args);
  expect(await again.ended).toBe(0);
  expect(files(join(work, "public/sequence"))).toEqual(sequence);
  expect(again.output).not.toContain("--zoom-out is");
  const beyond = run([...args.map((arg) => (arg === "12,0" ? "30,0" : arg)), "--force"]);
  expect(await beyond.ended).toBe(0);
  expect(beyond.output).toContain("--zoom-out is 15% on phones instead of 30%");

  await page.getByRole("button", { name: "Centre" }).click();
  await expect(move).not.toBeChecked();
  await expect(zoom).toHaveValue("0");
  expect(errors).toEqual([]);
  await page.close();
  expect(await editor.ended).toBe(0);
});

test("on a phone it fits and moves with a finger, and asks before replacing", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  await open(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const play = page.getByRole("button", { name: "Play" });
  await expect(play).toBeVisible(); // it does not start alone
  await page.getByRole("button", { name: "Tablet" }).tap();
  await page.getByRole("button", { name: "Centre" }).tap();
  const frame = page.getByRole("slider", { name: "Tablet frame" });
  const drag = (type, x) => frame.dispatchEvent(type, { pointerId: 1, pointerType: "touch", button: type === "pointermove" ? -1 : 0, clientX: x, bubbles: true });
  await page.evaluate(() => (Element.prototype.setPointerCapture = () => {})); // there is no real finger to follow
  await drag("pointerdown", 200);
  await drag("pointermove", 200 + 35.8);
  await drag("pointerup", 200 + 35.8);
  expect(await focusOf(frame)).toBe(60);

  await page.getByRole("button", { name: "Generate" }).tap();
  await expect(page.getByRole("status")).toContainText("Done", { timeout: 30_000 });
  await context.close();
  expect(await editor.ended).toBe(0);

  const again = await browser.newPage();
  await open(again);
  await again.getByRole("button", { name: "Generate" }).click();
  await expect(again.getByRole("status")).toHaveText("public/sequence/ already exists. Nothing was changed.");
  await again.getByRole("button", { name: "Replace" }).click();
  await expect(again.getByRole("status")).toContainText("Done", { timeout: 30_000 });
  editor.child.kill("SIGINT");
  if (process.platform !== "win32") expect(await editor.ended).toBe(0);
  await expect(again.getByRole("status")).toHaveText("The editor is no longer running. Run the command again to go on.");
  await expect(again.getByRole("button", { name: "Generate" })).toBeDisabled();
  await again.close();
});

test("everything fits in the window of a computer, without scrolling", async ({ page }) => {
  await open(page);
  const overflow = () => page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth]);
  const fits = async () => {
    for (const [width, height] of [[1920, 960], [1440, 740], [1280, 640], [1024, 600]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(overflow).toEqual([0, 0]);
      await expect(page.getByRole("button", { name: "Generate" })).toBeInViewport({ ratio: 1 });
    }
  };
  await page.getByLabel("Move while scrolling").check();
  await fits();
  // Also with the longest message, once there are frames and videos.
  await page.getByLabel(/Also save/).check();
  await page.getByRole("button", { name: "Generate" }).click();
  await expect(page.getByRole("status")).toContainText("the two videos are next to clip.mp4", { timeout: 60_000 });
  await fits();
});
