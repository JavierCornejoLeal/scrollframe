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
