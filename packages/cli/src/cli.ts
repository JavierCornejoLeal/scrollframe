#!/usr/bin/env node
export {};

// `engines` in package.json, which npm only warns about. Before 22.9 Node 22 sometimes never ends: at exit it waits for
// its Maglev compiler, which waits for it. 22.12 is also the oldest one that Vite takes.
const NEEDED = "22.12";
const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
const [neededMajor = 0, neededMinor = 0] = NEEDED.split(".").map(Number);

// Nothing is imported before looking: an older Node may fail while loading the rest, with an error that says nothing.
if (major < neededMajor || (major === neededMajor && minor < neededMinor)) {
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
