#!/usr/bin/env node
export {};

const NEEDED = 22; // `engines` in package.json, which npm only warns about

// Nothing is imported before looking: an older Node may fail while loading the rest, with an error that says nothing.
if (Number.parseInt(process.versions.node, 10) < NEEDED) {
  process.stderr.write(
    `Scrollframe needs Node.js ${NEEDED} or later, and this is ${process.versions.node}. Install a newer one from https://nodejs.org and run the command again.\n`,
  );
  process.exitCode = 1;
} else {
  import("./run.js")
    .then(({ runCli }) => runCli(process.argv.slice(2), process))
    // exitCode (not process.exit) lets piped stdout/stderr flush before the process ends.
    .then((code) => {
      process.exitCode = code;
    });
}
