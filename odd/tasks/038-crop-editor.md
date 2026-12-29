# Local crop editor
Branch feat/crop-editor from origin/main (4a4643b, 0.10.0). New optional subcommand of the CLI; every existing command stays as it is.
Design: `design/crop-editor/01-frames-on-the-video.html` (repo root, untracked). Risk: items 1 and 2 (writes files from requests made to a local HTTP server).

## Specs
- S1: "¿Se podria hacer aparte como un editor para pasar el video de escritorio a movil y a parte hacer los frames??"
- S2: "Implement the design artboard design/crop-editor/01-frames-on-the-video.html" / "Use the artboard as the visual spec: map its parts to the project's existing components and styles, and do not copy the artboard HTML verbatim."
- S3 (user's questions of 2026-12-29, agreed with "Dale, tienes razon me parece correcto metele caña"): it runs on the user's computer from the CLI, in this repository; the frames go straight into the project; it can also give the edited video; it proposes a crop to start from.
- S4 (technical design, parent) Command.
  - `npx @scrollframe/cli edit <video> [options]`. Only `edit` as the first argument **followed by a video** is the editor; `scrollframe edit` alone keeps meaning a video called "edit".
  - Accepts `--focus` (start there instead of the suggestion), `-o`, `--base-url`, `--frames`, `--quality`, `--lossless`, `--no-light-sets`, `--ffmpeg`, `--force`. Refuses, with a message that says why and exit code 2: `--widths`, `--mobile`, `--tablet` (nothing to crop) and `--yes`, `--framework`, `--name`, `--no-install` (it only makes frames and videos).
  - Without `-o`, the frames go to the folder and URL the CLI would suggest for this project (`planScaffold`); if there is no clear suggestion or the project cannot be read, to the usual default. It changes no other project file.
  - Prepares the preview, prints the address and opens the browser in an interactive terminal; elsewhere it only prints it. Failing to open the browser is not an error.
  - A video that needs no crop on either screen: says so and gives the ordinary command, exit code 2, no server.
  - Ends when the page has been closed for a few seconds (a reload does not count) and nothing is being generated, or with Ctrl+C. Exit 0 if something was generated; otherwise "Nothing was changed." and 1. After frames it prints how to set the project up, as the CLI already does for frames only.
- S5 (parent, simplified after L3 and L4) Page: **one frame at a time**. The video with only the chosen screen's frame, starting at the suggestion, the rest darkened; beside it, the exact result on the phone **and** on the tablet, both always visible. There is no switch: each result is the button that chooses it, and the chosen one is clearly marked; Play and a position slider over evenly spaced preview images; Suggested and Centre; one checkbox, "Also save the cropped videos"; Generate, with progress and result.
  - Frames are always made. The equivalent terminal command is not in the page: the CLI prints it after generating, built with the retry commands' quoting; running it gives the same frames.
  - The frame is a slider: arrow keys move 1%, with Shift 5%. Works at 390 px wide, with touch, visible focus, WCAG AA contrast. Play does not start alone.
  - The frame shows what a common screen sees (390:844 and 3:4); it cannot leave the range in which the real crop (3:5 and 4:5) moves, so the value always equals `--focus`.
  - A screen that needs no crop says it uses the whole video. When the suggestion is the centre, Suggested is not shown.
  - UI text in English, plain and little. No external requests.
- S6 (parent) Suggestion: from the preview images, per screen. For each column, the sharp detail above the image's own 90th percentile, each image weighing the same; best window with weight falling off to its sides and a mild preference for the centre; used only when it gains more than 25% over the centre, otherwise the centre. It is a suggestion, never applied by the ordinary command.
- S7 (parent) What Generate writes.
  - Frames: `generateSequence` with the chosen focus: byte for byte what `--focus` gives.
  - Cropped videos: `<name>-phone.mp4` and `<name>-tablet.mp4` next to the video, the same crop as the frames, full height, H.264 yuv420p, visually lossless, with its sound if it has any, ready for the web (faststart). Only for screens that are cropped. Written to a temporary file and moved into place when complete; a failure or Ctrl+C leaves nothing half-written. Never the input file.
  - If a sequence or one of those videos already exists and `--force` was not given, nothing is written: the page names what is there and offers "Replace". What this same session wrote is replaced without asking. `blockOverscroll: true` is kept, as with `--force`.
  - A failure is shown in the page in plain words and in the terminal; one can adjust and try again. One generation at a time.
- S8 (parent) Safety: listens only on 127.0.0.1, free port, random token in the address; refuses any other Host or Origin; changes only through POST with JSON; the page sends numbers and yes/no values, never paths; strict CSP; small body limit.
- S9 (after L6–L8) Move while scrolling, off by default: per screen, a Start and an End position; the crop goes from one to the other along the frames. Real picture only, nothing filled. CLI: `--focus 26%-74%`, also per screen (`26%-74%,50%`). Frames, light sets, poster and cropped videos follow it.
- S10 (after L6–L8) Zoom out, off by default, **with a limit worked out for each video, screen, position and edge; nobody can go past it**, in the page or in the CLI: "no podemos dejar este producto hacer ese zoom y se quede mal" / "La idea que siempre se vea correcto de alguna manera". When in doubt, no zoom.
  - Test for each edge (top, bottom): over preview images 640 px wide, continue an inner row (12% inside) out to the real edge and compare with what is really there. Two measures, each the 80th percentile over the images: colour error (mean of the column mean and the 90th percentile column) and vertical texture lost. Allowed gap 15% of the height at error <= 6 and texture <= 1.1, falling to 0 at 12 and 1.8; under 3% counts as 0. The area looked at is everything the widened window can show, along its whole movement.
  - Only edges that pass are extended, so the picture may sit at the bottom with the gap only on top. Filling: the picture's own edge row, slightly softer outwards, after trimming about 1% of the edge (black lines).
  - Page: the slider ends at the limit; at 0 it is replaced by a short sentence that says why and points to Move while scrolling. Moving the frame lowers the zoom if the new place allows less. CLI: `--zoom-out <0-30%>` per screen; more than allowed is lowered and said.
  - Before release: check on at least 20 clips never used to choose these numbers; any visibly wrong one tightens the rule.

## Tasks
- [x] T1 S1–S8 Editor with tests, help, READMEs, changeset · worker
- [ ] T2 S1–S8 Real videos, comparison with the artboard, independent check, review, PR · parent
- [ ] T3 S9–S10 Frame that moves while scrolling and limited zoom out, generator and editor, after T1 · worker
- [ ] T4 S10 Check with at least 20 new clips · parent

## Log
- L1: "Implement the design artboard design/crop-editor/01-frames-on-the-video.html" (sent from the canvas: direction 1 chosen; 02 stays as the alternative).
- L2: Automatic detection was tried on 40 clips it was not tuned on: it moved 14, clearly better in about 4 and clearly worse in about 3. That is why it only suggests.
- L3: "que sea lo mas sencillo posible" / "quizas aveces rentaria quitarle zoom o hacerlo mas pequeño" / "Minimapa quitalo, y directamente la idae que aparezca solo un recuadro, aparecera lo que sugieres, y luego que la gente lo puda obviamente movery poder ver el resultado del video exacto" / "quiero que sea facil de usar basicamente". Comments, minimap and canvas belong to the design tool, not to the editor. S5 rewritten; zooming out is shown to the user as a prototype before it is specified.
- L4: "quizas molaria mas que se vieran en la misma pantalla como queda lo de tablet y mobile??" S5 changed. Zoom out: the blurred copy as filling looked wrong ("queda algo raro"); another filling is being tried in the prototype.
- L5: Zoom-out prototype (scratch `one/index.html`): instead of a blurred copy of the whole picture, each gap continues the picture's own edge row, softer the further it goes (rows of full, 40 and 9 px width crossfaded), after trimming about 1% of the edge because some videos carry a black line there. No ghost of the subject, and the glass looks whole. Waiting for the user's opinion before it becomes T3 (generator, manifest sets and editor).
- L6: "sigue viendose tipo borroso tanto arriba como abajo" with the zoom at 26%: three quarters of that screen did not exist in the video, so no simple filling can hide it. Prototype changed: zoom out stops at 70% of the height, and "Move while scrolling" takes the frame from a Start to an End position, so a wide scene is seen without inventing anything.
- L7: "De acuerdo, pero no podemos dejar este producto hacer ese zoom y se quede mal, entonces pondriamos un limite o algo" / "La idea que siempre se vea correcto de alguna manera para que simplemente quede lo mas correcto posible con los recursos de los que se disponen basicamente"
- L8: "Esto es una demo pero la gente lo usaria entonces simplemente tener esos videos al 100% no garantiza que luego un usuario lo pruebe y le funcione correctamne". Tried on 49 clips (phone, centred): first rule allowed zoom in 23, two clearly wrong (track 8533121 lost its texture, amber bottle 5538185 lost its outline). Added the texture measure and a sharper filling: 20 allowed, no clear failure, slight marks in 11707806 and 8533121; S10's numbers are stricter still and leave both out. These clips were used to choose the numbers, hence T4.
- L9: T1 by a worker: 567 CLI tests, 6 browser tests in three engines, 13 existing commands identical to 0.10.0 except HELP. Parent, on the 4K house clip: ready in 1.9 s, frame dragged, 235 frames and both videos (1296x2160, 1728x2160) written, exit 0 on closing the page.
