// Long-sequence benchmark on a phone over a slow link, in every browser project: 390x844 at DPR 2 with touch, and
// the test's own HTTP server holds every response 100 ms before its first byte and paces all bodies through one
// shared 5 Mbps token bucket (server-side, so it applies in Chromium, Firefox and WebKit alike; CDP throttling is
// Chromium-only). Same harness, report and assertions as performance-long.spec.mjs (see long-sequence.mjs); times
// are reported, not asserted.
import { test } from "@playwright/test";
import { MOBILE, SLOW_LINK, runLongSequence } from "./long-sequence.mjs";

test.use(MOBILE);

test("a two-minute sequence on a 100 ms / 5 Mbps mobile link stays correct and bounded through sweeps and jumps", async ({ page, browserName }, testInfo) => {
  await runLongSequence({
    page, browserName, testInfo, attachment: "performance-long-slow.json", profile: { name: "mobile", ...MOBILE }, link: SLOW_LINK,
  });
});
