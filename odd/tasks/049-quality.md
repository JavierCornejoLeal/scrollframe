# Say how close to the video the frames are, and let them be closer
Branch feat/quality from origin/main (0.13.0), for 0.14.0. Risk: item 3 (T3 changes who gets the lighter sets), item 6 (fluidity with 4K frames).

## Specs
- S1: "Me gustaria saber cuanta calidad se pierde del video porque algo de calidad si he notado que se pierde en relacion al video" / "Eso deberia tambien de aparecer dentro de los resultados". The command says it for every size when it ends, next to its weight.
- S2: "Porque tambien quiero ver los de 2k o 4K si hemos hecho" and the option chosen: «Sí, pero opcional. Una opción del comando, por ejemplo --4k. Sin ella todo sigue igual: HD y 2K.»
- S3 (rewritten, see L6) The limit stays at 5 Mbps: below it, full frames bring stutters. Instead, S9: the option chosen: «Sí, en la 0.14.0. La versión sale con todo junto: informe de calidad, --4k y nítido al parar. Hay que tocar el motor, medirlo bien y usar el margen de tamaño que aprobaste, además de subir un poco el del motor.»
- S4 (parent) The figure is VMAF, 0 to 100, as strict as it gets: still pictures, without the allowance it makes for movement. Each size against the same size before compressing; a lighter set against the size it replaces. A few frames spread over the video, in a few seconds. Written as `quality 94/100`, and one line that says what it means. If the ffmpeg in use cannot measure it, or it fails, the command says nothing about quality and ends as always, with exit code 0.
- S5 (parent) `--4k` adds one full frame set of up to 3840 px wide for landscape screens that need it (MacBook, 4K monitors); the runtime already picks by the pixels of the screen. Never upscaled: if the video is not clearly wider than 2560 px, it says so and goes on without it. Works with `edit`, `--focus`, `--mobile`, `--tablet`; refused with `--widths`, which already takes 3840. It gets its lighter set like the others.
- S6 (parent) Without `--4k`, the files are byte for byte those of 0.13.0, and the exit codes do not change.
- S7 (parent) Before shipping: fluidity and memory with 4K frames against 2K, measured. If they are clearly worse, the user decides again.
- S8 (parent) Help, README, docs/reference.md (a test checks it), release notes. Real figures of quality in the docs.

- S9 (parent) Sharp at rest. While the scroll moves, the engine draws the lighter frames; once it stops, it shows the frame on screen in full quality.
  - Pairs: with a light set in use, its base. With a full set over 2560 px wide chosen for the screen (that of `--4k`), the next full set is used while moving and the wide one at rest. Only in manifests whose sets are picked by the pixels of the screen (`maxAspectRatio`); `--widths` is as before. `lightSets: "never"` and fast links on other screens: nothing changes, no extra request.
  - When: the sequence has settled, nothing has moved for about 150 ms, its frame is drawn and the tab is visible and near. One picture at a time, only the one on screen. It never delays the others: before the visitor first scrolls, only when no other download is in progress. Nothing under reduced motion, Save-Data, or without connection.
  - Moving again cancels it at once, and the next frame is drawn as always. A failure is silent and is not retried until the next stop; it does not count for the retries of the others.
  - To the eye: no flash, no jump, no empty canvas; the canvas takes the size of what it shows in the same task as it draws. `onProgress`, `onReady`, `--sf-progress` and the events are as before.
  - Memory: one picture more, freed when moving.
- S10 (parent) Size limits: element up to 12300 B (approved 2027-01-01); core from 8700 to at most 9200, saying what it buys. React within 1250.

## Tasks
- [x] T1 S1, S2, S4-S6, S8 | worker | command
- [x] T2 | parent | measure 2-5 Mbps and 4K, see L6
- [x] T3 S9, S10 | worker | engine, tests, docs of the engine
- [x] T3b S9 | parent | the same measurements again, and by eye
- [x] T4 | parent | verification, review, PR

## Log
- L1: Measured with 0.13.0 on three 4K clips (house, beer, burger), 12 frames, VMAF on still pictures: compression alone 90-94; lighter sets 70-85; a 3024 px screen with the 2560 set 79.0 and 85.4, with 3840 94.8 and 94.2; a 3840 px screen 75.8 and 83.7 against 93.6 and 92.9. A 3840 frame weighs 1.85 times a 2560 one. WebP 92 instead of 84: about 2 points for twice the bytes. Colours match within 3 levels of 255.
- L2: With frames far apart and movement counted, VMAF gives 97-99 to the same pictures: too kind, not used.
- L3: "De acuerdo, me parece muy buena eleccion si esto es asi", about HD and 2K by default.
- L4: The worker stalled while the computer slept; the parent finished T1. VMAF gives 97.428 to any still picture compared with itself, so the figure is divided by that: 100 is identical. L1 becomes: compression 92-96, lighter sets 71-86, MacBook 81 and 87 with 2560, 97 and 96 with 3840.
- L5: The whole house (235 frames) with 0.13.0 and this one without --4k: 1889 files, byte for byte the same. 79 s and 88 s; with --4k 153 s, and the folder of that size weighs 55.1 MB against 31.0 of `large`.
- L6: Measured in Chromium 159 with the house, 5 s sweep from top to bottom after 3 s, median. Distinct frames drawn, full / light: phone 3 Mbps 19/51, 4 Mbps 28/78, 8 Mbps 75/146; desktop 3 Mbps 14/28, 4 Mbps 23/59, 8 Mbps 59/125. So lowering the limit brings stutters, which was the condition of the option chosen. MacBook 2560/3840: local 230/230, 50 Mbps 213/150, 20 Mbps 118/63; decoded pixels 162 and 232 MB at most; 13 and 28 ms to decode one.
- L7: T3 by a worker, all in core: 414 tests in core, element and react; sharp.spec.mjs in the three browsers; canvas never empty in 7534 samples. Core 9183 of 9200 B, element 12262 of 12300. Accepted: `lightSets: "never"` still pairs 2560 with 3840; in light mode a 4K screen moves with `4k-light`; the wide picture is freed as soon as it is drawn.
- L8: Same measurement as L6, before and after. MacBook with --4k: 50 Mbps 152 -> 218 distinct frames, 20 Mbps 61 -> 117 (the 2560 set alone: 213 and 118); decoded pixels 232 -> 181 MB. Lighter sets at 2, 3 and 4 Mbps, phone and desktop: no difference beyond noise. Wide picture after the last scroll event: 0.35-0.43 s on a local link, 1.0-1.6 s at 20 Mbps with --4k, 1.3-4.3 s at 4 Mbps.
- L9: On an unthrottled local link, Chromium reported a slow connection by itself once (it used `4k-light`): the browser's guess can be wrong, as suspected in S1.
- L10: Independent verification of 27b20e5: no blocker, no regression. Without a pair, 6000 random runs and 6.1 million events identical to 0.13.0; with one, 6000 more, the moving frames asked for at the same moments. Corrected from its advisories: a vertical video has light sets and no crops, so it stayed blurry at rest (test red before); two lines of the docs. Accepted: figures are left out if measuring takes over 20 s; a page scrolled past the section asks for one picture; a second Ctrl+C while measuring can leave its hidden folders.
- L11: Review of 76b95c3..b66786b approved, four advisories. Corrected: a figure from fewer pictures when one could not be read (test red before); Ctrl+C while it gets ready to compare stops both programs; asking again once back online was right and has a test. The list of sizes is now printed once the sequence is in its place, so a signal while measuring does not lose it: six older tests followed the new text or moment, without checking less.
- L12: 1178 tests. Delivery: one pull request, as the parts of 0.14.0 explain each other; about 1500 lines, of which two thirds are tests. Commits separate the command, the engine and the corrections.
