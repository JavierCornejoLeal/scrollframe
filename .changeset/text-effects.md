---
"@scrollframe/core": minor
"@scrollframe/element": minor
"@scrollframe/react": minor
---

Text effects. Texts with `sf-from` / `sf-to` now move with the page by default: they come up from the bottom, stop in their place and leave through the top. `sf-effect`, on a text or on the whole sequence, picks another way: `rise`, `fade`, `slide`, `zoom`, `blur`, `words` or `reveal`. Effects are inline styles that add to the page's own CSS, go away once the text is in place and never change the HTML; with reduced motion texts only switch. The React component takes `sf-effect` too. A `<scroll-sequence>` that spans the page now clips what sticks out sideways (`overflow-x: clip`).
