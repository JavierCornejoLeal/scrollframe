---
"@scrollframe/core": patch
---

A sequence no longer starts frame downloads while its tab is hidden. Downloads already in progress finish, and when the tab is shown again, downloads resume from the current scroll position without requesting any frame twice. If the frame at that position is missing, it is requested first, so the sequence shows the frame the scroll reached while the tab was hidden.
