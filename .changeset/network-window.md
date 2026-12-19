---
"@scrollframe/core": patch
---

Downloads now adapt to the measured connection speed. When the scroll passes more frames than downloads can deliver, the frames still missing after even coverage are fetched past where the scroll should be when they arrive, spaced to match the scroll speed. On a fast connection the download order is unchanged, and `concurrency` still caps parallel requests.
