---
"@scrollframe/core": minor
"@scrollframe/element": minor
"@scrollframe/react": minor
---

Text effects, and shorter names for texts that come and go.

**If you used these texts in 0.8.0, rename two attributes:** `data-sf-from` is now `sf-from`, and `data-sf-to` is now `sf-to`. The old names no longer work: a text that keeps them is always visible. To keep the look of 0.8.0, add `sf-effect="fade"`.

Texts now move with the page by default: they come up from the bottom, stop in their place and leave through the top. `sf-effect`, on a text or on the whole sequence, picks another way: `rise`, `fade`, `slide`, `zoom`, `blur`, `words` or `reveal`. Effects are inline styles that add to the page's own CSS, go away once the text is in place and never change the HTML; with reduced motion texts only switch. The React component takes `sf-effect` too. A `<scroll-sequence>` that spans the page now clips what sticks out sideways (`overflow-x: clip`).
