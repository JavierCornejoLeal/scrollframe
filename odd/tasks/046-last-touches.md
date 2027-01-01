# Three things that stop working in silence, before 1.0.0
Branch feat/last-touches from 8e5f4f5. Risk: item 3 (values that used to be read in another way).

## Specs
- S1: «`sf-from="30"` sin `%` | El texto no se ve nunca | Vale como `30%`». In `sf-from` and `sf-to`, a number over 1 is a percentage. `1` is still the end, and 0 to 1 is as before.
- S2: «`id` en React | Se ignora | Funciona», «junto con `aria-*` y `data-*`». Any other attribute of a `<section>` is put on it. The ones the sequence needs stay as they are.
- S3: «`"padding": 2.5` | Se acepta | Avisa del error». A whole number, 0 or more.
- S4: «Nombre `ScrollSequence` repetido | Lo dejamos igual».
- S5 (parent) The size limits are not raised. Reference, README and types say the new behaviour.

## Tasks
- [x] T1 S1-S5 | parent | code, tests, docs
- [x] T2 S1-S5 | parent | verification, review, PR

## Log
- L1: "Continuemos", after «Con un "sí a todo" hago lo que recomiendo».
- L2: 24 values of `sf-from` and `sf-to` at ten places of the scroll, 0.12.1 against this one, in Chromium: only numbers over 1 without % change, and 30 is exactly 30%.
- L3: The element had 7 B left and needed 20: a check that `Number.isInteger` already makes was removed, and the new message shares its words with the others. 11798 of 11800 B.
- L4: Independent verification: S1-S5 met, no regression outside what was asked (the first one hung while building; the second used the built files). Review approved; its two suggestions and the advisories are in the release notes.
