---
"@scrollframe/core": patch
---

A sequence no longer starts frame downloads while its tab is hidden. Downloads already in progress finish, and when the tab is shown again, downloads resume from the current scroll position without requesting any frame twice.
