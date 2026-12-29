---
"@scrollframe/cli": minor
---

Phone and tablet crops can move while scrolling: `--focus 26%-74%` goes from one position to the other along the frames. They can also show a little more of the video: `--zoom-out 15%` continues the picture above or below, and never more than looks right in that video. The CLI checks it first and says when it lowers the value. Both are in the page of `scrollframe edit` too, off until you use them. Without them the frames are the same as before.

The CLI also refuses to replace a folder that has the video inside, which used to delete the video. A run that fails removes the output folder it had just created, if it is empty. And the commands it prints now include file names with accents and letters of any language.
