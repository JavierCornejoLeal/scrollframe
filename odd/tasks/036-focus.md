# Choose what phones and tablets see
Branch feat/focus from origin/main. New optional CLI flag; without it nothing changes.

## Specs
- S1: "¿Se podria hacer aparte como un editor para pasar el video de escritorio a movil y a parte hacer los frames??" — this is its first step, agreed: "Seguiría con elegir el encuadre: decirle a la CLI qué parte del video se ve en móvil, en vez de cortar siempre el centro." / "dale"
- S2 (technical design, parent): `--focus <x>` says where across the video the important thing is. The crops for phones and tablets are centred on it instead of on the middle.
  - Values: a percentage of the width, `0%` (left edge) to `100%` (right edge), decimals allowed, the `%` optional; or `left` (0%), `center` (50%), `right` (100%). Two values separated by a comma are phone and tablet: `--focus 70%,60%`. One value is for both.
  - The crop window is centred on that point and moved just enough to stay inside the video: `left` keeps the left edge, `right` the right one. Its size does not change.
  - Default 50% gives exactly today's pixels, manifest and output text.
  - It moves only automatic crops, their light sets and their posters. Desktop, large and videos given with `--mobile`/`--tablet` are used whole and ignore it.
  - When nothing is cropped (portrait main video, or both screens with their own video) it goes on and says in one line that `--focus` had nothing to move.
  - With `--widths` it is an error that explains why (those sizes are not cropped). An invalid value is an error with an example.
  - The summary says where the crop was centred only when the flag was given. Retry commands repeat it. No manifest or player change.

## Tasks
- [x] T1 S1–S2 CLI option, crop, tests, help, READMEs, changeset · worker
- [x] T2 S1–S2 Real 4K video, before and after, PR · parent

## Log
- L1: quotes in S1.
- L2: The player still trims the sides of a 3:5 crop on narrower phones (a 390×844 screen shows about 77% of its width), from the middle. That can only hide something within about 4% of the edge of a 16:9 video.
- L3: Later steps, not here: show a wide subject whole over a background, the visual editor, and a crop that moves along the video.
- L4: T1 by a worker: RED 45 of 46, GREEN 506 CLI tests; every file of a run with `--focus 50%` is byte-identical to one without the flag.
- L5: T2 on the 4K house clip: `15%` puts the kitchen on the phone, where the default crop only caught the end of the island; `85%,60%` moved phone and tablet apart; desktop frames identical.
- L6: A decimal comma (`70,5%`) reads as two values; the summary line shows it.
