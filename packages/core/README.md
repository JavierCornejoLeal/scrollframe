# @scrollframe/core

See the [scrollframe documentation](https://github.com/JavierCornejoLeal/scrollframe#readme).

## Downloads

When the section approaches the viewport, the engine starts fetching frames:

- **Up to 60 frames:** fetch every frame, coarse to fine.
- **61–300 frames:** fetch every 4th frame, the last frame and the starting frame. After 2.5 seconds within the preload margin, also fetch every 2nd frame. Once scrolling changes the target frame, fetch the rest: every 4th frame first, then the frames around the current position while scrolling is slow (under 0.025 frames per millisecond). Outside the preload margin no new download starts; downloads already in progress finish, and pending retries wait without using up their attempts. Starting at the top of a 240-frame sequence requests 61 frames before scrolling, then 121.
- **Over 300 frames:** fetch a coarse pass and frames near the current position.

This changes when images load, not their resolution or compression.
