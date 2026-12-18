---
"@scrollframe/core": patch
---

Sequences of 61–300 frames now load progressively instead of all at once. A 240-frame sequence starting at the top loads 61 frames initially (every 4th frame, the last and the starting one), then 121 after 2.5 seconds near the viewport, and the rest once scrolling changes the target frame. Every 4th frame is kept ahead of the frames around a slow scroll. No new download starts while the section is outside the preload margin. The engine adapts its decoded frame window to image resolution, scroll speed and available device memory hints. At 1296×2160 it retains up to 14 decoded frames by default instead of 24, excluding work in flight. Image quality is unchanged.
