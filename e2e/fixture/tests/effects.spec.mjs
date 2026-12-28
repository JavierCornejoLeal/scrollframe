// How texts come and go (sf-effect), with real layout: jsdom has none. Plain HTML page, and the React prop.
import { expect, test } from "@playwright/test";

const EFFECTS = ["scroll", "rise", "fade", "slide", "zoom", "blur", "words", "reveal"];
const MIDDLE = "scroll-sequence p[sf-from='30%']"; // 30% to 60%

const scrollTo = async (page, progress) => {
  await page.evaluate((p) => {
    const { top, height } = document.querySelector("scroll-sequence, main > section").getBoundingClientRect();
    window.scrollTo(0, scrollY + top + (height - innerHeight) * p);
  }, progress);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
};

/** What an effect may change, as the browser computes it. */
const look = (page, selector = MIDDLE) =>
  page.locator(selector).evaluate((el) => {
    const { opacity, translate, scale, filter, clipPath, maskImage, transform } = getComputedStyle(el);
    return { opacity: Number(opacity), translate, scale, filter, clipPath, maskImage, transform };
  });

const REST = { opacity: 1, translate: "none", scale: "none", filter: "none", clipPath: "none", maskImage: "none", transform: "none" };

async function open(page, effect, text = "Let it settle down now") {
  await page.goto("/captions.html");
  await page.locator("scroll-sequence canvas").waitFor({ state: "attached" });
  await page.evaluate(
    ([name, content, selector]) => {
      document.querySelector("scroll-sequence").setAttribute("sf-effect", name);
      const el = document.querySelector(selector);
      el.innerHTML = content;
      el.style.cssText = "margin:0;padding:40vh 0 0;width:100%;box-sizing:border-box;text-align:center;font-size:60px";
    },
    [effect, text, MIDDLE],
  );
}

for (const effect of EFFECTS) {
  test(`${effect}: hidden, coming, in place, leaving, hidden, and back`, async ({ page }) => {
    await open(page, effect);
    // The middle of the time each spends in place on this page.
    const still = effect === "scroll" ? 0.49 : 0.458;
    for (const [progress, expected] of [
      [0.2, "hidden"],
      [0.33, "moving"],
      [still, "rest"],
      [0.58, "moving"],
      [0.7, "hidden"],
      [still, "rest"],
      [0.33, "moving"],
      [0.2, "hidden"],
    ]) {
      await scrollTo(page, progress);
      const now = await look(page);
      const message = `${effect} at ${progress}: ${JSON.stringify(now)}`;
      if (expected === "hidden") expect(now.opacity, message).toBe(0);
      else if (expected === "rest") expect(now, message).toEqual(REST);
      else {
        expect(now.opacity, message).toBeGreaterThan(0);
        expect(now, message).not.toEqual(REST);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll").toBe(true);
    }
  });
}

test("scroll moves the text exactly with the page", async ({ page }) => {
  await open(page, "scroll");
  await scrollTo(page, 0.31);
  const top = () => page.locator(MIDDLE).evaluate((el) => el.getBoundingClientRect().top);
  const before = await top();
  await page.evaluate(() => window.scrollBy(0, 60));
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(Math.abs(before - (await top()) - 60)).toBeLessThanOrEqual(1);
});

test("words shows the first words before the last, across lines and markup, without touching the HTML", async ({ page }) => {
  const html = "Let <b>it settle</b> and wait until every bubble has gone up to the top";
  await open(page, "words", html);
  // Paints the words black on white, to read from a picture which ones can be seen.
  await page.addStyleTag({ content: "body,[data-sf-stage]{background:#fff}[data-sf-stage]>*{display:none!important}p{color:#000}" });
  const inkAt = async (word) => {
    const box = await page.locator(MIDDLE).evaluate((el, wanted) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const at = walker.currentNode.data.indexOf(wanted);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(walker.currentNode, at);
        range.setEnd(walker.currentNode, at + wanted.length);
        const { x, y, width, height } = range.getBoundingClientRect();
        return { x, y, width, height };
      }
    }, word);
    const shot = (await page.screenshot({ clip: box })).toString("base64");
    return page.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
      let darkest = 255;
      for (let i = 0; i < pixels.length; i += 4) darkest = Math.min(darkest, pixels[i]);
      return darkest;
    }, shot);
  };
  await scrollTo(page, 0.36);
  expect(await inkAt("Let")).toBeLessThan(60);
  expect(await inkAt("top")).toBeGreaterThan(200);
  await scrollTo(page, 0.46);
  expect(await inkAt("top")).toBeLessThan(60);
  expect(await page.locator(MIDDLE).evaluate((el) => el.innerHTML)).toBe(html);
});

test("a text centred by the page's own CSS stays centred", async ({ page }) => {
  for (const css of ["transform:translate(-50%,-50%)", "translate:-50% -50%"]) {
    await page.goto("/captions.html");
    await page.addStyleTag({ content: `${MIDDLE}{margin:0;left:50%;top:50vh;width:max-content;${css}}` });
    await page.evaluate(() => document.querySelector("scroll-sequence").setAttribute("sf-effect", "rise"));
    const centre = () =>
      page.locator(MIDDLE).evaluate((el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return [(left + right) / 2 - document.documentElement.clientWidth / 2, (top + bottom) / 2 - innerHeight / 2].map(Math.round);
      });
    await scrollTo(page, 0.46);
    const [, rest] = await centre();
    await scrollTo(page, 0.32);
    const [x, y] = await centre();
    expect(Math.abs(x), css).toBeLessThanOrEqual(10);
    expect(y, css).toBeGreaterThan(rest);
  }
});

test("React: the sequence's sf-effect reaches its texts", async ({ page }) => {
  await page.goto("/?captions=blur");
  await expect(page.locator("main > section")).toHaveAttribute("sf-effect", "blur");
  await scrollTo(page, 0.33);
  expect((await look(page, "p[sf-from='30%']")).filter).toContain("blur");
});
