# The docs load from the CDN the version they explain
Branch fix/cdn-version from 0173681 (0.13.0 on main, not on npm). Risk: item 5 (the version step of the release workflow).

## Specs
- S1: «simplemente hagamos bien la 0.13.0». Found while going over it: the README explains `sf-from="30"` as 30%, and its HTML example loaded 0.12, where that text is never seen.
- S2 (parent) The release pull request changes those addresses by itself, and a test fails if they differ from the version of the element.

## Tasks
- [x] T1 S1-S2 | parent | script, workflow, test, docs

## Log
- L1: Test red in the three files before, green after. Rehearsed: `pnpm version-packages` with a minor change wrote 0.14 in the six places. The release run 53180039523 was cancelled before publishing anything.
