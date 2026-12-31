---
"@scrollframe/cli": minor
---

It needs Node.js 22 or later. Node 20 no longer gets fixes. With an older one the command stops and says so.

**What to change:** update Node.js if `node --version` says less than 22.

The videos that `scrollframe edit` saves have the names of the options that take them: `hero-mobile.mp4`, for `--mobile`, and `hero-tablet.mp4`. The first one was `hero-phone.mp4`. One you already have is left as it is.

**What to change:** if something of yours looks for `hero-phone.mp4`, use the new name.

Before replacing a cropped video that is already there, the editor now always asks, also with `--force`: `hero-mobile.mp4` may be the one you made yourself.

It is only a command. The functions that could be imported from `@scrollframe/cli` are gone: they were never documented, and nothing else changes for whoever runs it.

**What to change:** if you import something from `@scrollframe/cli`, run the command instead: `npx @scrollframe/cli hero.mp4`.
