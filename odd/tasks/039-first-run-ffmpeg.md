# First run without a stop at ffmpeg
Branch fix/first-run-ffmpeg from origin/main (0.11.0). Risk: item 5 (downloads and runs a program), item 2 (npm blocked that script on purpose).

## Specs
- S1: "Arreglar ese primer uso. Es lo que más gente va a notar." / "¿Empiezo con eso?" — "Sigamos"
- S2 (technical design, parent) In a terminal: when the bundled ffmpeg is missing, none was given (`--ffmpeg`, `FFMPEG_PATH`) and none works on PATH, the CLI asks before doing anything else, for the ordinary command and for `edit`:
  ```
  Scrollframe reads videos with ffmpeg, which is not on this computer: npm blocked its download.
  Download it now from github.com/eugeneware/ffmpeg-static? (Y/n)
  ```
  - Enter, y or yes: downloads it and carries on with what was asked, without repeating the command.
  - n, Ctrl+C or the end of input: nothing is downloaded or changed; prints the other ways and ends with the exit code a cancelled run has today.
  - The person decides each time: never download without that answer, also with `--yes`, and never change npm's configuration.
- S3 (parent) The download is ffmpeg-static's own `install.js`, run with this Node and without a shell: same source, version, proxy and mirror variables. It goes to a temporary file next to its place and is moved there only when complete and able to answer `-version`; a failure, a cut connection or Ctrl+C leaves no half file that a later run would take as good. Its progress is shown.
- S4 (parent) If it cannot be downloaded or written there (no network, read-only folder, unsupported platform), one plain sentence says why, then the other ways. Exit code 2.
- S5 (parent) Without a terminal (CI, scripts, an agent): as today, no question and no download, exit code 2. The commands it prints are the ones to copy: they include `edit` when that was used, and the arguments given, quoted like the retry commands; with something that cannot be quoted, `<video>` as today.
- S6 (parent) When ffmpeg is there, nothing changes: no question, no extra output, no extra process that can be noticed.

## Tasks
- [x] T1 S1–S6 with tests, README and changeset · worker
- [x] T2 S1–S6 Real npm 12, check, review, PR · parent

## Log
- L1: "Sigamos". Found in the clean install of 0.11.0: npm 12 blocked ffmpeg-static, `edit` stopped with exit 2, and the suggested command lacked `edit`.
- L2: T1 by a worker: RED 38 of 41, GREEN 677 CLI tests; real npm 12.2.0 with scripts blocked and no ffmpeg: Enter downloads and makes the frames, n and Ctrl+C leave nothing, `edit` without a terminal prints a command with `edit`. Found: install.js exits 0 with half a file when the connection is cut, so completeness is checked apart.
- L3: Parent, packed CLI with npm 12, no ffmpeg on PATH, pseudo-terminal: `edit` + Enter downloads and opens the editor; Ctrl+C ends clean. Native review approved; both suggestions done: the final move waits for an antivirus on Windows, and the e2e test waits for the CLI to end.
