# One video per screen
Branch feat/source-videos from origin/main. New optional CLI flags; one-video runs stay byte-for-byte the same command and output rules.

## Specs
- S1: "lo ideal y perfecto seria eso que la gente tenga tanto un video de movil como de escritorio y de tablet para poder hacer bien los frames, pero debemos de dar esas 2 opciones para asi la gente que le de algo mas de pereza o no tenga esos recursos pueda utilizarlo"
- S2: "Despues en la parte 2, perfecto lo que tu comentas dejar las dos opciones"
- S3 (technical design, parent): `scrollframe <video> [--mobile <video>] [--tablet <video>]`. The positional video stays the main one (desktop and large).
  - A screen with its own video gets its set from that video, whole and never cropped, replacing the automatic crop of the same name. A screen without one is derived from the main video exactly as today.
  - The set keeps the name, folder and selection rule (viewport and aspect limits) of the crop it replaces, so the player needs no change; only width and height come from the new video. Never upscale; cap at the size and quality that crop has today, even dimensions as today.
  - When today's plan would have no such set (for example a portrait main video), `--mobile`/`--tablet` still produce it, with the same selection rule, and the main sets keep covering every other screen.
  - All sets share `frameCount`. When automatic, it is the smaller of the count decided from the main video as today and what every other video really has, with one line saying which video set it; an explicit `--frames` that a video cannot give is an error. Each other video is sampled evenly over its own whole duration to exactly that count. If durations differ by more than 10%, say so in one line: the scenes may not match.
  - If a source cannot give the exact count, fail with a clear message before replacing any existing output.
  - Warn, do not fail, when the shape does not suit the screen: a mobile video wider than tall, or a tablet video wider than 4:3. The warning names the file, its size and the flag.
  - Light sets, posters, `--quality`, `--lossless`, `--force`, cancel (Ctrl+C) and cleanup behave for these sets as for the others.
  - `--mobile`/`--tablet` with `--widths` is an error that explains why (`--widths` makes three uncropped sizes of one video). A missing or unreadable file names the flag.
  - Retry or suggested commands the CLI prints include the new flags. The summary shows which video each set came from only when there is more than one.

## Tasks
- [x] T1 S1–S3 CLI options, planning, generation, tests, help, READMEs, changeset · worker
- [x] T2 S1–S3 Real videos end to end in the browser, PR · parent

## Log
- L1: quotes in S1 and S2.
- L2: Out of scope, in the local roadmap: choosing the crop position, and the local editor.
- L3: T1 by a worker in two rounds: RED 25 of 26 failed, then 2 for the lowered count; GREEN 459 CLI tests. The parent replaced "too few frames is an error" with an automatic lower count: people without matching clips should not have to deal with numbers.
- L4: T2 with real 4K clips, a landscape beer (23 s) as the main video and a portrait burger (29 s) for phones: 350 frames in all eight folders, 124 s in total. Desktop, tablet and phone viewports in Chromium, Firefox and WebKit each requested only their own set; the phone showed the burger uncropped, tablet and desktop the beer.
- L5: Cost: each extra video is decoded once more to count its frames.
