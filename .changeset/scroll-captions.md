---
"@scrollframe/core": minor
"@scrollframe/element": minor
"@scrollframe/react": minor
---

Texts tied to a stretch of the scroll. Any element inside a sequence can carry `data-sf-from` and `data-sf-to` (`"30%"` or `".3"`): it fades in and out inside that stretch, in React, Vue, Angular and plain HTML, with no CSS to write. With reduced motion it switches without fading, and it also works when only the poster is shown. Hidden texts take no clicks, stay available to screen readers and show themselves when a link or button inside gets focus. Sequences without these attributes behave as before; the React component now also renders a small `<style>` as the first child of its section. Core exports `trackCaptions` and `captionStyles` for custom integrations.
