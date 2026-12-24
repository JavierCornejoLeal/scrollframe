// Unit tests of the benchmark regression gate: the baseline generator (limits from CI samples), the per-metric
// checks the benchmark specs run against the committed baseline, and the enforcement mode.
//   node --test e2e/scripts/benchmark-baseline.test.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { benchmarkMode, checkBenchmark, metricValue } from "../fixture/tests/baseline.mjs";
import { METRICS, buildBaseline, limitFor, readSamples } from "./benchmark-baseline.mjs";
import { summarize } from "./benchmark-summary.mjs";

const long = (forward, p95) => ({ phases: { forward: { distinctFrames: forward, offTarget: { framesAway: { p95 } } } } });
const sample = (run, forward, p95, browser = "chromium") => ({ attachment: "a.json", browser, run, report: long(forward, p95) });
const TEST_METRICS = {
  "a.json": [
    { path: "phases.forward.distinctFrames", direction: "floor" },
    { path: "phases.forward.offTarget.framesAway.p95", direction: "ceiling" },
  ],
};

describe("limitFor", () => {
  test("floor = floor(min × 0.85)", () => {
    assert.equal(limitFor("floor", [127, 104, 125]), 88); // 88.4
    assert.equal(limitFor("floor", [100]), 85); // exact, no float drift below 85
    assert.equal(limitFor("floor", [20]), 17);
    assert.equal(limitFor("floor", [1]), 0);
  });
  test("ceiling = ceil(max × 1.15)", () => {
    assert.equal(limitFor("ceiling", [4, 11, 5]), 13); // 12.65
    assert.equal(limitFor("ceiling", [100]), 115); // exact, no float drift above 115
    assert.equal(limitFor("ceiling", [232]), 267); // 266.8
    assert.equal(limitFor("ceiling", [0]), 0);
  });
  test("rejects an unknown direction", () => {
    assert.throws(() => limitFor("up", [1]), /unknown direction "up"/);
  });
});

describe("buildBaseline", () => {
  const baseline = buildBaseline([sample("r2", 127, 4), sample("r1", 104, 11), sample("r3", 125, 5)], TEST_METRICS);
  const entry = baseline.entries["a.json"].chromium;

  test("keeps limit, direction, observed range and sample count per metric", () => {
    assert.deepEqual(entry.metrics, {
      "phases.forward.distinctFrames": { direction: "floor", limit: 88, observed: { min: 104, max: 127, n: 3 } },
      "phases.forward.offTarget.framesAway.p95": { direction: "ceiling", limit: 13, observed: { min: 4, max: 11, n: 3 } },
    });
  });
  test("keeps the sample count and the sorted, unique run ids per entry", () => {
    const twice = buildBaseline([sample("r2", 120, 4), sample("r1", 110, 5), sample("r2", 115, 6)], TEST_METRICS);
    assert.equal(twice.entries["a.json"].chromium.n, 3);
    assert.deepEqual(twice.entries["a.json"].chromium.runs, ["r1", "r2"]);
    assert.equal(entry.n, 3);
    assert.deepEqual(entry.runs, ["r1", "r2", "r3"]);
  });
  test("one entry per attachment and browser", () => {
    const both = buildBaseline([sample("r1", 120, 4), sample("r1", 60, 20, "webkit")], TEST_METRICS);
    assert.deepEqual(Object.keys(both.entries["a.json"]).sort(), ["chromium", "webkit"]);
    assert.equal(both.entries["a.json"].webkit.metrics["phases.forward.distinctFrames"].limit, 51);
  });
  test("skips a metric missing from any sample and attachments without a metric list", () => {
    const partial = buildBaseline(
      [sample("r1", 120, 4), { attachment: "a.json", browser: "chromium", run: "r2", report: long(110, undefined) },
        { attachment: "other.json", browser: "chromium", run: "r1", report: { x: 1 } }],
      TEST_METRICS,
    );
    assert.deepEqual(Object.keys(partial.entries), ["a.json"]);
    assert.deepEqual(Object.keys(partial.entries["a.json"].chromium.metrics), ["phases.forward.distinctFrames"]);
    assert.deepEqual(partial.skipped, [{ attachment: "a.json", browser: "chromium", metric: "phases.forward.offTarget.framesAway.p95", present: 1, n: 2 }]);
  });
  test("ignores reports of a core served through SCROLLFRAME_CORE_FILE", () => {
    const abba = { ...sample("r9", 70, 18), report: { ...long(70, 18), core: { source: "SCROLLFRAME_CORE_FILE" } } };
    const mixed = buildBaseline([sample("r1", 120, 4), abba], TEST_METRICS);
    assert.equal(mixed.entries["a.json"].chromium.n, 1);
    assert.deepEqual(mixed.entries["a.json"].chromium.runs, ["r1"]);
  });
  test("every documented metric names a direction", () => {
    for (const list of Object.values(METRICS)) for (const m of list) assert.match(m.direction, /^(floor|ceiling)$/, m.path);
  });
});

describe("readSamples", () => {
  const dir = mkdtempSync(join(tmpdir(), "sf-baseline-test-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  test("reads JSON files recursively, taking the run from the file or its first directory", () => {
    mkdirSync(join(dir, "123", "nested"), { recursive: true });
    writeFileSync(join(dir, "flat.json"), JSON.stringify({ ...sample("r7", 1, 1) }));
    writeFileSync(join(dir, "123", "nested", "x.json"), JSON.stringify({ attachment: "a.json", browser: "chromium", report: long(2, 2), checks: [] }));
    writeFileSync(join(dir, "notes.txt"), "not a report");
    const samples = readSamples([dir]).sort((a, b) => a.run.localeCompare(b.run));
    assert.deepEqual(samples.map((s) => [s.run, s.report.phases.forward.distinctFrames]), [["123", 2], ["r7", 1]]);
  });
});

describe("checkBenchmark", () => {
  const baseline = buildBaseline([sample("r1", 104, 11), sample("r2", 127, 4)], TEST_METRICS); // floor 88, ceiling 13
  const check = (report, browser = "chromium", attachment = "a.json") => checkBenchmark({ baseline, attachment, browser, report });

  test("passes at the limit in both directions", () => {
    assert.deepEqual(check(long(88, 13)), [
      { metric: "phases.forward.distinctFrames", value: 88, limit: 88, direction: "floor", observed: { min: 104, max: 127, n: 2 }, ok: true },
      { metric: "phases.forward.offTarget.framesAway.p95", value: 13, limit: 13, direction: "ceiling", observed: { min: 4, max: 11, n: 2 }, ok: true },
    ]);
  });
  test("fails just past the limit in both directions", () => {
    assert.deepEqual(check(long(87, 13.1)).map((c) => [c.metric, c.value, c.ok]), [
      ["phases.forward.distinctFrames", 87, false],
      ["phases.forward.offTarget.framesAway.p95", 13.1, false],
    ]);
  });
  test("a metric the baseline lists but the report lacks fails with value null", () => {
    const [, p95] = check({ phases: { forward: { distinctFrames: 100, offTarget: null } } });
    assert.deepEqual(p95, { metric: "phases.forward.offTarget.framesAway.p95", value: null, limit: 13, direction: "ceiling", observed: { min: 4, max: 11, n: 2 }, ok: false });
  });
  test("metrics the baseline does not list are not checked", () => {
    const onlyFloor = buildBaseline([sample("r1", 100, undefined)], TEST_METRICS);
    assert.deepEqual(checkBenchmark({ baseline: onlyFloor, attachment: "a.json", browser: "chromium", report: long(90, undefined) }).map((c) => c.metric), ["phases.forward.distinctFrames"]);
  });
  test("an unknown browser or attachment has no checks", () => {
    assert.deepEqual(check(long(0, 99), "webkit"), []);
    assert.deepEqual(check(long(0, 99), "chromium", "other.json"), []);
  });
  test("reads the committed baseline when none is given", () => {
    const committed = JSON.parse(readFileSync(new URL("../fixture/benchmark-baseline.json", import.meta.url), "utf8"));
    const entry = committed.entries["performance-long-slow.json"].chromium.metrics;
    const report = { phases: { forward: { distinctFrames: entry["phases.forward.distinctFrames"].limit - 1 } } };
    const checks = checkBenchmark({ attachment: "performance-long-slow.json", browser: "chromium", report });
    assert.equal(checks.find((c) => c.metric === "phases.forward.distinctFrames").ok, false);
  });
});

describe("metricValue", () => {
  test("follows a dotted path to a finite number, null otherwise", () => {
    assert.equal(metricValue({ a: { b: 3 } }, "a.b"), 3);
    assert.equal(metricValue({ a: null }, "a.b"), null);
    assert.equal(metricValue({ a: { b: "3" } }, "a.b"), null);
    assert.equal(metricValue({}, "a.b"), null);
  });
});

describe("summarize", () => {
  test("one Markdown row per check with its limit, observed range and result", () => {
    const baseline = buildBaseline([sample("r1", 104, 11)], TEST_METRICS);
    const checks = checkBenchmark({ baseline, attachment: "a.json", browser: "chromium", report: long(80, 13) });
    const text = summarize([{ name: "a-chromium.json", attachment: "a.json", browser: "chromium", mode: "enforce", report: long(80, 13), checks }]);
    assert.match(text, /1 reports, 1 with checks outside the baseline/);
    assert.match(text, /\| phases\.forward\.distinctFrames \| 80 \| ≥ 88 \| 104\.\.104 \(n=1\) \| \*\*FAIL\*\* \|/);
    assert.match(text, /\| phases\.forward\.offTarget\.framesAway\.p95 \| 13 \| ≤ 13 \| 11\.\.11 \(n=1\) \| ok \|/);
  });
  test("says so when no results were written", () => {
    assert.match(summarize([]), /No benchmark results were written/);
  });
});

describe("benchmarkMode", () => {
  test("enforces by default for the installed core", () => {
    assert.equal(benchmarkMode({}), "enforce");
  });
  test("only reports when SCROLLFRAME_CORE_FILE serves another core", () => {
    assert.equal(benchmarkMode({ SCROLLFRAME_CORE_FILE: "/tmp/old/index.js" }), "report");
  });
  test("SCROLLFRAME_BASELINE overrides both", () => {
    assert.equal(benchmarkMode({ SCROLLFRAME_CORE_FILE: "/tmp/old/index.js", SCROLLFRAME_BASELINE: "enforce" }), "enforce");
    assert.equal(benchmarkMode({ SCROLLFRAME_BASELINE: "report" }), "report");
  });
  test("rejects any other SCROLLFRAME_BASELINE value", () => {
    assert.throws(() => benchmarkMode({ SCROLLFRAME_BASELINE: "off" }), /SCROLLFRAME_BASELINE must be "enforce" or "report", got "off"/);
  });
});
