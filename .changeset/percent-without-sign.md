---
"@scrollframe/core": minor
"@scrollframe/element": minor
---

`sf-from="30"` is now `30%`. Without the sign it used to count as the end of the scroll, so the text was never seen. `1` is still the end, and numbers from 0 to 1 are as before.

A `manifest.json` whose `padding` is not a whole number is now an error. The command never writes one.
