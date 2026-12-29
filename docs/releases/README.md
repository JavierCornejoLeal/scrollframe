# Release notes

One file per version, named `<version>.md` (`0.9.0.md`, without a `v`). Its text opens the version's [GitHub release](https://github.com/JavierCornejoLeal/scrollframe/releases), read by people who use Scrollframe and want to know what is new and whether they must change anything.

Without a file, the release lists the changes from the package changelogs. Write one when a version brings something big or asks people to change their code, and merge it before the "chore: version packages" PR.

## What to write

- What people can do now that they could not do before, in plain words.
- A short example they can copy.
- What to change when updating, with the old and the new code. If nothing, say so.

Leave out the title, the list of packages and the link to the code changes: they are added for you.

````md
Texts can now move in different ways as they come and go.

## Try it

```html
<h2 sf-from="30%" sf-to="60%" sf-effect="zoom">Hello</h2>
```

## When you update

Rename `data-sf-from` to `sf-from` and `data-sf-to` to `sf-to`. The old names no longer work.
````

## Preview or redo a release

You need Node 22 and the [GitHub CLI](https://cli.github.com), logged in or with `GH_TOKEN` set. Start with the dry run, which only prints the text:

```sh
node .github/scripts/release-notes.mjs 0.9.0 --dry-run
node .github/scripts/release-notes.mjs 0.9.0
```

The second command creates the release, or updates it if it exists. It never touches npm, stops if a package of that version has no git tag (it was not published), and does not mark a past version as the latest. It uses the files in your checkout, so update `main` first.
