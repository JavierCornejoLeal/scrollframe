---
"@scrollframe/core": minor
"@scrollframe/cli": minor
---

Light frame sets for slow connections. The CLI now writes, next to each adaptive set, a light set at 60% of its width (`mobile-light`, `tablet-light`, `desktop-light`), listed in the manifest's new optional `lightSets` field; `--no-light-sets` turns them off, and `--widths` never makes them. The engine uses the light set only when the browser reports a slow connection (Network Information API: `effectiveType` 2G or 3G, or a `downlink` below 5 Mbps, so Chrome and Android today) and keeps it for the whole visit; the new `lightSets` option (`"auto"`, `"always"`, `"never"`) overrides that. Measured on a 5 Mbps phone link, the light set starts about 2 seconds sooner and keeps forward scrolling two to three times closer to the scroll position. Save-Data and reduced motion still show only the poster. Older cores ignore `lightSets` and keep choosing among `sets`.
