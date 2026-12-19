// Long-sequence benchmark at loopback speed on a desktop viewport, in every browser project. The harness, its
// measurements and its assertions live in long-sequence.mjs; performance-slow.spec.mjs runs the same benchmark on a
// throttled mobile link.
import { test } from "@playwright/test";
import { DESKTOP, runLongSequence } from "./long-sequence.mjs";

test.use(DESKTOP);

test("a two-minute sequence (1200 frames, 640x360) stays correct and bounded through sweeps and jumps", async ({ page, browserName }, testInfo) => {
  await runLongSequence({ page, browserName, testInfo, attachment: "performance-long.json", profile: { name: "desktop", ...DESKTOP } });
});
