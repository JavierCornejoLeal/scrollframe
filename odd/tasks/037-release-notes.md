# One clear GitHub release per version
Branch ci/release-notes from origin/main.
Risk: item 5 (release workflow). Nothing here may stop or repeat an npm publication.

## Specs
- S1: "Quiero implementar tambin lo siguiente, en las release que se documenten mejor los cambios, porque vas a la release y apenas se los cambios que se han implementado en las mismas"
- S2: "ahora tambien veo bien que en las release se hagan esos cambios aunque no sean tan grandes pero si en un futuro o incluso ahora que los cambios sean realmente importante o grandes"
- S3 (technical design, parent). Today every version makes four GitHub releases with the same text, and packages without changes of their own only say "Updated dependencies".
  - One GitHub release per version: tag `v<version>`, title `Scrollframe <version>`, marked latest. The four npm tags (`@scrollframe/core@0.9.0`...) are still created and pushed; their GitHub releases are not.
  - The version is the highest one published in that run. If nothing was published, nothing is created.
  - Body: `docs/releases/<version>.md` when it exists, written by hand for people. Otherwise it is generated from the package changelogs: each change once (same commit hash in several packages), breaking or "rename" notes kept whole, grouped by Major, Minor and Patch under plain titles, with the packages it touches; "Updated dependencies" lines left out.
  - Always ends with the packages published, each with its version and npm link, and a compare link to the previous `v` or package tag when there is one.
  - Runs after the publication. If it fails, npm is already published: the step reports it and can be repeated by hand. Repeating it updates the same release instead of failing or duplicating it.
  - It can also be run by hand for a past version.

## Tasks
- [x] T1 S1–S3 Script with tests, workflow, how-to in README's release section · worker
- [ ] T2 S1–S2 Hand-written notes for 0.9.0 and 0.8.0, check on the real repository, PR · parent

## Log
- L1: quotes in S1 and S2.
- L2: T1 by a worker: RED 13/13, GREEN 15/15 with the retry tests. changesets/action v1.9.0 only pushes the npm tags inside `if (createGithubReleases)`, so the publish job pushes them itself.
- L3: The release has its own job: if it fails, `publish` stays green and only that job is repeated. No release is made after a partial publication until a retry completes it.
- L4: Texts tied to the scroll first reached npm in 0.8.0 (0.7.0 was never published), which the generated notes cannot know: 0.8.0, 0.9.0 and 0.10.0 have hand-written ones.
