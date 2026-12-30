---
"@scrollframe/cli": patch
---

`--force`, and Replace in `scrollframe edit`, no longer delete files of yours. The CLI used to take any folder called `mobile`, `tablet` or `desktop` in the output folder for its own, and any `manifest.json`: with `-o public --force`, for example, a `public/mobile` with your photos was deleted with everything inside, and the `public/manifest.json` of a web app was replaced. Next to a `manifest.json`, `large` and the `-light` folders could be lost too.

Now it looks at what they have. Only frames and the manifest of a sequence are replaced. If the new frames need a name that something of yours has, it stops before writing anything, with or without `--force`, and says what is in the way. A previous sequence is replaced as before, and an empty folder no longer needs `--force`.
