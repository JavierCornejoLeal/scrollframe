# What has to change before 1.0.0
Branch feat/before-1.0 on top of fix/keep-user-folders (PR #84). Breaking, for 0.12.0. Risk: item 3 (public names and exports), item 5 (supported Node, package entries).

## Specs
- S1: the five changes agreed ("Dale pues continuemos con esto"), as they were proposed:
  - "Usar siempre «mobile» en los archivos: el editor guarda hero-phone.mp4, pero la opción es --mobile"
  - "Cerrar las piezas internas: la CLI deja a la vista unas 40 funciones que nadie usa"
  - "Decir qué versiones soporta: falta la de los navegadores, y React 18 se promete sin haberlo probado"
  - "Pedir Node 22 o superior: Node 20 ya no recibe mantenimiento"
  - "Igualar el ancho completo: viene activado en React y en HTML, pero no en core"
- S2 (technical design, parent) Files: `edit` writes `<name>-mobile.mp4` and `<name>-tablet.mp4`. An existing `-phone.mp4` of an earlier version is not touched. The page still says "Phone" to people.
- S3 (parent) `@scrollframe/cli` is only a command: `bin`, no `main`, `types` or `exports["."]`; importing it fails. The deprecated `RunDeps.confirm` goes, with its branches. No option, message or exit code changes.
- S4 (parent) `@scrollframe/core` exports what a person uses it for: the engine and its option types, the manifest types, `parseManifest`, `ManifestError`, `renderStageMarkup`, and what the READMEs document. What only element and react need moves to `@scrollframe/core/internal`, documented as not for use and without promises. What nobody uses is no longer exported. Because internals can change in any version, element and react depend on the exact version of core.
- S5 (parent) React: tested with 18 and 19 in CI, server rendering and browser, at a small cost; peer `^18.0.0 || ^19.0.0`. If 18 does not work, say what fails before changing the range.
- S6 (parent) Browsers: the README says from which version of Chrome, Edge, Firefox and Safari it works, derived from the features the published files really use (with a source for each), and what happens below that. No support is claimed that is neither derived nor tested, and which of the two it is gets said.
- S7 (parent, after L7) Node: `>=22.12.0` for the CLI; CI and docs follow. With an older Node it says so in plain words, when that can be done cheaply.
- S8 (parent) core's `fullWidth` is true by default, like element and react, which keep looking the same.
- S9 (parent) READMEs, HELP and a changeset per package with "what to change". Bundle sizes stay within budget.

## Tasks
- [x] T1 S1–S9 · worker
- [x] T2 Check, review, release notes 0.12.0, PR · parent

## Log
- L1: quotes in S1. Found in the same review and not agreed yet: `parseManifest` accepts a `padding` of 2.5; `ScrollSequence` names both core's class and React's component; exit codes and some options have no documentation.
- L2: "Bien por mi correcto" to the list of S1.
- L3: T1 by a worker: 1055 tests, browser suite in three engines with React 18.3.1 and 19, 31 ordinary CLI runs and 30 page comparisons identical to the branch point. Browser floors: Chrome and Edge 108, Firefox 101, Safari 15.4, from the `svh` unit. Core and the packages that use it now go out together with one number.
- L4: `edit --force` could replace a person's own `hero-mobile.mp4`, the name our README recommends: videos now always ask (RED, then GREEN).
- L5: Open: e2e/blocked-scripts.test.mjs failed 2 of 17 local runs, cause unknown (it downloads ffmpeg from GitHub, which had an incident). React has 5 B of size budget left.
- L6: Publishing 0.12.0 stopped: with Node 22.0.0 on GitHub's Linux the CLI hung for 15 minutes in the release checks.
- L7: Repeated on 8 GitHub machines: 22.0.0 hung on 4 of 4 (after 1, 11, 16 and 38 runs of the suite), 22.12.0 never in 344. The debugger showed the same in the four: the command had finished, the main thread waited in `NodePlatform::DrainTasks` and a worker in Maglev's `BuildCodeObject` waited for a garbage collection that only the main thread can do. Node turned Maglev off in 22.9. More than 15,000 runs on ARM (macOS and Linux) did not show it. The minimum goes to 22.12, which Vite also asks for.
