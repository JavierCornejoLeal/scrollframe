# Never replace what is not Scrollframe's
Branch fix/keep-user-folders from origin/main (0.11.0). Risk: item 1 (it decides which of the user's files are deleted).

## Specs
- S1: "Se pueden borrar carpetas tuyas. Si en la carpeta de destino tenés una llamada mobile, tablet o desktop, Scrollframe la toma por suya aunque no lo sea. Con --force o Replace la reemplaza con todo dentro." / "empiezo por las carpetas" — "Dale pues continuemos con esto"
- S2 (technical design, parent) Only what is recognisably Scrollframe's is replaced, by its contents and not by its name:
  - `manifest.json`: a JSON object with the `frameCount` and `sets` of a sequence, also from older versions or edited by hand. Any other one (a web app's, for example) is the user's.
  - `mobile`, `tablet`, `desktop`, `large` and their `-light`: a real folder that has nothing but `frame-<digits>.webp` and `poster.webp` (and system litter: `.DS_Store`, `Thumbs.db`, `desktop.ini`). Anything else inside, a file or a link with that name makes it the user's. An empty folder can be used.
- S3 (parent) If a name the new sequence needs is taken by something of the user's, it stops before writing or extracting anything, with or without `--force`, exit code 2, and says what and how to go on: `public/mobile has files that are not Scrollframe's (photo.jpg), and the new frames need that name. Move them or choose another folder with -o.` For the manifest: `public/manifest.json is not Scrollframe's, and the new frames need that name. Choose another folder with -o.` A name the new sequence does not need (`large` for a small video) is left alone, as today.
- S4 (parent) Without `--force`, a real sequence is still refused with today's message. With it, or with Replace in the editor, a real sequence is still replaced whole, including old sets that the new one no longer has, and `blockOverscroll: true` is kept.
- S5 (parent) The editor says it when it starts, like the video inside the output, and never offers Replace for it.
- S6 (parent) The restore on failure still works: nothing of the user's is moved, not even for a moment.
- S7 (parent) Help and README say what `--force` really does.

## Tasks
- [x] T1 S1–S7 with tests, HELP, README, changeset · worker
- [x] T2 S1–S7 Check, review, PR · parent

## Log
- L1: quotes in S1. Found by the 1.0.0 surface review, by reading `OWNED_ENTRIES` in generate.ts; not reproduced yet: T1 starts by reproducing it.
- L2: Reproduced on 0.11.0 with `-o public --force`: public/mobile/photo.jpg deleted, a web app's public/manifest.json overwritten, both with exit 0. T1 by a worker: RED 26 of 27, GREEN 664 CLI tests; 11 of 12 ordinary runs identical to origin/main, the 12th only in HELP.
- L3: Branches of PR #82 and #83 merged in, so that one CI run checks the three fixes of 0.11.1 while GitHub Actions is recovering.
- L4: Native review approved. From its findings: frame-like images in `large` or a `-light` folder without a sequence's manifest are the user's again, as in 0.11.0. Left as it is: a manifest that cannot be read is said not to be Scrollframe's, without the reason; it stops safely.
