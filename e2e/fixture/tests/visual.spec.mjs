// Visual regressions on a phone and a desktop viewport, without platform goldens: the page's own
// screenshot (what the browser actually composited) is decoded in a canvas and compared, pixel by
// pixel, with the source image drawn the way `object-fit: cover` lays it out on that stage.
import { expect, test } from "@playwright/test";
import { expectCanvasShows, scrollToProgress, trackFrames, waitForAllFrames } from "./helpers.mjs";

const HEADING = "scrollframe end-to-end";
const frameSrc = (set, index) => `/sequence/${set}/frame-${String(index).padStart(4, "0")}.webp`;

/** A pixel counts as wrong when one of its channels is this far from the source. */
const WRONG_PIXEL = 64;
/** Room for each browser's own scaling filter; a different image is far beyond it. */
const MAX_MEAN = 8;
const MAX_WRONG_SHARE = 0.02;

/**
 * Decodes a CSS-scale PNG screenshot in the page and compares it with `src` covering the
 * sequence's stage. `stage` is everything visible outside the overlay heading (plus a margin for
 * its shadow); `overlay` is the heading box, where the text must be painted over the image.
 */
async function compareScreenshot(page, png, path) {
  // Fetch outside the page: the poster test deliberately blocks all frame requests.
  const response = await page.request.get(path);
  await expect(response).toBeOK();
  const src = `data:image/webp;base64,${(await response.body()).toString("base64")}`;
  return page.evaluate(
    async ({ png, src, wrongPixel }) => {
      const shot = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const { width, height } = shot;
      const pixels = (draw) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        draw(ctx);
        return ctx.getImageData(0, 0, width, height).data;
      };
      const actual = pixels((ctx) => ctx.drawImage(shot, 0, 0));

      const box = document.querySelector("section canvas").getBoundingClientRect();
      const image = new Image();
      image.src = src;
      await image.decode();
      const scale = Math.max(box.width / image.naturalWidth, box.height / image.naturalHeight);
      const w = image.naturalWidth * scale;
      const h = image.naturalHeight * scale;
      const reference = pixels((ctx) =>
        ctx.drawImage(image, box.left + (box.width - w) / 2, box.top + (box.height - h) / 2, w, h),
      );

      const root = document.documentElement;
      const left = Math.max(0, Math.ceil(box.left));
      const top = Math.max(0, Math.ceil(box.top));
      const right = Math.min(width, root.clientWidth, Math.floor(box.right));
      const bottom = Math.min(height, root.clientHeight, Math.floor(box.bottom));
      const heading = document.querySelector("section h1").getBoundingClientRect();
      const inside = (r, x, y, margin) =>
        x >= r.left - margin && x < r.right + margin && y >= r.top - margin && y < r.bottom + margin;

      const totals = { stage: { sum: 0, wrong: 0, n: 0 }, overlay: { sum: 0, wrong: 0, n: 0 } };
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const bucket = inside(heading, x, y, 0) ? totals.overlay : inside(heading, x, y, 16) ? null : totals.stage;
          if (!bucket) continue;
          const i = (y * width + x) * 4;
          const dr = Math.abs(actual[i] - reference[i]);
          const dg = Math.abs(actual[i + 1] - reference[i + 1]);
          const db = Math.abs(actual[i + 2] - reference[i + 2]);
          bucket.sum += (dr + dg + db) / 3;
          bucket.wrong += Math.max(dr, dg, db) > wrongPixel ? 1 : 0;
          bucket.n++;
        }
      }
      const stats = ({ sum, wrong, n }) => ({ mean: n ? sum / n : NaN, wrongShare: n ? wrong / n : NaN, pixels: n });
      return { stage: stats(totals.stage), overlay: stats(totals.overlay) };
    },
    { png, src, wrongPixel: WRONG_PIXEL },
  );
}

/** The sticky stage fills the viewport, nothing scrolls sideways and the heading sits on top. */
async function expectLayout(page) {
  const heading = page.getByRole("heading", { name: HEADING });
  await expect(heading).toBeInViewport({ ratio: 1 });
  const layout = await page.evaluate(() => {
    const root = document.documentElement;
    const stage = document.querySelector("section canvas").parentElement.getBoundingClientRect();
    const h1 = document.querySelector("section h1").getBoundingClientRect();
    return {
      stageCoversViewport:
        Math.round(stage.left) <= 0 &&
        Math.round(stage.top) === 0 &&
        Math.round(stage.right) >= root.clientWidth &&
        Math.round(stage.bottom) >= root.clientHeight,
      sideways: root.scrollWidth - root.clientWidth,
      headingOnTop:
        document.elementFromPoint(h1.x + h1.width / 2, h1.y + h1.height / 2) === document.querySelector("section h1"),
    };
  });
  expect(layout).toEqual({ stageCoversViewport: true, sideways: 0, headingOnTop: true });
}

/** The screenshot matches `expected` (and not `other`) on the stage, with the heading painted over it. */
async function expectComposited(page, expected, alternative) {
  const png = (await page.screenshot({ scale: "css", animations: "disabled", caret: "hide" })).toString("base64");
  const result = await compareScreenshot(page, png, expected);
  const other = await compareScreenshot(page, png, alternative);
  expect(result.stage.pixels).toBeGreaterThan(0);
  expect(result.stage.mean, "mean difference from the source").toBeLessThan(MAX_MEAN);
  expect(result.stage.wrongShare, "share of clearly wrong pixels").toBeLessThan(MAX_WRONG_SHARE);
  // The comparison can tell images apart: another frame of the same sequence is further away.
  expect(other.stage.mean).toBeGreaterThan(result.stage.mean);
  expect(other.stage.wrongShare).toBeGreaterThan(result.stage.wrongShare);
  // The overlay text is composited over the image, not hidden behind the canvas.
  expect(result.overlay.pixels).toBeGreaterThan(0);
  expect(result.overlay.mean, "heading painted over the image").toBeGreaterThan(result.stage.mean + 5);
}

for (const { name, set, viewport } of [
  { name: "mobile", set: "mobile", viewport: { width: 390, height: 844 } },
  { name: "desktop", set: "desktop", viewport: { width: 1280, height: 720 } },
]) {
  test.describe(`visual: ${name} ${viewport.width}x${viewport.height}`, () => {
    // One CSS pixel per screenshot pixel in every project (Desktop Safari defaults to 2).
    test.use({ viewport, deviceScaleFactor: 1 });

    test("before any frame arrives, the poster is what is on screen", async ({ page }) => {
      const frames = trackFrames(page);
      await page.route("**/sequence/*/frame-*.webp", (route) => route.abort("failed"));
      await page.goto("/");
      const poster = page.locator("section picture img");
      await expect.poll(() => poster.evaluate((img) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
      await poster.evaluate((img) => img.decode());
      const src = await poster.evaluate((img) => new URL(img.currentSrc).pathname);
      expect(src).toBe(`/sequence/${set}/poster.webp`);

      await expectLayout(page);
      await expectComposited(page, src, frameSrc(set, 30));
      expect(frames.loaded.size).toBe(0);
    });

    test("mid-scroll, the frame for the scroll position is what is on screen", async ({ page }) => {
      const frames = trackFrames(page);
      await page.goto("/");
      await waitForAllFrames(frames, set);
      expect(new Set(frames.requests.map((r) => r.set))).toEqual(new Set([set]));
      const index = await scrollToProgress(page, 0.5);
      await expectCanvasShows(page, set, index);

      await expectLayout(page);
      await expectComposited(page, frameSrc(set, index), frameSrc(set, 0));
    });
  });
}
