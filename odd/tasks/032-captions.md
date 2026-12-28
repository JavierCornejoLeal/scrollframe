# Captions tied to a stretch of the scroll
Branch feat/captions from origin/main 222db4b, worktree .worktrees/captions.
Risk: item 6/3 watch: new public attributes; element, react and core bundles all change. No existing attribute, prop or export changes.

## Specs
- S1: "Textos por tramos del scroll (recomendado)" — "Algo como from=\"20%\" to=\"50%\" para que un texto aparezca y desaparezca solo. Hoy hay que escribir CSS a mano. Es una función pública nueva." (option the user chose)
- S2 (technical design, parent): any element inside the sequence can carry `data-sf-from` and/or `data-sf-to`. Same API in HTML, React, Vue and Angular; no new component.
  - Values: `"20%"` or a 0–1 number like `progress` (`".2"`). Missing or unparsable: from = 0, to = 1. Clamped to 0–1.
  - Opacity 0 before `from` and after `to`, 1 between; fades take 0.04 of the scroll INSIDE the range (capped at half the range), so two captions that share an edge never overlap. from = 0 has no fade in; to = 1 has no fade out. from >= to: never visible, no throw.
  - `prefers-reduced-motion: reduce`: same ranges, no fades (0 or 1). Works although the engine does not start there, and under Save-Data, and when the manifest fails to load.
  - At opacity 0: inline `pointer-events: none`; removed when visible. The text stays in the accessibility tree (no visibility/hidden/inert).
  - A caption that contains the focused element is shown (opacity 1) while it has focus.
  - Captions added, removed or re-attributed later are picked up without waiting for a scroll.
  - Before any script runs, captions whose `data-sf-from` is not `0`/`0%` are hidden by CSS only when scripting is available, so nothing flashes on load and nothing is lost without JavaScript.
  - Stopping (element disconnected, React unmount) removes listeners/observers and the inline opacity and pointer-events it set.
- S3: Existing behaviour is unchanged for sequences without these attributes: no scroll listener work beyond an early exit, `--sf-progress`, events and layout as today.

## Tasks
- [x] T1 S1–S3 core `trackCaptions(container): () => void` in packages/core/src/captions.ts, exported with the CSS constant; wired in element and react; unit tests · worker
- [x] T2 S1–S3 Browser tests (React and plain pages, 3 engines), README, changeset (minor core, element, react), size budgets · parent

- [ ] T3 L8 Rethink how texts enter and leave before merging: they should arrive naturally with the scroll, and there may be a choice of text effects · on hold, owner's decision

## Log
- L1: "Bueno venga, y seguimos con lo siguinete"; then chose "Textos por tramos del scroll (recomendado)".
- L2: Motivation: building three example pages needed hand-written opacity calc() per caption, a separate layout for reduced motion and a script to detect it (031, playground handoff).
- L3: Independent of the engine on purpose: it reads the container's scroll position itself (`progressFromRect`), so it also works when the engine does not run. The engine's eased position lags raw scroll by at most ~80 ms.
- L4: T1 by a worker (RED 31 failed, GREEN 262), reviewed by the parent, who added a ResizeObserver (RED then GREEN): a page restored halfway down got the section's new height without a scroll event. React scopes the pre-script rule to its own overlay ("picture+canvas+div ").
- L5: T2: captions.spec.mjs on the React and plain pages. Full browser suite on the final build: 116 passed, 10 skipped (engine-specific), including the performance gate. captions.ts 100% covered; typecheck and lint clean of errors. Gzip: core 9078, react 1171, element 9632 B; budgets react 1150→1250, element 9000→9800.
- L6: Tried on the beer example with attributes only: right text at 5/60/95% and after reloading halfway, in the three engines.
- L7: Known: React always renders the small <style>, now the section's first child; a CSP that forbids inline styles would let later texts flash until hydration.
- L8: "Lo del texto habria que darle una vuelta, porque la idea que aparezca de forma natural al hacer scroll directamente, aunque bueno no esta mal tipo de ir dando mas opciones de tipo de texto efectos y demas pero bueno demomento lo dejamos y lo dejamos en pendiente de revisar basicamente". PR #67 (all 15 checks green) moved to draft: do not merge or publish 0.7.0 from it. The attribute names are not final until then. Today texts only fade in place.
