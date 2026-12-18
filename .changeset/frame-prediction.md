---
"@scrollframe/core": patch
---

Fast scrolling now anticipates the next frame even when images are already downloaded and decode quickly. During easing, the renderer avoids showing an image ahead of the target and then jumping backwards to correct it.
