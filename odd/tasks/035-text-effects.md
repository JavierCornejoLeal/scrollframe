# Text effects and short names
Branch feat/text-effects from origin/main 04b5b10. Continues 032 (T3). Nothing with `data-sf-*` was ever published: npm is at 0.6.0, so the names change without aliases.

## Specs
- S1: "la idea que aparezca de forma natural al hacer scroll directamente" / "luego tipo sin efecto que haces scroll y aparece de abajo tipo normal tambien sabes" / "Por defecto el normal"
- S2: "Me han gustado los efectos, pero los nombres quizas largos que opciones tenemos??" — chosen: "B · sf-from, sf-to, sf-effect (recomendado)", `sf-from="42%" sf-to="68%" sf-effect="words"`
- S3 (technical design, parent; the demo the user approved is in the Log):
  - `data-sf-from`/`data-sf-to` become `sf-from`/`sf-to` everywhere, same values and rules as in 032 S2 (parsing, focus, pointer-events, reduced motion, later changes, cleanup, no flash before scripts). No alias for the old names.
  - `sf-effect` on the text, or on any ancestor up to and including the sequence, picks the effect; the nearest one wins. Values: `scroll` (default, also for an unknown value), `rise`, `fade`, `slide`, `zoom`, `blur`, `words`, `reveal`.
  - `scroll`: no fading. At `sf-from` the text starts entering from the bottom of the viewport, moving exactly with the scroll (1 px per px) until it reaches its own place, waits there, and leaves through the top the same way, gone by `sf-to`. Invisible outside the range. The speed is always the page's and there is always a stop (at least a fifth of the range): when the whole way does not fit, both ends are shortened in proportion and the text fades there.
  - Other effects: entering and leaving each take 0.4 of the viewport height of scroll, inside the range, capped at half of it. Entering eases out with a cubic, leaving accelerates (t squared), as in the demo.
    - rise: fade, plus 9% of the viewport height from below; leaves upwards.
    - fade: opacity only.
    - slide: fade, plus 22% of the viewport width from the left; leaves to the right.
    - zoom: fade, plus scale .72 to 1; leaves growing to 1.35.
    - blur: fade, plus blur 22px to 0; leaves blurring.
    - words: each word appears in turn, in reading order, over 1.8 times the entering time (still capped at half the range); leaves with a fade of the whole text.
    - reveal: the text comes up from behind an invisible line at its bottom, no fade; leaves behind a line at its top.
  - A range that starts at 0 has no entrance and one that ends at 1 has no exit, for every effect.
  - Reduced motion: no movement and no fade for any effect, only shown or hidden, as today.
  - The page's own CSS must keep working: use the individual `translate` and `scale` properties, `clip-path`, `filter` and `mask-image` as inline styles, never `transform` (pages centre with it). Restore every inline value on cleanup, when the effect changes and at rest where it is not needed.
  - Never change the page's DOM: frameworks own those nodes. `words` is done with a mask built from the rectangles of each word (Range.getClientRects), so it works with nested markup and several lines; measure again only when size, text or effect change.
  - Rest positions are measured without the offset the effect itself applies, and again after resizes and late fonts.
  - Sequences without these attributes: no listeners' work beyond today's early exit.

## Tasks
- [x] T1 S1–S3 core captions.ts, element, react: names, effects, unit tests · worker
- [x] T2 S1–S3 Browser specs, README, changelog entries of the unpublished 0.7.0, changeset, budgets, demo with the real package · parent

## Log
- L1: quotes above. The user tried the eight effects at 127.0.0.1:4195 (scratch prototype) and liked them; all eight stay.
- L2: PR #68 (0.7.0, with the old names) was merged at 18:04 but did not publish: changesets were still pending, so Release only opened PR #71 (0.8.0). npm stays at 0.6.0 and 0.7.0 will never exist there. #71 set to draft until this lands.
- L3: T1 by a worker (RED 68 failed, GREEN 331). The parent changed `scroll` after the browser tests: in a stretch shorter than the way it ran at 1.7 times the page and never stopped, which the lengths the CLI generates make common.
- L4: The element that spans the page clips sideways (overflow-x: clip): slide and zoom could add a horizontal scrollbar.
- L5: T2: 791 unit tests; full browser suite 159 passed and 10 engine-specific skips, plus 2 checks that looked a fraction too early and were moved; effects.spec.mjs then 108/108 (3 repeats, 3 engines). Demo on the built element at 127.0.0.1:4195 passed in Chromium and WebKit.
- L6: Gzip: core 9252→11309, element 9800→11486, react 1171→1187 B; budgets 11600, 11800, 1250.
- L7: Known: changing an inline translate/scale by hand while an effect runs is undone when the effect ends; a user's jsdom test that renders sf-effect="words" needs Range.getClientRects.
- L9: Correction to the header and L2: 0.8.0 was published to npm at 19:05 with `data-sf-from` / `data-sf-to` and only the fade, because PR #71 was merged at 18:52:58, before #72 (18:54:31). The new names go out in 0.9.0; the changelog tells 0.8.0 users to rename. No alias: it had been out for minutes.
