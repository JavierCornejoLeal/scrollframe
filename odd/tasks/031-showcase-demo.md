# Demanding clips and product demo
Local work on published 0.6.0 behavior; variant C stays in scratch. Clips are stock footage kept out of Git.
## Specs
- S1 “hagamos videos mas exigentes con unas zapatillas pero no en fondo negro con algun fondo”
- S2 “o algo tipo de un bosque de cerca con lluvia que se note mas para ver bien todos los frames y asi poder deciridir”
- S3 “y continuamos con la demo venga” — demo offered: “Video nítido a pantalla completa, con textos que entran y salen según el scroll”
## Tasks
- [x] T1 S1–S2 Pick, download and encode a sneaker clip and a rainy forest clip · parent, scratch
- [x] T2 S1–S2 A/C comparator with both clips, checked in three browsers · parent, scratch
- [x] T3 S3 Full-screen product demo with scroll-timed texts · parent
## Log
- L1: si, dilo hagamos videos mas exigentes con unas zapatillas pero no en fondo negro con algun fondo, o algo tipo de un bosque de cerca con lluvia que se note mas para ver bien todos los frames y asi poder deciridir, y continuamos con la demo venga
- L2: 030 L9 closed C as not shipped after the phone; the user reopens the A/C judgment with harder footage.
- L3: Clips (Pexels, 4K): runner 3209242 (9.3 s, brick path, sun patches) and forest 15414910 (11.7 s, camera moving through wet leaves; drops on leaves, not falling rain). CLI 0.6.0 defaults: 140 and 176 frames, four sets plus light sets; desktop 7.8 and 9.9 MB.
- L4: A/C comparator, same scripted path (3.5 s forward, 2.5 s back, jump to 60%), 1440×810, desktop set, 24/24 runs in Chromium, Firefox, WebKit, one run per cell. Wrong-picture holds >50 ms, three browsers summed, A→C: slow link (5 Mbps, 100 ms) runner 46→14, forest 79→66; fast link (50 Mbps, 30 ms) 1→0 per run in both. A blend counts as the asked picture here, so this does not measure its quality. An earlier partial run used a hold counter that included resting time and was discarded.
- L5: Side by side with the real frame, a span-4 blend of the runner shows doubled feet and legs and drops lose definition in the forest. The phone moved too little to reveal it. Recommendation: do not ship C.
- L6: Demo page uses published @scrollframe/element 0.6.0 unmodified; captions timed only with CSS from --sf-progress; static captions for reduced motion, Save-Data and no JS. Checked at 7 scroll points on Chromium 1440 and 390 wide, Firefox 1440, WebKit 390: one caption at a time, no overflow, no failed requests; reduced motion shows all six captions. Port 4190 is on the browsers' blocked list (Firefox refuses it); served on 4191. Archivo font vendored with its OFL license.
- L7: Local and untracked: .worktrees/vitals-027/showcase-demo/ (demo, comparator, ghost-*.jpg).
