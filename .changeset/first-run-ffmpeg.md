---
"@scrollframe/cli": patch
---

The first run no longer stops when npm 12 has blocked the download of ffmpeg: in a terminal, the CLI asks whether to download it now and carries on with the same command, also for `edit`. Without a terminal it stops as before, and the command it prints is now the one to copy, with `edit` and the arguments given.
