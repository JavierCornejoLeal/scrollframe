#!/usr/bin/env node
// Generates the benchmark regression baseline (e2e/fixture/benchmark-baseline.json) from benchmark reports.
//
//   node e2e/scripts/benchmark-baseline.mjs <dir>... [--out <file>]
//
// Every *.json file under each <dir> (recursively) shaped { attachment, browser, run?, report } is one sample: the
// files the benchmark specs write to benchmark-results/ (the `benchmark-results` CI artifact). A sample without
// `run` takes the name of its first directory under <dir>, so download each CI run into <dir>/<run id>/. Skipped,
// and counted: retry attempts (`retry` > 0 or a -retryN file), report-mode results, results with a failed check and
// reports of a core served through SCROLLFRAME_CORE_FILE. Files without `mode` or `checks` (reports extracted from
// the HTML report) count as first attempts. Per attachment and browser, each metric of METRICS gets
// floor = min(floor(min × 0.85), min − 2) or ceiling = max(ceil(max × 1.15), max + 2) from the samples that have it,
// next to the observed range, that sample count and the entry's run ids; a metric missing from every sample of an
// entry is an error (exit 1, nothing written). The margins absorb run-to-run variation seen in CI (e2e/README.md).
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

/** Margins in percent, applied in integer arithmetic so 100 × 0.85 is exactly 85, and the minimum absolute margin. */
const FLOOR_PERCENT = 85;
const CEILING_PERCENT = 115;
const MIN_MARGIN = 2;

export function limitFor(direction, values) {
  if (direction === "floor") {
    const min = Math.min(...values);
    return Math.min(Math.floor((min * FLOOR_PERCENT) / 100), min - MIN_MARGIN);
  }
  if (direction === "ceiling") {
    const max = Math.max(...values);
    return Math.max(Math.ceil((max * CEILING_PERCENT) / 100), max + MIN_MARGIN);
  }
  throw new Error(`unknown direction "${direction}"`);
}

/** Why a sample does not set limits, or null when it does. Checked in this order. */
function ignoreReason(sample) {
  if (sample.retry > 0) return "retry";
  if (sample.mode === "report") return "report";
  if (Array.isArray(sample.checks) && sample.checks.some((c) => !c.ok)) return "failed";
  if (sample.report?.core?.source && sample.report.core.source !== "@scrollframe/core") return "core";
  return null;
}

/**
 * The baseline object for `samples`. `ignored` counts skipped samples per reason, `partial` lists metrics some
 * samples lacked (their limit comes from the others), `missing` lists metrics no sample of an entry had (no limit).
 */
export function buildBaseline(samples, metrics = METRICS) {
  const groups = new Map();
  const ignored = { retry: 0, report: 0, failed: 0, core: 0 };
  for (const sample of samples) {
    if (!metrics[sample.attachment]) continue;
    const reason = ignoreReason(sample);
    if (reason) {
      ignored[reason]++;
      continue;
    }
    const key = `${sample.attachment}\n${sample.browser}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(sample);
  }
  const entries = {};
  const partial = [];
  const missing = [];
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
      if (values.length === 0) {
        missing.push({ attachment, browser, metric: path, n: group.length });
        continue;
      }
      if (values.length !== group.length) partial.push({ attachment, browser, metric: path, present: values.length, n: group.length });
      entry.metrics[path] = { direction, limit: limitFor(direction, values), observed: { min: Math.min(...values), max: Math.max(...values), n: values.length } };
    }
    (entries[attachment] ??= {})[browser] = entry;
  }
  return { entries, ignored, partial, missing };
}

/**
 * Samples from every *.json file under `dirs`; `run` defaults to the first directory below the given one, `retry` to
 * the -retryN suffix of the file name, else 0.
 */
export function readSamples(dirs) {
  const samples = [];
  for (const dir of dirs) {
    const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".json")).sort();
    for (const file of files) {
      const { attachment, browser, run, mode, retry, report, checks } = JSON.parse(readFileSync(join(dir, file), "utf8"));
      if (!attachment || !browser || !report) continue;
      const folder = relative(dir, dirname(join(dir, file))).split(sep)[0];
      const retryInName = /-retry(\d+)\.json$/.exec(file);
      samples.push({ attachment, browser, run: run ?? (folder || null), mode, retry: retry ?? (retryInName ? Number(retryInName[1]) : 0), report, checks });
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
  const { entries, ignored, partial, missing } = buildBaseline(samples);
  for (const s of missing) console.error(`missing ${s.attachment} ${s.browser} ${s.metric}: present in none of ${s.n} samples`);
  if (missing.length) process.exit(1);
  for (const s of partial) console.warn(`partial ${s.attachment} ${s.browser} ${s.metric}: present in ${s.present} of ${s.n} samples, limit from those`);
  const baseline = {
    $comment: "Generated by e2e/scripts/benchmark-baseline.mjs from CI benchmark reports; regenerate, do not edit (see e2e/README.md).",
    rule: {
      floor: `min(floor(min × ${FLOOR_PERCENT / 100}), min − ${MIN_MARGIN})`,
      ceiling: `max(ceil(max × ${CEILING_PERCENT / 100}), max + ${MIN_MARGIN})`,
    },
    entries,
  };
  writeFileSync(values.out, `${JSON.stringify(baseline, null, 2)}\n`);
  const browsers = Object.values(entries).flatMap((b) => Object.values(b));
  const used = browsers.reduce((sum, entry) => sum + entry.n, 0);
  console.log(
    `${values.out}: ${browsers.length} entries from ${used} samples; skipped ${ignored.retry} retry attempts, ${ignored.report} report-only results, ` +
      `${ignored.failed} with failed checks, ${ignored.core} from another core`,
  );
}
