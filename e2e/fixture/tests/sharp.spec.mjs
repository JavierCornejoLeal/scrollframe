// A lighter set while the scroll moves, and the frame on screen in full quality once it stops.
// The fixture is made with --widths, which has no such pair: here its manifest says that the "tablet"
// frames are the lighter copy of the "desktop" ones, and the connection is reported as slow.
import { expect, test } from "@playwright/test";
import { expectCanvasShows, scrollToProgress, trackFrames, waitForAllFrames } from "./helpers.mjs";

const ROOT = "scroll-sequence";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "connection", { configurable: true, value: { effectiveType: "3g" } });
    // The width of the canvas at each picture drawn on it.
    window.__widths = [];
    const { drawImage } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.drawImage = function (...args) {
      if (this.canvas.isConnected) window.__widths.push(this.canvas.width);
      return drawImage.apply(this, args);
    };
  });
  await page.route("**/sequence/manifest.json", async (route) => {
    const response = await route.fetch();
    const manifest = await response.json();
    const [mobile, tablet, desktop] = manifest.sets;
    await route.fulfill({
      response,
      json: {
        ...manifest,
        // maxAspectRatio: sets are picked by the pixels of the screen. Nothing is this narrow.
        sets: [{ ...mobile, maxAspectRatio: 0.1 }, desktop],
        lightSets: [{ name: "desktop-light", dir: "tablet", width: tablet.width, height: tablet.height, base: "desktop" }],
      },
    });
  });
});

test("shows the full frame once the scroll stops, and goes back to the lighter ones when it moves", async ({ page }) => {
  const frames = trackFrames(page);
  const canvas = page.locator(`${ROOT} canvas`);
  const width = () => canvas.evaluate((el) => el.width);
  const wide = () => frames.requests.filter((frame) => frame.set === "desktop").map((frame) => frame.index);

  await page.goto("/plain.html");
  await waitForAllFrames(frames, "tablet");
  await expect.poll(width).toBe(960);
  expect(wide()).toEqual([0]);

  const index = await scrollToProgress(page, 0.5, ROOT);
  await expect.poll(width).toBe(960);
  await page.waitForTimeout(500);
  // One picture for the whole stop, and none of the frames it went past.
  expect(wide()).toEqual([0, index]);
  await expect(canvas).toHaveJSProperty("height", 540);
  await expectCanvasShows(page, "desktop", index, ROOT);

  await page.evaluate(() => (window.__widths = []));
  const next = await scrollToProgress(page, 0.75, ROOT);
  await expect.poll(() => page.evaluate(() => window.__widths.at(-1))).toBe(960);
  await expectCanvasShows(page, "desktop", next, ROOT);
  const widths = await page.evaluate(() => window.__widths);
  expect(widths.slice(0, -1).length).toBeGreaterThan(0);
  expect(new Set(widths.slice(0, -1))).toEqual(new Set([640]));
});
