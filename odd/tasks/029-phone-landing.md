# Phone landing comparison
Local experiment on Scrollframe 0.6.0 and three scratch variants. No engine edits.
## Specs
- S1 “Venga dale” — “comparar sobre este mismo vídeo las cuatro configuraciones de fluidez (actual, 2, 4 y 8 fotogramas) para comprobar si las diferencias que medimos son realmente perceptibles con un producto real.”
## Tasks
- [x] T1 S1 Run the paired phone benchmark · parent, scratch
- [x] T2 S1 Verify replay and document tradeoffs · parent, L4–L6
## Log
- L1 Venga dale
- L2 Max Laurell, Pexels 9558109. CLI output: 769 frames. Profile: phone 390×844, DPR 2, shared 5 Mbps, 100 ms. Same input in all arms. No publication.
- L3: 24/24 real clip runs passed. Two rounds per browser with order reversed, 30 jumps per arm. Unmodified 640×360 mobile WebPs; drawImage source matched by decoded object identity per animation frame. Baseline report mode since synthetic thresholds are for different footage. All 120 endpoints reached, no backward changes.
- L4: Default / 2 / 4 / 8: median arrival ~341/342/341/341 ms. Stall gaps over 50 ms: 12/12/6/6; easing gaps over 50 ms: 27/28/25/26. Longest hold 150/150/102/101 ms. Jump requests 395/395/335/341. Peak live Chromium bitmaps 25 throughout.
- L5: Targets 576, 96, 705, 384, 24. Cap 4 reduced first arrival 268–282 to 133–144 ms; no other paired gain over 50 ms. First landing moved four frames instead of one in all six runs. Final-step mean pixel count with absolute 8-bit grayscale difference >=16 rose from 451 to 807 across 30 jumps. Not a user perception score. Cap 8 did not improve on 4 here. Keep 0.6.0 unchanged pending visual judgment.
- L6: Local phone-demo/phone-comparison.mp4 (first Chromium round, sampled draw calls, 60 fps, forward/reverse/jumps then jumps at quarter speed, 300 ms endpoint holds for presentation). Decoded successfully; checked 5.32 s and 9 s, HTTP 200. No media committed.
