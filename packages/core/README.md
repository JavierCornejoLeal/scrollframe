# @scrollframe/core

See the [scrollframe documentation](https://github.com/JavierCornejoLeal/scrollframe#readme).

## Downloads

When the section approaches the viewport, the engine starts fetching frames:

- **Up to 60 frames:** fetch every frame, coarse to fine.
- **61–300 frames:** fetch every 4th frame, the last frame and the starting frame. After 2.5 seconds within the preload margin, also fetch every 2nd frame. Once scrolling changes the target frame, fetch the rest: every 4th frame first, then the frames around the current position while scrolling is slow (under 0.025 frames per millisecond). Outside the preload margin no new download starts; downloads already in progress finish, and pending retries wait without using up their attempts. Starting at the top of a 240-frame sequence requests 61 frames before scrolling, then 121.
- **Over 300 frames:** fetch a coarse pass and frames near the current position.

The engine measures how long each download takes. When the scroll passes more frames than downloads can deliver (scroll speed × average download time ÷ `concurrency` is over 1) and the scroll position itself moved on the last animation frame, the missing frames after every 4th frame (61–300 frames) or the coarse pass (over 300) are fetched past where the scroll should be when they arrive, but no further than the scroll itself gets by then. After a jump, the scroll stops while the sequence still eases towards it, so the search centers on where the scroll rests, on both sides, and spaces requests no wider than the distance left to it. Once the scroll rests, the prediction stops even while the sequence still eases: the missing frames nearest the sequence's frame come first, with no spacing. The search favors gaps between downloaded or requested frames. It aims for a clearance of half the distance traveled per delivered download, capped at 32 frames. On a fast connection, or before a download has been measured, the order above is unchanged; `concurrency` still caps parallel requests.

This changes when images load, not their resolution or compression.

## Smoothing

The sequence eases towards the scroll position instead of jumping to it. `smoothing` is the easing time constant in milliseconds; `0` follows the scroll exactly.

Without `smoothing`, the time constant is 80 ms while the sequence is a few frames behind, as in a slow scroll. It shortens as the sequence falls further behind a fast scroll or a long jump: 80 ms divided by 1 + (frames behind / 12)², never under 32 ms. The motion stays eased, without snapping, but trails a fast scroll by fewer frames and settles a long jump sooner. An explicit value, 80 included, keeps that time constant at every speed.

## Decoded frames

The engine estimates decoded pixels at width × height × 4 bytes per frame and targets 160 MB per sequence. If `navigator.deviceMemory` reports less than 4 GB, the target scales down proportionally. Without that hint the default applies. At 1296×2160, the engine retains up to 14 frames by default or 7 with a 2 GB hint.

This is not a hard RAM cap. The retention limit ranges from 6 to 24 frames, so six 3840×2160 frames alone can take about 199 MB. Up to four additional frames can be decoding, and browser caches are separate.

At rest the window covers up to six positions starting at the current frame. As scroll speed increases, it can cover up to ten positions starting at the predicted frame. When the scroll moves farther in one refresh than the decode slots can cover, the window uses the last movement to predict the next frame. It also looks up to three frames behind for reversals, within the retention limit. While easing, the renderer avoids jumping ahead of the target and then flickering back as a closer frame decodes. The frame on screen and the frames the window asks for are never evicted, even when the nearest downloaded frame is far away, so frames are not decoded again in a loop. Changing frame set frees every decoded frame of the old set. Drawn frames are the same images, at the same quality.
