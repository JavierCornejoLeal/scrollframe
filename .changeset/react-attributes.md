---
"@scrollframe/react": minor
---

`<ScrollSequence>` puts any other attribute on its section: `id`, so a link can go to it, `aria-label`, `role`, `data-…`. They used to be ignored without a word.

It also reads `sf-from="30"` as `30%`, and refuses a `manifest.json` whose `padding` is not a whole number, like the HTML element.
