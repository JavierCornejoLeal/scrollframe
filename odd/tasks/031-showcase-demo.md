# Demanding clips and product demo
Local work on published 0.6.0 behavior; variant C stays in scratch. Clips are stock footage kept out of Git.
## Specs
- S1 “hagamos videos mas exigentes con unas zapatillas pero no en fondo negro con algun fondo”
- S2 “o algo tipo de un bosque de cerca con lluvia que se note mas para ver bien todos los frames y asi poder deciridir”
- S3 “y continuamos con la demo venga” — demo offered: “Video nítido a pantalla completa, con textos que entran y salen según el scroll”
- S4 “quizas seria mejor algo que no este en movimiento tan rapido pondriamos otra cosa” (runner frames are blurred when the scroll stops) and “el primer video es como raro esta como mal grabado”
- S5 “lo que busco son productos de video que la gente utilizaria en una pagina web, como por ejemplo presentacion de una casa que con el video te la muestran” “o de algun producto tipo objeto y se van moviendo de lado a lado y se va poniendo texto para ir explicando que es como una cerveza o por ejemplo un cafe o algo asi con algun efecto elige tu”
- S6 “nose si es mejor ponerlo ahi directamente [playground] o lo hacemos aqui aparte como una demo real y luego ya si la gente quier ver tipo en cada framework para probar realmente como funciona lo vemos”
## Tasks
- [x] T1 S1–S2 Pick, download and encode a sneaker clip and a rainy forest clip · parent, scratch
- [x] T2 S1–S2 A/C comparator with both clips, checked in three browsers · parent, scratch
- [x] T3 S3 Full-screen product demo with scroll-timed texts · parent
- [x] T4 S4–S5 Three slow, sharp clips: house, beer, earbuds · parent, scratch
- [x] T5 S5 One page per example with explaining texts, plus an index · parent
- [x] T6 S6 Keep it separate from the playground and link both · parent
- [x] T7 S5 Replace the earbuds with an unbranded turning object · parent, scratch
- [x] T8 S6 Standalone site ready to publish (sources, checks, credits, light media) · parent
## Log
- L1: si, dilo hagamos videos mas exigentes con unas zapatillas pero no en fondo negro con algun fondo, o algo tipo de un bosque de cerca con lluvia que se note mas para ver bien todos los frames y asi poder deciridir, y continuamos con la demo venga
- L2: 030 L9 closed C as not shipped after the phone; the user reopens the A/C judgment with harder footage.
- L3: Clips (Pexels, 4K): runner 3209242 (9.3 s, brick path, sun patches) and forest 15414910 (11.7 s, camera moving through wet leaves; drops on leaves, not falling rain). CLI 0.6.0 defaults: 140 and 176 frames, four sets plus light sets; desktop 7.8 and 9.9 MB.
- L4: A/C comparator, same scripted path (3.5 s forward, 2.5 s back, jump to 60%), 1440×810, desktop set, 24/24 runs in Chromium, Firefox, WebKit, one run per cell. Wrong-picture holds >50 ms, three browsers summed, A→C: slow link (5 Mbps, 100 ms) runner 46→14, forest 79→66; fast link (50 Mbps, 30 ms) 1→0 per run in both. A blend counts as the asked picture here, so this does not measure its quality. An earlier partial run used a hold counter that included resting time and was discarded.
- L5: Side by side with the real frame, a span-4 blend of the runner shows doubled feet and legs and drops lose definition in the forest. The phone moved too little to reveal it. Recommendation: do not ship C.
- L6: Demo page uses published @scrollframe/element 0.6.0 unmodified; captions timed only with CSS from --sf-progress; static captions for reduced motion, Save-Data and no JS. Checked at 7 scroll points on Chromium 1440 and 390 wide, Firefox 1440, WebKit 390: one caption at a time, no overflow, no failed requests; reduced motion shows all six captions. Port 4190 is on the browsers' blocked list (Firefox refuses it); served on 4191. Archivo font vendored with its OFL license.
- L7: Local and untracked: .worktrees/vitals-027/showcase-demo/ (demo, comparator, ghost-*.jpg).
- L8: User feedback 2026-12-27, quoted in S4–S6, with a screenshot of a motion-blurred shoe frame. The runner/forest page is superseded.
- L9: 44 more Pexels clips searched, 30 downloaded and viewed. Chosen: 7578540 (house glide), 5538050 (glass filling), 9636767 (earbuds case turning and opening). Coffee 8608578 rejected: falling beans are blurred. Playground stays the plain per-framework test bench (its owner asked for no texts there); the showcase is a separate page that links to it.
- L10: Pages: index, house, beer, earbuds, each with its own style and texts tied to what is on screen; footer with the CLI command, a link to the live playground for frameworks and the Pexels source. Published element 0.6.0, no engine changes. House clip colour-corrected and cropped (its raw grade was dull and violet) and cut from 23.7 to 14.1 MB (180 frames, quality 72). Desktop sets: house 14.1 MB, beer 6.9 MB (175 frames), earbuds 2.7 MB (290 frames).
- L11: Checked at 5 scroll points per page on Chromium 1440 and 390, Firefox 1440, WebKit 390: at most one text visible and fully inside the screen, no overflow, no failed requests; reduced motion shows every text; index images and links. Stills viewed at full size are sharp. Not checked on a real phone or over a real network.
- L12: Open before publishing: the earbuds are recognisably an Apple design; on portrait phones the beer glass is cropped so its shape is lost; hosting and repository undecided. Local, untracked: .worktrees/vitals-027/examples-demo/.
- L13: "Vale me han gustado metele caña" — answers the offer "busco un reemplazo para los auriculares y los preparo para publicar en una web propia, separada del playground".
- L14: Earbuds replaced by burger 8879542 (portrait clip, one full turn, no brand); text beside it on desktop, above it on phones. Canon camera, Polaroid-style camera and a 1080p ring rejected.
- L15: New local repository ~/Desktop/Proyectos/scrollframe-examples (branch main, one commit, no remote): scripts/media.sh rebuilds frames from the Pexels URLs, scripts/build.mjs writes the pages, test/pages.mjs checks 5 scroll points per page in Chromium (desktop and phone), Firefox and WebKit plus reduced motion; all passed after a clean npm ci. public/ (176 MB, all sizes) is generated and ignored. npm 12 blocks ffmpeg-static's installer, so package.json allows only that one.
- L16: Not published. Pending: owner's go-ahead for a public GitHub repository and a Vercel project. A 17-minute test run was the Mac sleeping (pmset log), not the pages.
- L17: Owner's decision: no fourth repository; the examples go into scrollframe-playground and the web roadmap is handled there; the documentation library will be its own repository later. Handoff with tested code: ~/Desktop/Proyectos/scrollframe-examples/TRASPASO.md (commit e32d1ca, no remote). Demo folders removed from this worktree; nothing from the demo reached main or npm. What stays here is the A/C comparison: variant C is not shipped (L4-L5).
