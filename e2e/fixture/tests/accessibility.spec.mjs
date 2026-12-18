// Accessibility of both fixtures (the React component and the plain HTML <scroll-sequence> page):
// axe-core WCAG 2.x A/AA audits, the poster as the only named image, the decorative canvas kept
// out of the accessibility tree, the overlay heading as real content on top of the stage, and
// prefers-reduced-motion keeping the poster without downloading or painting any frame.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { expectCanvasShows, scrollToProgress, trackFrames, waitForAllFrames } from "./helpers.mjs";

const ALT = "Synthetic test pattern with a running frame counter";
/** WCAG 2.0, 2.1 and 2.2 at levels A and AA: the conformance target (axe has no wcag22a tag). */
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const FIXTURES = [
  { name: "React fixture", path: "/", root: "section", heading: "scrollframe end-to-end" },
  { name: "plain HTML fixture", path: "/plain.html", root: "scroll-sequence", heading: "scrollframe plain HTML" },
];

/** Runs axe with the WCAG A/AA rules and fails listing every violation and its nodes. */
async function expectNoWcagViolations(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    nodes: violation.nodes.map((node) => node.target.join(" ")),
  }));
  expect(summary, "axe WCAG A/AA violations").toEqual([]);
}

/** Whether the canvas has never been painted: every pixel fully transparent. */
function canvasIsBlank(page, root) {
  return page.evaluate((root) => {
    const canvas = document.querySelector(`${root} canvas`);
    if (canvas.width === 0 || canvas.height === 0) return true;
    const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) return false;
    return true;
  }, root);
}

for (const fixture of FIXTURES) {
  const { name, path, root, heading } = fixture;

  test.describe(`accessibility: ${name}`, () => {
    test("has no axe WCAG A/AA violations on load and while scrubbing", async ({ page }) => {
      const frames = trackFrames(page);
      await page.goto(path);
      await waitForAllFrames(frames, "desktop");
      await expectNoWcagViolations(page);

      for (const progress of [0.5, 1]) {
        await expectCanvasShows(page, "desktop", await scrollToProgress(page, progress, root), root);
        await expectNoWcagViolations(page);
      }
    });

    test("the poster is the only named image, the canvas is hidden and the overlay heading is real content", async ({ page }) => {
      const frames = trackFrames(page);
      await page.goto(path);
      await waitForAllFrames(frames, "desktop");
      await expectCanvasShows(page, "desktop", await scrollToProgress(page, 0.5, root), root);

      const sequence = page.locator(root);
      // The poster carries the description; the painted canvas adds no second image.
      await expect(page.getByRole("img")).toHaveCount(1);
      await expect(sequence.getByRole("img", { name: ALT, exact: true })).toHaveCount(1);
      await expect(sequence.locator("picture img")).toHaveAttribute("alt", ALT);

      const canvas = sequence.locator("canvas");
      await expect(canvas).toHaveCount(1);
      await expect(canvas).toHaveAttribute("aria-hidden", "true");
      expect(
        await canvas.evaluate((el) => ({
          tabindex: el.getAttribute("tabindex"),
          role: el.getAttribute("role"),
          label: el.getAttribute("aria-label"),
          fallback: el.textContent,
        })),
      ).toEqual({ tabindex: null, role: null, label: null, fallback: "" });

      // The overlay is a real level-1 heading inside the sequence, the page's only one, on top of the stage.
      const title = sequence.getByRole("heading", { level: 1, name: heading, exact: true });
      await expect(title).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(title).toBeInViewport();
      const onTop = await title.evaluate((h1) => {
        const r = h1.getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === h1;
      });
      expect(onTop).toBe(true);
      // Nothing in the sequence is focusable: it is not a keyboard trap and adds no tab stops.
      expect(
        await sequence.evaluate(
          (el) => el.querySelectorAll("a[href], button, input, select, textarea, [tabindex], [contenteditable]").length,
        ),
      ).toBe(0);
    });
  });

  // sequence.spec.mjs "reduced motion" already pins the React poster load and the absence of frame
  // requests; this adds the plain page, the preference before navigation, the engine's own signals
  // (events, --sf-progress, an unpainted canvas), the pinned poster after scrolling and an axe audit.
  test.describe(`reduced motion: ${name}`, () => {
    test.use({ reducedMotion: "reduce" });

    test("keeps the poster, paints and downloads no frame, before and after scrolling", async ({ page }) => {
      // The preference is active before the page loads, so the engine sees it from its first start().
      expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
      await page.addInitScript(() => {
        window.__sfEvents = [];
        for (const type of ["sf-ready", "sf-progress"]) addEventListener(type, () => window.__sfEvents.push(type));
      });
      const frames = trackFrames(page);
      await page.goto(path);
      expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);

      const sequence = page.locator(root);
      const poster = sequence.getByRole("img", { name: ALT, exact: true });
      await expect.poll(() => poster.evaluate((img) => img.complete && img.naturalWidth)).toBe(960);
      // The canvas exists (the engine was built: for the element, after the manifest loaded) but never starts.
      await expect(sequence.locator("canvas")).toHaveCount(1);
      await page.waitForLoadState("networkidle");

      const staticState = async () => ({
        frameRequests: frames.requests.length,
        frame: await page.evaluate(() => window.__scrollframe.frame),
        events: await page.evaluate(() => window.__sfEvents),
        progressVar: await sequence.evaluate((el) => el.style.getPropertyValue("--sf-progress")),
        canvasBlank: await canvasIsBlank(page, root),
      });
      const expected = { frameRequests: 0, frame: null, events: [], progressVar: "", canvasBlank: true };
      expect(await staticState()).toEqual(expected);
      await expect(poster).toBeVisible();
      await expect(sequence.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible();

      // Halfway through the sequence: the pinned poster stays on screen and nothing animates.
      await sequence.evaluate((el) => {
        const top = el.getBoundingClientRect().top + window.scrollY;
        window.scrollTo(0, Math.round(top + (el.offsetHeight - window.innerHeight) / 2));
      });
      await page.waitForTimeout(1500);
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      expect(await staticState()).toEqual(expected);
      await expect(poster).toBeInViewport();
      await expectNoWcagViolations(page);
    });
  });
}
