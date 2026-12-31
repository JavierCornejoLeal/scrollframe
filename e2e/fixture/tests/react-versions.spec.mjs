// Every version of React that @scrollframe/react accepts: rendered on the server with that version and hydrated in the
// browser with its development build, which reports whatever differs (see hydrate/vite.config.mjs).
import { expect, test } from "@playwright/test";
import { expectCanvasShows, scrollToProgress, trackFrames, waitForAllFrames } from "./helpers.mjs";

for (const [folder, major] of [["react18", "18."], ["hydrate", "19."]]) {
  test(`React ${major}x: server-rendered, hydrated without a warning, scrolled and unmounted`, async ({ page }) => {
    const reported = [];
    page.on("console", (message) => message.type() === "error" && reported.push(message.text())); // React's warnings too
    page.on("pageerror", (error) => reported.push(error.message));
    const frames = trackFrames(page);

    const html = await (await page.goto(`/${folder}/`)).text();
    expect(html).toContain('<img src="/sequence/desktop/poster.webp" alt="Synthetic test pattern with a running frame counter"');
    expect(html).toMatch(/<img [^>]*fetchpriority="high"/i);
    expect(html).toContain("<h1>scrollframe server-rendered</h1>");
    expect(await page.evaluate(() => window.__react)).toMatch(new RegExp(`^${major.replace(".", "\\.")}`));

    await waitForAllFrames(frames, "desktop");
    const later = page.getByText("Drink");
    for (const [progress, opacity] of [[0, "0"], [0.5, "0"], [1, "1"]]) {
      await expectCanvasShows(page, "desktop", await scrollToProgress(page, progress));
      await expect(later).toHaveCSS("opacity", opacity);
    }
    // The server's own image: React throws the HTML away when it cannot hydrate it.
    expect(await page.evaluate(() => document.querySelector("picture img") === window.__serverPoster)).toBe(true);
    await expect(page.locator("picture img")).toHaveAttribute("fetchpriority", "high");

    await page.evaluate(() => window.__root.unmount());
    await expect(page.locator("section")).toHaveCount(0);
    expect(reported).toEqual([]);
  });
}
