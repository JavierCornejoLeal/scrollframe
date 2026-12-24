#!/usr/bin/env node
// Generates the benchmark regression baseline (e2e/fixture/benchmark-baseline.json) from benchmark reports.
//
//   node e2e/scripts/benchmark-baseline.mjs <dir>... [--out <file>]
//
// Every *.json file under each <dir> (recursively) shaped { attachment, browser, run?, report } is one sample: the
// files the benchmark specs write to benchmark-results/ (the `benchmark-results` CI artifact). A sample without
// `run` takes the name of its first directory under <dir>, so download each CI run into <dir>/<run id>/. Reports of
// a core served through SCROLLFRAME_CORE_FILE are ignored. Per attachment and browser, each metric of METRICS
// present in every sample gets floor = floor(min × 0.85) or ceiling = ceil(max × 1.15), next to the observed range,
// the sample count and the run ids. The margins absorb run-to-run variation seen in CI (e2e/README.md).
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { BASELINE_FILE, metricValue } from "../fixture/tests/baseline.mjs";

/** Gated metrics per report attachment: count metrics only, times stay report-only. */
const LONG = [
  { path: "phases.forward.distinctFrames", direction: "floor" },
  { path: "phases.reverse.distinctFrames", direction: "floor" },
  { path: "phases.jumps.distinctFrames", direction: "floor" },
  { path: "phases.startup.network.requests", direction: "ceiling" },
];
export const METRICS = {
  /** tests/performance-long.spec.mjs: desktop, loopback. */
  "performance-long.json": LONG,
  /** tests/performance-slow.spec.mjs: phone, 100 ms / 5 Mbps; how far the canvas trails the engine during sweeps. */
  "performance-long-slow.json": [
    ...LONG,
    { path: "phases.forward.offTarget.framesAway.p95", direction: "ceiling" },
    { path: "phases.reverse.offTarget.framesAway.p95", direction: "ceiling" },
  ],
  /** tests/performance.spec.mjs, first test (Chromium): frames drawn per sweep, what progressive loading fetches first. */
  "performance-benchmark.json": [
    { path: "changes.forwardFrames", direction: "floor" },
    { path: "changes.backwardFrames", direction: "floor" },
    { path: "initial.requests", direction: "ceiling" },
    { path: "initial.bytes", direction: "ceiling" },
  ],
  /** tests/performance.spec.mjs, slow-link test (Chromium): frames drawn per sweep, downloads finished at the sweep. */
  "performance-slow-network.json": [
    { path: "changes.forwardFrames", direction: "floor" },
    { path: "changes.backwardFrames", direction: "floor" },
    { path: "atSweep.finished", direction: "ceiling" },
  ],
};

/** Margins in percent, applied in integer arithmetic so 100 × 0.85 is exactly 85. */
const FLOOR_PERCENT = 85;
const CEILING_PERCENT = 115;

export function limitFor(direction, values) {
  if (direction === "floor") return Math.floor((Math.min(...values) * FLOOR_PERCENT) / 100);
  if (direction === "ceiling") return Math.ceil((Math.max(...values) * CEILING_PERCENT) / 100);
  throw new Error(`unknown direction "${direction}"`);
}

/** The baseline object for `samples`; `skipped` lists metrics left out because some sample lacked them. */
export function buildBaseline(samples, metrics = METRICS) {
  const groups = new Map();
  for (const sample of samples) {
    if (!metrics[sample.attachment]) continue;
    if (sample.report?.core?.source && sample.report.core.source !== "@scrollframe/core") continue;
    const key = `${sample.attachment}\n${sample.browser}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(sample);
  }
  const entries = {};
  const skipped = [];
  for (const key of [...groups.keys()].sort()) {
    const group = groups.get(key);
    const [attachment, browser] = key.split("\n");
    const entry = {
      n: group.length,
      runs: [...new Set(group.map((s) => s.run).filter((run) => run != null).map(String))].sort(),
      metrics: {},
    };
    for (const { path, direction } of metrics[attachment]) {
      const values = group.map((s) => metricValue(s.report, path)).filter((v) => v !== null);
      if (values.length !== group.length) {
        skipped.push({ attachment, browser, metric: path, present: values.length, n: group.length });
        continue;
      }
      entry.metrics[path] = { direction, limit: limitFor(direction, values), observed: { min: Math.min(...values), max: Math.max(...values), n: values.length } };
    }
    (entries[attachment] ??= {})[browser] = entry;
  }
  return { entries, skipped };
}

/** Samples from every *.json file under `dirs`; `run` defaults to the first directory below the given one. */
export function readSamples(dirs) {
  const samples = [];
  for (const dir of dirs) {
    const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".json")).sort();
    for (const file of files) {
      const { attachment, browser, run, report } = JSON.parse(readFileSync(join(dir, file), "utf8"));
      if (!attachment || !browser || !report) continue;
      const folder = relative(dir, dirname(join(dir, file))).split(sep)[0];
      samples.push({ attachment, browser, run: run ?? (folder || null), report });
    }
  }
  return samples;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string", default: BASELINE_FILE } } });
  if (positionals.length === 0) {
    console.error("usage: node e2e/scripts/benchmark-baseline.mjs <dir>... [--out <file>]");
    process.exit(2);
  }
  const samples = readSamples(positionals.map((dir) => resolve(dir)));
  const { entries, skipped } = buildBaseline(samples);
  for (const s of skipped) console.warn(`skipped ${s.attachment} ${s.browser} ${s.metric}: present in ${s.present} of ${s.n} samples`);
  const baseline = {
    $comment: "Generated by e2e/scripts/benchmark-baseline.mjs from CI benchmark reports; regenerate, do not edit (see e2e/README.md).",
    rule: { floor: `floor(min × ${FLOOR_PERCENT / 100})`, ceiling: `ceil(max × ${CEILING_PERCENT / 100})` },
    entries,
  };
  writeFileSync(values.out, `${JSON.stringify(baseline, null, 2)}\n`);
  const count = Object.values(entries).reduce((sum, browsers) => sum + Object.keys(browsers).length, 0);
  console.log(`${values.out}: ${count} entries from ${samples.length} samples`);
}
