# Web vitals with and without Scrollframe
Branch perf/web-vitals-resume from 55f26b9. Worktree .worktrees/vitals-027. Measure first; any change only with evidence.
Risk: none for measurement; a CI gate would be item 5.

## Specs
- S1: "Medir LCP, CLS e INP con y sin Scrollframe y comprobar que el componente no introduce desplazamientos de diseño." (ROADMAP.local.md, sección 2, "Medir antes de fijar límites")
- S2: "Continua con todo me voy a duchar jeje" / "sigue con las siguientes tareas y cosas pendientes basicamente si surgen problemas lo añadiras en roadmap y la atacaras antes de avanzar" (standing instructions)

## Tasks
- [x] T1 S1 Map what the browser e2e already checks (layout shift, poster, LCP element) and how to measure LCP/CLS/INP in the fixture · explorer · see L2
- [x] T2 S1 Measure LCP, CLS and INP on the same page with Scrollframe and with a plain image/video equivalent, in 3 engines where the APIs exist, desktop and mobile, fast and slow link · parent · scratch, evidence 5a0dcc9
- [x] T3 S1 Record results; add a regression check if a stable, meaningful metric emerges; fix any shift found · parent · 5a0dcc9

## Log
- L1: "Continua con todo me voy a duchar jeje". Parent picked the next open measurement item of section 2 after closing the CI and test-stability problems.
- L2: T1 map. e2e/fixture/tests/sequence.spec.mjs:136-212 "Core Web Vitals (Chromium APIs)", skipped outside Chromium: LCP is the overlay `h1` or the poster (never a frame) and < 2500 ms; with a smaller poster the LCP becomes the poster; CLS < 0.01 while scrolling to 0.3/0.6/1 after all frames load. No INP/Event Timing and no long-task check exist; Firefox (LCP since 122) is not covered. Poster: `<img>` with width/height, absolute fill inside a sticky 100svh stage (poster.ts:30, 60-93), canvas is also an absolute fill (react index.tsx:112), so poster load and canvas swap cannot shift layout by construction. README:50 still says "The poster is the LCP", which is inaccurate for a full-bleed poster (Chromium treats it as background; the h1 is the LCP) — noted earlier in 003-e2e-ci.md:27. No page without Scrollframe exists; long-sequence.mjs has a reusable throttled server (createLink, not exported).
- L3: T2 plan (parent). Scratch only, in a prepared e2e project: control page with the same stage, overlay h1 and poster `<img>` but no engine, vs the fixture page with Scrollframe (React `/` and plain `/plain.html`). Measure per engine what its APIs allow: LCP (time, element), CLS during load and scroll, INP approximation from Event Timing (clicks and key presses while scrolling), long tasks. Profiles: desktop fast and mobile slow (Chromium CDP 5 Mbps / 100 ms). Several runs each.

- L4: "OKay, pero al hacer lo de release se han skippeado directamente lo de macos\n\nMira eso y aparte pues nada seguimos con lo sugerido que debemos de ir mirando y comprobando". Release 52052250624 passed required Mac checks. Resume T2.
- L5: 9/9 existing Chromium checks passed. Worker stalled without edits. Parent prepared matched controls and checkpoint.mjs + report.mjs in /var/folders/k9/247tc4717njbmftlm43lb49c0000gn/T/gpoKxbGk/tmp.GnS5G9RvKQ/consumer/. 3 repeats x 3 engines x 2 profiles x 2 frameworks x 2 states. Shared createLink for mobile 5 Mbps/100 ms. Vite preview probe timed out, static HTTP worked. Mac DarkWake interrupted two attempts and a third sample exceeded duration limit. Job 17 waits for sustained wake, resumes complete.jsonl, excludes interrupted samples.
- L6: Job 17 finished 72 valid samples; 9/9 Chromium baseline tests passed. Mobile React median LCP delta +30 to +36 ms. H1 was LCP throughout. Chromium CLS and long tasks zero. Event Timing is a lab proxy, not field INP.
- L7: 5a0dcc9 documents 12 checked median pairs and corrects README. No layout shift to fix. Keep existing checks; no new threshold from three synthetic repeats. Next: compare compressed transfer before engine changes.
