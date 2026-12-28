---
"@scrollframe/cli": minor
---

Choose what phones and tablets see. `--focus 70%` centres their crops on that point of the video's width instead of on the middle, moved just enough to stay inside the video; `left`, `center` and `right` work too, and `--focus 70%,60%` gives phones and tablets their own. Light sets and posters follow. Desktop frames and videos given with `--mobile` or `--tablet` are used whole and ignore it, and the CLI says so when there is nothing to move. Without the flag nothing changes. It cannot be combined with `--widths`, whose sizes are not cropped.
