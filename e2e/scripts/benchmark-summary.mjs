#!/usr/bin/env node
// Prints the benchmark results the specs wrote (benchmark-results/, see e2e/fixture/tests/baseline.mjs) as Markdown:
// one table per attachment and browser with every gated metric against its baseline limit, plus a few timings for
// information (they vary too much between runs to gate). CI appends it to the job summary.
//
//   node e2e/scripts/benchmark-summary.mjs <dir>
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { metricValue } from "../fixture/tests/baseline.mjs";

/** Report-only figures shown under each table: [label, path]. */
const TIMINGS = [
  ["forward settle ms", "phases.forward.settleMs.0"],
  ["reverse settle ms", "phases.reverse.settleMs.0"],
  ["forward frames on target", "phases.forward.framesOnTarget"],
  ["forward longest off target ms", "phases.forward.offTarget.longestMs"],
  ["forward rAF p95 ms", "phases.forward.rafMs.p95"],
  ["initial ms", "timings.initialMs"],
  ["forward settled ms", "timings.forwardSettledMs"],
  ["reverse settled ms", "timings.reverseSettledMs"],
];

export function summarize(results) {
  const lines = ["## Benchmark regression gate", ""];
  if (results.length === 0) return [...lines, "No benchmark results were written.", ""].join("\n");
  const failing = results.filter((r) => r.checks.some((c) => !c.ok)).length;
  lines.push(`${results.length} reports, ${failing} with checks outside the baseline (e2e/fixture/benchmark-baseline.json).`, "");
  for (const { name, attachment, browser, mode, report, checks } of results) {
    lines.push(`### ${attachment} (${browser})${mode === "report" ? ", report only" : ""}`, "", `\`${name}\`${report.core ? `, core ${report.core.source} ${report.core.sha1.slice(0, 12)}` : ""}`, "");
    if (checks.length === 0) lines.push("No baseline entry for this attachment and browser.", "");
    else {
      lines.push("| metric | value | limit | observed in baseline | result |", "| --- | ---: | ---: | --- | --- |");
      for (const c of checks) {
        const limit = `${c.direction === "floor" ? "≥" : "≤"} ${c.limit}`;
        lines.push(`| ${c.metric} | ${c.value ?? "missing"} | ${limit} | ${c.observed.min}..${c.observed.max} (n=${c.observed.n}) | ${c.ok ? "ok" : "**FAIL**"} |`);
      }
      lines.push("");
    }
    const info = TIMINGS.map(([label, path]) => [label, metricValue(report, path)]).filter(([, v]) => v !== null);
    if (info.length) lines.push(`Timings (information): ${info.map(([label, v]) => `${label} ${v}`).join(", ")}`, "");
  }
  return lines.join("\n");
}

export function readResults(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((name) => ({ name, ...JSON.parse(readFileSync(join(dir, name), "utf8")) }))
    .filter((r) => r.attachment && r.browser && r.report && Array.isArray(r.checks));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) {
    console.error("usage: node e2e/scripts/benchmark-summary.mjs <dir>");
    process.exit(2);
  }
  console.log(summarize(readResults(dir)));
}
