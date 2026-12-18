---
"@scrollframe/core": patch
---

Long sequences (more than 300 frames) no longer download frames again when the reader scrolls back or jumps, as long as the compressed frames fit a budget. Frames within 600 of the position and the coarse pass are always kept, as before. Up to 64 MB of further frames are also kept, nearest first, scaled down on devices that report less than 4 GB of memory. Frame sizes come from the downloaded file or the browser's resource timing. Without a known size, frames further than 600 are let go as before.
