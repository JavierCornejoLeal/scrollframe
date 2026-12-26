# @scrollframe/cli

Installs the `scrollframe` command.

```bash
npx @scrollframe/cli hero.mp4
```

Besides one frame set per screen type, it writes a lighter set for each (`mobile-light/`, `tablet-light/`, ..., listed under `lightSets` in `manifest.json`). The player uses them only on a slow connection, as reported by the Network Information API (Chrome and Android); elsewhere nothing changes. `--no-light-sets` leaves them out, and `--widths` never makes them.

See the [scrollframe documentation](https://github.com/JavierCornejoLeal/scrollframe#readme).
