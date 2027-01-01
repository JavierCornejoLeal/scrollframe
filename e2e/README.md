# End-to-end tests

`e2e/fixture` is a consumer project template. `e2e/scripts/prepare.mjs` copies it into a scratch directory and installs the packed workspace tarballs with plain npm, the way a user would. Every Playwright spec runs in the `chromium`, `firefox` and `webkit` projects (`demo` only records the scroll video).

## Prepare a consumer project

From the repository root:

```sh
pnpm -s build
WORK="$(mktemp -d)/work"
node e2e/scripts/prepare.mjs --work "$WORK"
cd "$WORK"
npm run -s sequence && npm run -s build
npx playwright install chromium firefox webkit
```

The prepared project is a snapshot. After you edit anything under `e2e/fixture/tests`, copy it again before you run:

```sh
cp <repo>/e2e/fixture/tests/* "$WORK/tests/"
```

## React 18 and 19

`hydrate/` is a page rendered on the server with `react-dom/server` and hydrated in the browser, both with the development build of React, which reports whatever differs. `prepare.mjs` also copies it as `react18/` and installs React 18 inside, so npm checks the range that `@scrollframe/react` accepts. `npm run build` builds both, and fails if React warns on the server; `tests/react-versions.spec.mjs` opens them.

## Crop editor

`tests/editor.spec.mjs` starts the installed `scrollframe edit` on a copy of `input.mp4` in its own temp folder, moves the frames, generates, and checks that the printed command gives the same files. It does the same with a frame that moves and is zoomed out, and compares the limit shown with the one the CLI says. It does not use the preview server.

## Long-sequence benchmarks

Both specs run the same harness (`tests/long-sequence.mjs`): 1,200 generated 640×360 WebP frames (9.7 MB), served by the test's own HTTP server with `Cache-Control: no-store`, through a startup, a 2 s forward sweep, a 2 s reverse sweep and five jumps. They assert correctness and bounds; times are reported, not asserted.

| Spec | Profile | Network | Report attachment |
| --- | --- | --- | --- |
| `tests/performance-long.spec.mjs` | desktop 1280×720, DPR 1 | loopback, unthrottled | `performance-long.json` |
| `tests/performance-slow.spec.mjs` | phone 390×844, DPR 2, touch | 100 ms before the first byte of every response, then one shared 5 Mbps link | `performance-long-slow.json` |

The slow link is paced by the test's HTTP server, not by CDP, so it behaves the same in every browser. Each response waits 100 ms, then its body goes out in 4 KB writes drawn from a single token bucket. Concurrent frame downloads therefore share the 5 Mbps. The phone profile does not set `isMobile`: Playwright documents it as unsupported in Firefox, and it would turn on meta-viewport emulation (a 980 px layout for this page).

Run both variants in one browser, or in all three:

```sh
npx playwright test tests/performance-long.spec.mjs tests/performance-slow.spec.mjs --project=chromium
npx playwright test tests/performance-long.spec.mjs tests/performance-slow.spec.mjs --project=chromium --project=firefox --project=webkit
```

For timing comparisons, run samples one at a time so they do not compete for CPU, for example `--workers=1 --repeat-each=3`.

The report attachments are in the Playwright HTML report (`npx playwright show-report`). Each report records `profile`, `core` (which bundle was served, with its SHA-1) and, per phase, `network` (requests, unique frames, refetches, bytes). The slow variant adds `network.link` per phase and `link` for the whole run:

- `effectiveMbps`: bytes sent ÷ time at least one body was being sent, the rate the link held (about 5);
- `averageMbps`: bytes sent ÷ phase duration, how much of the link the engine used.

## Benchmark regression gate

The benchmark specs (`performance-long`, `performance-slow` in every browser, both tests of `performance.spec.mjs` in Chromium) check their report against `e2e/fixture/benchmark-baseline.json` (`tests/baseline.mjs`). After their own assertions they fail when a gated metric falls below its floor or rises above its ceiling, and the message names each metric, its value and its limit.

**Gated** are count metrics with a direction, per report attachment and browser:

| Attachment | Floor (higher is better) | Ceiling (lower is better) |
| --- | --- | --- |
| `performance-long.json` | `phases.{forward,reverse,jumps}.distinctFrames` | `phases.startup.network.requests` |
| `performance-long-slow.json` | the same | the same, and `phases.{forward,reverse}.offTarget.framesAway.p95` |
| `performance-benchmark.json` | `changes.{forwardFrames,backwardFrames}` | `initial.requests`, `initial.bytes` |
| `performance-slow-network.json` | `changes.{forwardFrames,backwardFrames}` | `atSweep.finished` |

The list lives in `METRICS` in `e2e/scripts/benchmark-baseline.mjs`. A metric the baseline lists but the report lacks fails. An attachment or browser without an entry has no checks. **Report-only** are times (`*Ms`, `rafMs`, `offTarget.longestMs`), `framesOnTarget` and easing figures: they varied 2–10× between green CI runs.

Limits come from CI history, not by hand: `floor = min(floor(min × 0.85), min − 2)` and `ceiling = max(ceil(max × 1.15), max + 2)` over the observed samples. The margin is 15 % of the observed extreme but never less than 2, so a small metric that never varied in CI does not fail on its first step outside the range (a `framesAway.p95` observed 4–6 gets ceiling 8, not 7). Each entry keeps the observed range, the sample count and the run ids. 59 runs (2026-12-24 to 2027-01-01) set Chromium's slow forward sweep floor at 78 distinct frames (observed 92–127). That catches a return to published 0.5.4 (72–76) in Chromium and Firefox, but not in WebKit, whose own range is wider (37–99).

The first limits came from twelve runs, which had met no slow GitHub machine: 5 of the next 59 runs failed at the first attempt with nothing wrong in the code.

Known limits, kept on purpose:

- A sweep with no off-target samples has no `offTarget.framesAway.p95`, and a listed metric that is missing fails. Green CI runs never had fewer than 46 off-target samples per sweep.
- A metric that was constant in CI (startup requests, `initial.bytes`) keeps the proportional ceiling (232 → 267), so a small, deliberate change such as a new Chromium image encoder does not need an immediate regeneration.

Every benchmark test writes `{ attachment, browser, mode, retry, report, checks }` to `benchmark-results/<attachment>-<browser>.json` under the Playwright working directory, suffixed `-repeatN` / `-retryN` for repetitions and retries. Print them as Markdown with `node e2e/scripts/benchmark-summary.mjs <dir>`. CI appends this table to the `browser e2e` job summary and uploads the directory as the `benchmark-results` artifact (90 days).

### Enforcement

| Environment | Mode |
| --- | --- |
| nothing set (installed core) | enforce |
| `SCROLLFRAME_CORE_FILE` set (another core, ABBA) | report only: checks are written, never asserted |
| `SCROLLFRAME_BASELINE=enforce` or `report` | overrides both; any other value is an error |
| `SCROLLFRAME_BENCHMARK_RESULTS=<dir>` | writes results there instead of `benchmark-results/` |

`performance.spec.mjs` always serves the installed core.

### Regenerate the baseline

Download the `benchmark-results` artifact of several green CI runs on `main`, one directory per run (the directory name becomes the run id), then regenerate and review the diff:

```sh
for id in <run id> <run id> <run id>; do gh run download "$id" -n benchmark-results -D "results/$id"; done
node e2e/scripts/benchmark-baseline.mjs results
git diff e2e/fixture/benchmark-baseline.json
```

Take fifty or more runs: limits only widen with the range they see, and about one run in twelve gets a slow machine. Then run the negative control below: if 0.5.4 passes, the limits are too wide to be of use. The generator skips, and counts in its last line, retry attempts (`retry` above 0 or a `-retryN` file), report-only results, results whose own checks failed, and reports of a core served through `SCROLLFRAME_CORE_FILE`. Files without `mode` or `checks` (reports taken from the HTML report) count as first attempts. A metric that some samples lack takes its limit from the samples that have it (its own `n`), with a warning; a metric that every sample of an entry lacks is an error: the generator exits 1 and writes nothing. Regenerate deliberately, after a change that moves a metric on purpose, never to turn a failing PR green. Unit tests: `node --test e2e/scripts/benchmark-baseline.test.mjs` (CI `quality` job).

### Negative control

The gate must fail on a known regression. Run the slow spec against published 0.5.4 (see the next section for `OLD_CORE`) with the gate forced on:

```sh
SCROLLFRAME_CORE_FILE="$OLD_CORE" SCROLLFRAME_BASELINE=enforce \
  npx playwright test tests/performance-slow.spec.mjs --project=chromium --workers=1
```

It fails on `phases.forward.distinctFrames` below its floor and `phases.forward.offTarget.framesAway.p95` above its ceiling.

## Compare against a published core (ABBA)

`SCROLLFRAME_CORE_FILE=<path to an ESM index.js>` makes the long-sequence page serve that file instead of the installed `@scrollframe/core`. Without it, the page serves the local build installed by `prepare.mjs`. Check `core.source` and `core.sha1` in the report to confirm which bundle ran.

Get a published version, for example 0.5.4:

```sh
OLD="$(mktemp -d)"
(cd "$OLD" && npm pack @scrollframe/core@0.5.4 && tar -xzf scrollframe-core-0.5.4.tgz)
export OLD_CORE="$OLD/package/dist/index.js"
```

Then alternate new, old, old, new in the same prepared project, one browser and one worker at a time, so drift (thermal, background load) affects both sides equally:

```sh
SPEC=tests/performance-slow.spec.mjs
for core in new old old new; do
  if [ "$core" = old ]; then export SCROLLFRAME_CORE_FILE="$OLD_CORE"; else unset SCROLLFRAME_CORE_FILE; fi
  npx playwright test "$SPEC" --project=chromium --workers=1 --output="test-results-$core-$RANDOM"
done
```

Repeat with `--project=firefox` and `--project=webkit`, and with `tests/performance-long.spec.mjs` for the desktop variant. Each run also prints its report on one line (`long sequence benchmark <attachment> (<browser>): {...}`), so redirect the output to a file per run to keep it. Compare per phase: `distinctFrames`, `framesOnTarget`, `offTarget.framesAway`, `offTarget.longestMs`, `changesAgainstDirection`, `shownNotAskedSamples` and `network.refetchedFromEarlierPhases`. Single runs vary (Chromium's slow forward sweep showed 103 and 127 distinct frames on the same build), so do not compare one run per side.
