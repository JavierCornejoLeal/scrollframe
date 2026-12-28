// `blockOverscroll` in manifest.json: the page bounce is off only when the manifest asks for it, and only while the
// sequence is on the page. The bounce itself cannot be produced from a test; the style that stops it can be read.
import { expect, test } from "@playwright/test";

const bounce = (page) => page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY);

/** Serves the generated manifest with `blockOverscroll` set to `value`. */
const withOption = (page, value) =>
  page.route("**/sequence/manifest.json", async (route) => {
    const manifest = await (await route.fetch()).json();
    expect(manifest.blockOverscroll).toBe(false);
    await route.fulfill({ json: { ...manifest, blockOverscroll: value } });
  });

test("the generated manifest leaves the page bounce alone", async ({ page }) => {
  await withOption(page, false);
  await page.goto("/plain.html");
  await page.locator("scroll-sequence canvas").waitFor({ state: "attached" });
  expect(await bounce(page)).toBe("auto");
});

for (const reducedMotion of ["no-preference", "reduce"]) {
  test(`turned on, it stops the bounce until the sequence leaves the page (motion: ${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await withOption(page, true);
    await page.goto("/plain.html");
    await expect.poll(() => bounce(page)).toBe("none");
    await page.evaluate(() => document.querySelector("scroll-sequence").remove());
    expect(await bounce(page)).toBe("auto");
  });
}
