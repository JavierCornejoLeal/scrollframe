// Texts tied to a stretch of the scroll (sf-from / sf-to), in the React page and in the plain HTML page.
import { expect, test } from "@playwright/test";

const PAGES = [
  { name: "react", url: "/?captions", root: "main > section" },
  { name: "plain", url: "/captions.html", root: "scroll-sequence" },
];
const TEXTS = ["Pour", "Wait", "Drink menu"];

/** Scrolls to `progress` of the sequence. */
const scrollTo = (page, root, progress) =>
  page.evaluate(
    ([selector, p]) => {
      const { top, height } = document.querySelector(selector).getBoundingClientRect();
      window.scrollTo(0, scrollY + top + (height - innerHeight) * p);
    },
    [root, progress],
  );

const opacities = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("[sf-from], [sf-to]")].map((el) => Math.ceil(Number(getComputedStyle(el).opacity))),
  );

for (const { name, url, root } of PAGES) {
  test.describe(`captions on the ${name} page`, () => {
    test("each text is shown only in its stretch, forwards and backwards", async ({ page }) => {
      await page.goto(url);
      for (const [progress, expected] of [
        [0, [1, 0, 0]],
        [0.15, [1, 0, 0]],
        [0.29, [1, 0, 0]],
        [0.31, [0, 1, 0]],
        [0.45, [0, 1, 0]],
        [0.65, [0, 0, 0]],
        [1, [0, 0, 1]],
        [0.45, [0, 1, 0]],
        [0, [1, 0, 0]],
      ]) {
        await scrollTo(page, root, progress);
        await expect.poll(() => opacities(page), { message: `at ${progress}` }).toEqual(expected);
      }
    });

    test("with reduced motion the texts still change with the scroll, without fading", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(url);
      await expect.poll(() => opacities(page)).toEqual([1, 0, 0]);
      await scrollTo(page, root, 0.31);
      await expect.poll(() => opacities(page)).toEqual([0, 1, 0]);
      await scrollTo(page, root, 1);
      await expect.poll(() => opacities(page)).toEqual([0, 0, 1]);
    });

    test("a link in a hidden text shows it on focus, and a hidden text takes no clicks", async ({ page }) => {
      await page.goto(url);
      await expect.poll(() => opacities(page)).toEqual([1, 0, 0]);
      const last = page.locator("[sf-from='.7']");
      await expect(last).toHaveCSS("pointer-events", "none");
      await page.getByRole("link", { name: "menu" }).evaluate((link) => link.focus({ preventScroll: true }));
      await expect(last).toHaveCSS("opacity", "1");
      await page.evaluate(() => document.activeElement.blur());
      await expect(last).toHaveCSS("opacity", "0");
    });
  });
}

test("before the script runs, later texts do not flash over the first one", async ({ page }) => {
  let release;
  const released = new Promise((resolve) => (release = resolve));
  await page.route("**/vendor/index.global.js", async (route) => {
    await released;
    await route.continue();
  });
  // Not "domcontentloaded": deferred scripts run before it, so it would wait for the held script.
  await page.goto("/captions.html", { waitUntil: "commit" });
  await page.locator("scroll-sequence p").last().waitFor({ state: "attached" });
  await expect.poll(() => opacities(page)).toEqual([1, 0, 0]);
  release();
});

test("without JavaScript no text is hidden", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/captions.html");
  for (const text of TEXTS) await expect(page.getByText(text, { exact: true })).toHaveCSS("opacity", "1");
  await context.close();
});
