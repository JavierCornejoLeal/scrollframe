# Scrollframe 0.6.0: paired browser measurements

On the mobile profile, the React page with Scrollframe reached largest contentful paint (LCP) 30–36 ms later than the same React page with a static poster. The HTML comparison ranged from 16 ms earlier to 4 ms later. No layout shifts were observed in Chromium. These are local lab results, not field percentiles.

## Median LCP (ms)

Each cell shows **static poster → Scrollframe**. The heading was the LCP element in all 72 navigations. A smaller poster can itself be the LCP element, as the existing Chromium tests demonstrate.

| Browser | Desktop React | Desktop HTML | Mobile React | Mobile HTML |
| --- | ---: | ---: | ---: | ---: |
| Chromium 159 | 28 → 32 | 12 → 12 | 616 → 652 | 232 → 236 |
| Firefox 159 | 28 → 22 | 22 → 26 | 611 → 641 | 243 → 244 |
| WebKit 27.2 | 38 → 40 | 32 → 39 | 614 → 646 | 240 → 224 |

The React entry grew from 220,666 to 239,606 bytes. At 5 Mbps, transferring the extra 18,940 bytes uncompressed takes about 30 ms. This matches the scale of the mobile difference but does not prove its cause. Compare compressed production delivery before changing the engine.

## Stability and responsiveness

- Chromium: zero layout shift score at load and after scrolling, and zero observed long tasks across 24 navigations. Firefox and WebKit did not expose these entries.
- The largest recorded interaction duration was 24 ms without and 40 ms with Scrollframe. Chromium desktop React showed the largest difference in median per-run maxima (24 → 40 ms). One Firefox HTML control emitted no qualifying interaction; that is missing data, not zero.
- These are Event Timing samples (16 ms threshold, nonzero interaction ID), **not field INP**. Clicks and key presses were synthetic. Measure real interactions before setting a performance budget.

## Method and limits

Local Playwright experiment on commit 55f26b9 using the packed [browser fixture](../e2e/README.md), 60 synthetic frames, fresh contexts and three repeats per cell and state. Alternated control order. Compared each implementation to its own poster-only control: retain React for React, omit the custom element script for HTML. Matched heading geometry, page height and poster URL; verified the animated pages advanced to frame 54.

Desktop: 1280×720 at DPR 1 on loopback. Mobile: 390×844 at DPR 2, touch enabled, shared 5 Mbps link and 100 ms delay per request. No CPU throttling or HTTP compression. Device and link changed together; compare within each profile. This fixture uses explicit widths, not adaptive light sets.

Captured LCP before input. Scrolled in five steps of 55% viewport height, clicking and pressing a key at each step. Summed layout shifts without recent input; a zero sum implies zero CLS during the observation window. Excluded interrupted samples. The harness ran in a temporary consumer, not CI.

Keep the existing Chromium LCP and layout checks. Three repeats and synthetic input do not justify a new timing threshold.
