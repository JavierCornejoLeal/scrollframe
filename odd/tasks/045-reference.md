# A reference of everything public, before 1.0.0
Branch docs/public-api from ce75aec (0.12.1). Risk: none in the code; what is written here is what 1.0.0 promises to keep.

## Specs
- S1: «Documentar todo lo público que falta: opciones de `core`, variables CSS, eventos y códigos de salida de la CLI.» (ROADMAP.local.md); "¿Empiezo con eso?" — "siguiente"
- S2 (parent) One page, docs/reference.md: every option, attribute, prop, event, CSS variable, manifest field, command option and exit code, with its exact default. Taken from the code.
- S3 (parent) It also says what is not public (for example `@scrollframe/core/internal` and the attributes the engine sets for itself), so 1.0.0 does not freeze it by accident.
- S4 (parent) The README stays a guide: it links to the reference and repeats no table that is there. Anything wrong in it is corrected.
- S5 (parent) Examples are run, not only read. Simple words, tables, English.
- S6 (parent) Docs only. What looks wrong in the code is listed for the user to decide, not changed here.

## Tasks
- [x] T1 S1-S3 | explorer | inventory of the code against the docs
- [x] T2 S1-S6 | parent | write, run the examples, PR

## Log
- L1: "siguiente", after the list of what is left for 1.0.0.
- L2: 44 checks run on the built packages: 22 of the element in Chromium 159 (events, attributes, wrong values, reduced motion, console) and 22 runs of the command for its exit codes and untouched files. React rendered on the server besides. One sentence was wrong (`sf-from="30"`) and was corrected.
- L3: Wrong before, corrected: the effects do leave `opacity` inline; `--sf-progress` is not set with reduced motion; default of `--out`; when `sf-error` comes; `frame` in `sf-progress`; two comments in the types of core.
- L4: For the user to decide, nothing changed: (1) `sf-from="30"` hides the text for ever without a word; (2) `padding` takes 2.5; (3) the class of core and the React component are both called `ScrollSequence`; (4) React does not pass on `id` or `aria-*`.
- L5: packages/cli/test/reference.test.ts fails when an option, prop, manifest field, attribute or event is missing from the page.
