# Sequence efficiency: review and validation

Review the two changes in order. Compare each step with its immediate predecessor so that download savings are not attributed to the decoder.

| Change | Baseline | Check |
| --- | --- | --- |
| Progressive preload | 0.5.0 | Compare initial image bytes and image changes on rapid forward and reverse scroll. |
| Adaptive decode window | Progressive preload | Compare peak live decoded pixels and browser memory without changing image requests. |

## Reproduce the comparison

Use the same generated WebP files for both builds. The reference clip was 15.68 seconds of 4K footage, yielding 235 frames. Use a fresh browser context per run.

1. Test desktop (1440 × 810, DPR 1) and a mobile viewport (390 × 844, DPR 2). Count completed image responses and sum their encoded body sizes before scrolling.
2. On the local network, wait two seconds. Repeat at 5 Mbps with 100 ms latency, starting after two seconds and again after twelve seconds.
3. Scroll through the section in 1.5 seconds, hold for 900 ms and reverse in 1.5 seconds. Count distinct image changes in each direction, not just animation callbacks.
4. Compare the settled canvas with the first and last source frames. Check that leaving and returning to the preload margin does not duplicate successful downloads.
5. For Chromium's bitmap path, estimate live pixel bytes as width × height × 4 from bitmap creation until close. Record process memory separately and check teardown.

## Acceptance criteria

- Reduce the first complete batch by more than 70% on the reference clip. Report later network totals separately: background refinement spends some of that saving.
- Retain at least 90% of baseline image changes in both directions for each test condition.
- Lower peak live decoded bytes for the reference sets without changing the source images. A simulated memory hint is not a physical low-memory device test.
