---
"@scrollframe/core": patch
---

A jump no longer flickers back at its end. When the scroll stopped before the destination frame had decoded, the canvas could show a frame just past the destination and then step back to it. Frames past the destination now stay hidden until the destination is drawn. If the destination fails to download, the nearest frame is shown at once.
