// Unit tests of the benchmark regression gate: the baseline generator (limits from CI samples), the per-metric
// checks the benchmark specs run against the committed baseline, what they write, and the enforcement mode.
//   node --test e2e/scripts/benchmark-baseline.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, test } from "node:test";
import { benchmarkMode, checkBenchmark, loadBaseline, metricValue, recordBenchmark } from "../fixture/tests/baseline.mjs";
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
  test("floor = min(floor(min × 0.85), min − 2)", () => {
    assert.equal(limitFor("floor", [127, 104, 125]), 88); // 88.4, proportional margin is wider
    assert.equal(limitFor("floor", [100]), 85); // exact, no float drift below 85
    assert.equal(limitFor("floor", [20]), 17);
    assert.equal(limitFor("floor", [13]), 11); // 11.05 and 11 agree
    assert.equal(limitFor("floor", [5]), 3); // 4.25, the absolute margin of 2 is wider
    assert.equal(limitFor("floor", [1]), -1);
  });
  test("ceiling = max(ceil(max × 1.15), max + 2)", () => {
    assert.equal(limitFor("ceiling", [4, 11, 5]), 13); // 12.65 and 13 agree
    assert.equal(limitFor("ceiling", [100]), 115); // exact, no float drift above 115
    assert.equal(limitFor("ceiling", [232]), 267); // 266.8, proportional margin is wider
    assert.equal(limitFor("ceiling", [6]), 8); // 6.9, the absolute margin of 2 is wider
    assert.equal(limitFor("ceiling", [0]), 2);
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
  test("a metric missing from some samples takes its limit from the samples that have it", () => {
    const partial = buildBaseline(
      [sample("r1", 120, 4), { attachment: "a.json", browser: "chromium", run: "r2", report: long(110, undefined) },
        { attachment: "other.json", browser: "chromium", run: "r1", report: { x: 1 } }],
      TEST_METRICS,
    );
    assert.deepEqual(Object.keys(partial.entries), ["a.json"]);
    assert.equal(partial.entries["a.json"].chromium.n, 2);
    assert.deepEqual(partial.entries["a.json"].chromium.metrics, {
      "phases.forward.distinctFrames": { direction: "floor", limit: 93, observed: { min: 110, max: 120, n: 2 } },
      "phases.forward.offTarget.framesAway.p95": { direction: "ceiling", limit: 6, observed: { min: 4, max: 4, n: 1 } },
    });
    assert.deepEqual(partial.partial, [{ attachment: "a.json", browser: "chromium", metric: "phases.forward.offTarget.framesAway.p95", present: 1, n: 2 }]);
    assert.deepEqual(partial.missing, []);
  });
  test("a metric missing from every sample of an entry is reported as missing and gets no limit", () => {
    const none = buildBaseline([sample("r1", 120, undefined), sample("r2", 110, undefined)], TEST_METRICS);
    assert.deepEqual(Object.keys(none.entries["a.json"].chromium.metrics), ["phases.forward.distinctFrames"]);
    assert.deepEqual(none.missing, [{ attachment: "a.json", browser: "chromium", metric: "phases.forward.offTarget.framesAway.p95", n: 2 }]);
    assert.deepEqual(none.partial, []);
  });
  test("skips retry attempts, report-mode results and results whose own checks failed, and counts them", () => {
    const ok = [{ metric: "phases.forward.distinctFrames", ok: true }];
    const bad = [{ metric: "phases.forward.distinctFrames", ok: false }];
    const built = buildBaseline(
      [
        sample("r1", 120, 4), // raw CI report: no mode, no checks, no retry
        { ...sample("r2", 110, 5), mode: "enforce", retry: 0, checks: ok },
        { ...sample("r3", 10, 90), mode: "enforce", retry: 1, checks: ok },
        { ...sample("r4", 11, 91), mode: "report", retry: 0, checks: ok },
        { ...sample("r5", 12, 92), mode: "enforce", retry: 0, checks: bad },
        { ...sample("r6", 13, 93), report: { ...long(13, 93), core: { source: "SCROLLFRAME_CORE_FILE" } } },
      ],
      TEST_METRICS,
    );
    assert.deepEqual(built.ignored, { retry: 1, report: 1, failed: 1, core: 1 });
    assert.equal(built.entries["a.json"].chromium.n, 2);
    assert.deepEqual(built.entries["a.json"].chromium.runs, ["r1", "r2"]);
    assert.deepEqual(built.entries["a.json"].chromium.metrics["phases.forward.distinctFrames"].observed, { min: 110, max: 120, n: 2 });
  });
  test("ignores reports of a core served through SCROLLFRAME_CORE_FILE", () => {
    const abba = { ...sample("r9", 70, 18), report: { ...long(70, 18), core: { source: "SCROLLFRAME_CORE_FILE" } } };
    const mixed = buildBaseline([sample("r1", 120, 4), abba], TEST_METRICS);
    assert.equal(mixed.entries["a.json"].chromium.n, 1);
    assert.equal(mixed.ignored.core, 1);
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
  test("keeps mode, checks and the retry index, from the payload or a -retryN file name", () => {
    const sub = join(dir, "456");
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(sub, "a-chromium-retry2.json"), JSON.stringify({ attachment: "a.json", browser: "chromium", mode: "enforce", report: long(3, 3), checks: [] }));
    writeFileSync(join(sub, "a-firefox.json"), JSON.stringify({ attachment: "a.json", browser: "firefox", mode: "report", retry: 1, report: long(4, 4), checks: [] }));
    const samples = readSamples([dir]).filter((s) => s.run === "456").sort((a, b) => a.browser.localeCompare(b.browser));
    assert.deepEqual(samples.map((s) => [s.browser, s.run, s.mode, s.retry, s.checks]), [["chromium", "456", "enforce", 2, []], ["firefox", "456", "report", 1, []]]);
  });
  test("a raw CI report without mode or checks has retry 0", () => {
    const sub = join(dir, "789");
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(sub, "raw.json"), JSON.stringify(sample("r8", 5, 5)));
    const [raw] = readSamples([sub]);
    assert.deepEqual([raw.run, raw.mode, raw.checks, raw.retry], ["r8", undefined, undefined, 0]);
  });
});

describe("benchmark-baseline.mjs command", () => {
  const script = fileURLToPath(new URL("./benchmark-baseline.mjs", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "sf-baseline-cli-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const benchmark = (forward, bytes) => ({ changes: { forwardFrames: forward, backwardFrames: 90 }, initial: { requests: 61, ...(bytes !== undefined && { bytes }) } });
  const write = (name, payload) => writeFileSync(join(dir, name), JSON.stringify(payload));
  const run = (out) => spawnSync(process.execPath, [script, dir, "--out", out], { encoding: "utf8" });

  test("exits non-zero without writing when a listed metric is missing from every sample of an entry", () => {
    write("r1.json", { attachment: "performance-benchmark.json", browser: "chromium", run: "r1", report: benchmark(80) });
    write("r2.json", { attachment: "performance-benchmark.json", browser: "chromium", run: "r2", report: benchmark(85) });
    const out = join(dir, "missing-out.json");
    const result = run(out);
    assert.equal(result.status, 1);
    assert.equal(result.stderr, "missing performance-benchmark.json chromium initial.bytes: present in none of 2 samples\n");
    assert.equal(result.stdout, "");
    assert.equal(existsSync(out), false);
  });
  test("writes the baseline and says how many results it skipped", () => {
    write("r1.json", { attachment: "performance-benchmark.json", browser: "chromium", run: "r1", report: benchmark(80, 1000) });
    write("r2.json", { attachment: "performance-benchmark.json", browser: "chromium", run: "r2", report: benchmark(85) });
    write("r3-retry1.json", { attachment: "performance-benchmark.json", browser: "chromium", run: "r3", report: benchmark(1, 1) });
    write("r4.json", { attachment: "performance-benchmark.json", browser: "chromium", run: "r4", mode: "report", checks: [], report: benchmark(2, 2) });
    write("r5.json", { attachment: "performance-benchmark.json", browser: "chromium", run: "r5", mode: "enforce", checks: [{ ok: false }], report: benchmark(3, 3) });
    const out = join(dir, "out.json");
    const result = run(out);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "partial performance-benchmark.json chromium initial.bytes: present in 1 of 2 samples, limit from those\n");
    assert.equal(result.stdout, `${out}: 1 entries from 2 samples; skipped 1 retry attempts, 1 report-only results, 1 with failed checks, 0 from another core\n`);
    const written = JSON.parse(readFileSync(out, "utf8"));
    assert.deepEqual(written.rule, { floor: "min(floor(min × 0.85), min − 2)", ceiling: "max(ceil(max × 1.15), max + 2)" });
    assert.deepEqual(written.entries["performance-benchmark.json"].chromium.metrics["changes.forwardFrames"], { direction: "floor", limit: 68, observed: { min: 80, max: 85, n: 2 } });
    assert.deepEqual(written.entries["performance-benchmark.json"].chromium.metrics["initial.bytes"], { direction: "ceiling", limit: 1150, observed: { min: 1000, max: 1000, n: 1 } });
  });
});

describe("recordBenchmark", () => {
  const dir = mkdtempSync(join(tmpdir(), "sf-record-test-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const baselineFile = join(dir, "baseline.json");
  writeFileSync(baselineFile, JSON.stringify(buildBaseline([sample("r1", 104, 11), sample("r2", 127, 4)], TEST_METRICS))); // floor 88, ceiling 13
  const baseline = loadBaseline(baselineFile);
  const results = join(dir, "results");
  const record = (testInfo, report, env = {}) =>
    recordBenchmark({ testInfo, attachment: "a.json", browser: "chromium", report, baseline, env: { SCROLLFRAME_BENCHMARK_RESULTS: results, ...env } });
  const read = (file) => JSON.parse(readFileSync(file, "utf8"));

  test("writes attachment, browser, mode, retry, report and checks to <attachment>-<browser>.json", () => {
    const gate = record({ repeatEachIndex: 0, retry: 0 }, long(100, 5));
    assert.equal(gate.file, join(results, "a-chromium.json"));
    assert.deepEqual(gate.failed, []);
    assert.equal(gate.enforced, true);
    assert.equal(gate.message, "benchmark regression in a.json (chromium) against e2e/fixture/benchmark-baseline.json: none");
    assert.deepEqual(read(gate.file), { attachment: "a.json", browser: "chromium", mode: "enforce", retry: 0, report: long(100, 5), checks: gate.checks });
    assert.deepEqual(gate.checks.map((c) => [c.metric, c.value, c.limit, c.ok]), [["phases.forward.distinctFrames", 100, 88, true], ["phases.forward.offTarget.framesAway.p95", 5, 13, true]]);
  });
  test("suffixes repetitions and retries, records the retry index and names every failed check", () => {
    const gate = record({ repeatEachIndex: 2, retry: 1 }, long(87, undefined));
    assert.equal(gate.file, join(results, "a-chromium-repeat2-retry1.json"));
    assert.equal(read(gate.file).retry, 1);
    assert.deepEqual(gate.failed.map((c) => c.metric), ["phases.forward.distinctFrames", "phases.forward.offTarget.framesAway.p95"]);
    assert.equal(gate.message, "benchmark regression in a.json (chromium) against e2e/fixture/benchmark-baseline.json: phases.forward.distinctFrames 87 < floor 88, phases.forward.offTarget.framesAway.p95 missing > ceiling 13");
  });
  test("report mode writes the checks without enforcing them", () => {
    const gate = record({ repeatEachIndex: 1, retry: 0 }, long(70, 20), { SCROLLFRAME_CORE_FILE: "/tmp/old/index.js" });
    assert.equal(gate.file, join(results, "a-chromium-repeat1.json"));
    assert.equal(gate.enforced, false);
    assert.equal(gate.failed.length, 2);
    assert.equal(read(gate.file).mode, "report");
  });
  test("the generator skips the retry, report-mode and failed results it wrote", () => {
    assert.deepEqual(readdirSync(results).sort(), ["a-chromium-repeat1.json", "a-chromium-repeat2-retry1.json", "a-chromium.json"]);
    const built = buildBaseline(readSamples([results]), TEST_METRICS);
    assert.deepEqual(built.ignored, { retry: 1, report: 1, failed: 0, core: 0 });
    assert.equal(built.entries["a.json"].chromium.n, 1);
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

describe("committed baseline", () => {
  const committed = loadBaseline();
  const setPath = (report, path, value) => {
    const keys = path.split(".");
    let node = report;
    for (const key of keys.slice(0, -1)) node = node[key] ??= {};
    node[keys.at(-1)] = value;
    return report;
  };
  const each = () =>
    Object.entries(committed.entries).flatMap(([attachment, browsers]) => Object.entries(browsers).map(([browser, entry]) => ({ attachment, browser, entry })));

  test("every entry lists every METRICS metric of its attachment with its direction", () => {
    assert.ok(each().length > 0);
    for (const { attachment, browser, entry } of each()) {
      assert.ok(METRICS[attachment], attachment);
      assert.deepEqual(
        Object.entries(entry.metrics).map(([path, m]) => ({ path, direction: m.direction })),
        METRICS[attachment],
        `${attachment} ${browser}`,
      );
    }
  });
  test("every limit follows the rule from its observed range", () => {
    for (const { attachment, browser, entry } of each()) {
      for (const [path, { direction, limit, observed }] of Object.entries(entry.metrics)) {
        assert.equal(limit, limitFor(direction, [observed.min, observed.max]), `${attachment} ${browser} ${path}`);
        assert.ok(observed.n >= 1 && observed.n <= entry.n, `${attachment} ${browser} ${path}`);
      }
    }
  });
  test("the observed extremes pass their own limits", () => {
    for (const { attachment, browser, entry } of each()) {
      for (const end of ["min", "max"]) {
        const report = {};
        for (const [path, { observed }] of Object.entries(entry.metrics)) setPath(report, path, observed[end]);
        const failed = checkBenchmark({ attachment, browser, report, baseline: committed }).filter((c) => !c.ok);
        assert.deepEqual(failed, [], `${attachment} ${browser} ${end}`);
      }
    }
  });
  test("a 0.5.4-like slow Chromium report fails on forward frames and both p95", () => {
    const entry = committed.entries["performance-long-slow.json"].chromium;
    const report = {};
    for (const [path, { direction, observed }] of Object.entries(entry.metrics)) setPath(report, path, direction === "floor" ? observed.max : observed.min);
    setPath(report, "phases.forward.distinctFrames", 75);
    setPath(report, "phases.forward.offTarget.framesAway.p95", 19);
    setPath(report, "phases.reverse.offTarget.framesAway.p95", 14);
    const failed = checkBenchmark({ attachment: "performance-long-slow.json", browser: "chromium", report, baseline: committed }).filter((c) => !c.ok);
    assert.deepEqual(failed.map((c) => [c.metric, c.value]), [
      ["phases.forward.distinctFrames", 75],
      ["phases.forward.offTarget.framesAway.p95", 19],
      ["phases.reverse.offTarget.framesAway.p95", 14],
    ]);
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
  test("an empty SCROLLFRAME_BASELINE counts as unset", () => {
    assert.equal(benchmarkMode({ SCROLLFRAME_BASELINE: "" }), "enforce");
    assert.equal(benchmarkMode({ SCROLLFRAME_BASELINE: "", SCROLLFRAME_CORE_FILE: "/tmp/old/index.js" }), "report");
  });
  test("SCROLLFRAME_BASELINE overrides both", () => {
    assert.equal(benchmarkMode({ SCROLLFRAME_CORE_FILE: "/tmp/old/index.js", SCROLLFRAME_BASELINE: "enforce" }), "enforce");
    assert.equal(benchmarkMode({ SCROLLFRAME_BASELINE: "report" }), "report");
  });
  test("rejects any other SCROLLFRAME_BASELINE value", () => {
    assert.throws(() => benchmarkMode({ SCROLLFRAME_BASELINE: "off" }), /SCROLLFRAME_BASELINE must be "enforce" or "report", got "off"/);
  });
});
