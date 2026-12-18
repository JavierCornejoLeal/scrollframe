---
"@scrollframe/core": patch
---

The default smoothing now adapts to scroll speed. It stays at 80 ms while the sequence is a few frames behind, as in a slow scroll, and shortens down to 32 ms as it falls further behind a fast scroll or a long jump, so the sequence trails the scroll by fewer frames and settles sooner while still easing. An explicit `smoothing` value, including 0 and 80, behaves as before.
