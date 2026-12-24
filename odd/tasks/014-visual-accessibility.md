# Visual regression and accessibility checks
Branch test/visual-accessibility from main 12934d1. Browser E2E tests. Risk: item 5 (axe test dependency).

## Specs
- S1: "Automatizar regresiones visuales en móvil y escritorio."
- S2: "Añadir auditorías de accesibilidad y comprobar póster, contenido semántico y movimiento reducido."

## Tasks
- [x] T1 S1 Mobile and desktop visual regressions · worker + parent · 8555782
- [x] T2 S2 Accessibility audits, poster, semantics and reduced motion · worker · 8555782

## Log
- L1: "Continuamos con el siguiente bloque del roadmap"
- L2: "Regresiones visuales y accesibilidad (recomendado)"
- L3: Packed consumer built; Playwright reported no matching tests before the change. Existing CI discovers new specs without a workflow change.
- L4: Baseline 56 passed, 10 skipped. Poster references initially blocked by page route; fetched separately via request context. 12 visual cases passed; 4 mirrored-render controls failed as expected.
- L5: 18 accessibility cases passed in Chromium, Firefox and WebKit. Scratch HTML without lang, h1 or reduced-motion matching failed axe html-has-lang, heading and media checks respectively. Automated WCAG rules only, not a manual conformance assessment.
- L6: Full Playwright suite 87 passed, 10 existing skips. Independent verifier unable to launch Chromium in isolated HOME; parent reran the same 10 Chromium cases successfully. Native review review-d2f511ec207f5265 approved. Follow-ups: independent stage bounds, reduced-motion poster pixel checks, tab order, clarify canvas and observation window comments. Not published.
