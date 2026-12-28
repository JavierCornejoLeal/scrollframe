---
"@scrollframe/cli": minor
---

One video or one per screen: `scrollframe hero.mp4 --mobile hero-mobile.mp4 --tablet hero-tablet.mp4`. Both flags are optional. A screen with its own video uses it whole instead of a crop of the main one, and all of them share the number of frames, spread over each whole video. The CLI says when the lengths differ by more than 10% or a video is too wide for its screen. If a video has fewer frames than planned, all of them use that number; only an explicit `--frames` higher than a video has is an error, before anything is replaced. With a single video nothing changes. The flags cannot be combined with `--widths`.
