# Say how close to the video the frames are, and let them be closer
Branch feat/quality from origin/main (0.13.0), for 0.14.0. Risk: item 3 (T3 changes who gets the lighter sets), item 6 (fluidity with 4K frames).

## Specs
- S1: "Me gustaria saber cuanta calidad se pierde del video porque algo de calidad si he notado que se pierde en relacion al video" / "Eso deberia tambien de aparecer dentro de los resultados". The command says it for every size when it ends, next to its weight.
- S2: "Porque tambien quiero ver los de 2k o 4K si hemos hecho" and the option chosen: «Sí, pero opcional. Una opción del comando, por ejemplo --4k. Sin ella todo sigue igual: HD y 2K.»
- S3: the option chosen: «Solo con conexiones lentas de verdad. Bajar el límite de 5 a unos 2 Mbps, tras medir que no aparecen tirones entre 2 y 5.»
- S4 (parent) The figure is VMAF, 0 to 100, as strict as it gets: still pictures, without the allowance it makes for movement. Each size against the same size before compressing; a lighter set against the size it replaces. A few frames spread over the video, in a few seconds. Written as `quality 94/100`, and one line that says what it means. If the ffmpeg in use cannot measure it, or it fails, the command says nothing about quality and ends as always, with exit code 0.
- S5 (parent) `--4k` adds one full frame set of up to 3840 px wide for landscape screens that need it (MacBook, 4K monitors); the runtime already picks by the pixels of the screen. Never upscaled: if the video is not clearly wider than 2560 px, it says so and goes on without it. Works with `edit`, `--focus`, `--mobile`, `--tablet`; refused with `--widths`, which already takes 3840. It gets its lighter set like the others.
- S6 (parent) Without `--4k`, the files are byte for byte those of 0.13.0, and the exit codes do not change.
- S7 (parent) Before shipping: fluidity and memory with 4K frames against 2K, measured. If they are clearly worse, the user decides again.
- S8 (parent) Help, README, docs/reference.md (a test checks it), release notes. Real figures of quality in the docs.

## Tasks
- [x] T1 S1, S2, S4-S6, S8 | worker | command
- [ ] T2 S3 | parent | measure 2-5 Mbps, then the limit
- [ ] T3 S7 | parent | 4K fluidity and memory
- [ ] T4 | parent | verification, review, PR

## Log
- L1: Measured with 0.13.0 on three 4K clips (house, beer, burger), 12 frames, VMAF on still pictures: compression alone 90-94; lighter sets 70-85; a 3024 px screen with the 2560 set 79.0 and 85.4, with 3840 94.8 and 94.2; a 3840 px screen 75.8 and 83.7 against 93.6 and 92.9. A 3840 frame weighs 1.85 times a 2560 one. WebP 92 instead of 84: about 2 points for twice the bytes. Colours match within 3 levels of 255.
- L2: With frames far apart and movement counted, VMAF gives 97-99 to the same pictures: too kind, not used.
- L3: "De acuerdo, me parece muy buena eleccion si esto es asi", about HD and 2K by default.
- L4: The worker stalled while the computer slept; the parent finished T1. VMAF gives 97.428 to any still picture compared with itself, so the figure is divided by that: 100 is identical. L1 becomes: compression 92-96, lighter sets 71-86, MacBook 81 and 87 with 2560, 97 and 96 with 3840.
- L5: The whole house (235 frames) with 0.13.0 and this one without --4k: 1889 files, byte for byte the same. 79 s and 88 s; with --4k 153 s, and the folder of that size weighs 55.1 MB against 31.0 of `large`.
