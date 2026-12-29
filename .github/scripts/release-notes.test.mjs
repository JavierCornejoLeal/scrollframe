import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { releaseNotes } from './release-notes.mjs';

const effects = `- f473104: Text effects.

  **Rename two attributes:** \`data-from\` is now \`from\`.

  \`\`\`md
  ## 0.8.0
  - not a heading, not a change
  \`\`\`

  - a nested point
`;
const deps = '- Updated dependencies [f473104]\n- Updated dependencies [3885faa]\n  - @scrollframe/core@0.9.0\n';
const older = '\n## 0.8.0\n\n### Minor Changes\n\n- 3885faa: Older change.\n';
const packages = [
  { name: '@scrollframe/cli', changelog: `# cli\n\n## 0.9.0\n\n### Patch Changes\n\n${deps}${older}` },
  { name: '@scrollframe/core', changelog: `# core\n\n## 0.9.0\n\n### Minor Changes\n\n${effects}- f473104: Second change of the same commit.\n${older}` },
  { name: '@scrollframe/react', changelog: `# react\r\n\r\n## 0.9.0\n\n### Patch Changes\n\n${effects}- abcdef1: A fix.\n${deps}` },
];
const tag = (name, sha = 'old') => ({ name, commit: { sha } });
const tagsOf = (version, sha) => packages.map(pkg => tag(`${pkg.name}@${version}`, sha));
const published = version => JSON.stringify(packages.map(({ name }) => ({ name, version })));

// Runs the command against an in-memory GitHub and returns everything it did.
async function run({ args = [], releases = [], tags = [...tagsOf('0.8.0'), ...tagsOf('0.9.0', 'sha9')], notes = () => undefined, ...rest }) {
  const saved = [];
  const printed = [];
  const github = { tags: () => tags, releases: () => releases, save: (id, fields) => { saved.push({ id, ...fields }); } };
  const result = { saved, printed };
  try {
    await releaseNotes({ args, repo: 'owner/project', packages, notes, github, log: line => printed.push(line), ...rest });
  } catch (error) { result.error = error.message; }
  return result;
}
const body = async (options = {}) => (await run({ args: ['0.9.0', '--dry-run'], ...options })).printed.join('\n');

const footer = `## Packages

- [@scrollframe/cli 0.9.0](https://www.npmjs.com/package/@scrollframe/cli/v/0.9.0) (no changes of its own)
- [@scrollframe/core 0.9.0](https://www.npmjs.com/package/@scrollframe/core/v/0.9.0)
- [@scrollframe/react 0.9.0](https://www.npmjs.com/package/@scrollframe/react/v/0.9.0)

[All the code changes since 0.8.0](https://github.com/owner/project/compare/%40scrollframe%2Fcli%400.8.0...v0.9.0)`;

test('generated notes: each change once and whole, at its highest level, with its packages; dependency lines left out', async () => {
  assert.equal(await body(), `## New features and changes

${effects}
  *In core, react.*

- f473104: Second change of the same commit.

  *In core.*

## Fixes and small changes

- abcdef1: A fix.

  *In react.*

${footer}`);
});

test('major changes come first; a version with only dependency updates says so', async () => {
  const one = level => [{ name: '@scrollframe/core', changelog: `## 0.9.0\n\n### Patch Changes\n\n- a: Fix.\n\n### ${level} Changes\n\n- b: Break.\n` }];
  assert.match(await body({ packages: one('Major') }), /^## Breaking changes\n\n- b: Break\.[^]*## Fixes and small changes\n\n- a: Fix\./);
  assert.match(await body({ packages: [packages[0]] }), /^Only the dependencies between packages were updated\.\n\n## Packages/);
});

test('hand-written notes replace the generated ones and keep the packages and the compare link', async () => {
  const notes = version => version === '0.9.0' ? '\nWritten for people.\n\n' : undefined;
  assert.equal(await body({ notes }), `Written for people.\n\n${footer}`);
});

test('the compare link prefers the previous v tag and is left out for the first version', async () => {
  const tags = [...tagsOf('0.8.0'), tag('v0.8.0'), tag('v0.7.0'), tag('v0.10.0'), tag('v0.9.0'), tag('nightly')];
  assert.match(await body({ tags }), /compare\/v0\.8\.0\.\.\.v0\.9\.0\)$/);
  const first = await body({ tags: tagsOf('0.9.0') });
  assert.doesNotMatch(first, /compare/);
  assert.match(first, /react\/v\/0\.9\.0\)$/);
});

test('after a publication: one release for the highest version, on the published commit, marked latest', async () => {
  const { saved, printed, error } = await run({ published: published('0.9.0') });
  assert.equal(error, undefined);
  assert.deepEqual(saved, [{
    id: undefined, tag_name: 'v0.9.0', target_commitish: 'sha9', name: 'Scrollframe 0.9.0', body: await body(),
    draft: false, prerelease: false, make_latest: 'true',
  }]);
  assert.deepEqual(printed, ['Created the release v0.9.0']);
});

test('the highest version is compared as numbers; packages published at another version are listed with theirs', async () => {
  const cli = { name: '@scrollframe/cli', changelog: '## 0.10.0\n\n### Minor Changes\n\n- 2a24823: Focus.\n' };
  const { saved } = await run({
    packages: [cli, packages[1]], tags: [tag('@scrollframe/cli@0.10.0', 'sha10'), ...tagsOf('0.9.0', 'sha9')],
    published: JSON.stringify([{ name: '@scrollframe/core', version: '0.9.0' }, { name: '@scrollframe/cli', version: '0.10.0' }]),
  });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].tag_name, 'v0.10.0');
  assert.equal(saved[0].target_commitish, 'sha10');
  for (const text of ['Focus.', 'Text effects.', 'cli/v/0.10.0', 'core/v/0.9.0']) assert.ok(saved[0].body.includes(text), text);
});

test('a retry that published only the missing package still lists every package of the version', async () => {
  const { saved } = await run({ published: JSON.stringify([{ name: '@scrollframe/cli', version: '0.9.0' }]) });
  assert.equal(saved[0].body, await body());
});

test('nothing published: nothing is created', async () => {
  assert.deepEqual(await run({ published: '[]' }), { saved: [], printed: ['Nothing was published: no release to create'] });
});

test('repeating it updates the same release', async () => {
  const { saved, printed } = await run({ args: ['0.9.0'], releases: [{ id: 6, tag_name: '@scrollframe/core@0.9.0' }, { id: 7, tag_name: 'v0.9.0' }] });
  assert.deepEqual(saved.map(({ id, tag_name }) => [id, tag_name]), [[7, 'v0.9.0']]);
  assert.deepEqual(printed, ['Updated the release v0.9.0']);
});

test('a past version by hand does not take the latest mark from a newer one', async () => {
  const past = packages.slice(0, 2);
  const { saved } = await run({ args: ['0.8.0'], packages: past });
  assert.equal(saved[0].tag_name, 'v0.8.0');
  assert.equal(saved[0].make_latest, 'false');
  assert.match(saved[0].body, /Older change/);
  assert.doesNotMatch(saved[0].body, /Text effects/);
});

test('a dry run only prints the body, also for a version not published yet', async () => {
  const { saved, printed, error } = await run({ args: ['--dry-run', '0.9.0'], tags: tagsOf('0.8.0') });
  assert.equal(error, undefined);
  assert.deepEqual(saved, []);
  assert.deepEqual(printed, [await body()]);
});

test('refuses an unpublished, unknown or invalid version and unknown options, and writes nothing', async () => {
  for (const [options, message] of [
    [{ args: ['0.9.0'], tags: tagsOf('0.9.0').slice(1) }, 'No tag @scrollframe/cli@0.9.0: is it published to npm?'],
    [{ args: ['0.4.0'] }, 'No package has version 0.4.0 in its changelog'],
    [{ args: ['../0.9.0'] }, 'Invalid version: ../0.9.0'],
    [{ args: ['v0.9.0'] }, 'Invalid version: v0.9.0'],
    [{ args: ['0.9.0', '--force'] }, 'Usage: node .github/scripts/release-notes.mjs <version> [--dry-run]'],
    [{ args: ['0.9.0', '0.8.0'] }, 'Usage: node .github/scripts/release-notes.mjs <version> [--dry-run]'],
    [{ args: [] }, 'Usage: node .github/scripts/release-notes.mjs <version> [--dry-run]'],
  ]) assert.deepEqual(await run(options), { saved: [], printed: [], error: message });
});

test('the command sends the release to the GitHub CLI and fails when GitHub does', t => {
  const dir = mkdtempSync(join(tmpdir(), 'release-notes-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const names = ['cli', 'core', 'element', 'react'].map(name => tag(`@scrollframe/${name}@0.9.0`, 'sha9'));
  writeFileSync(join(dir, 'gh'), `#!${process.execPath}
const { readFileSync, appendFileSync } = require('node:fs');
const args = process.argv.slice(2);
if (process.env.FAIL) { console.error('HTTP 500'); process.exit(1); }
if (args.includes('--input')) appendFileSync(${JSON.stringify(join(dir, 'sent'))}, JSON.stringify({ args, input: JSON.parse(readFileSync(0, 'utf8')) }));
else console.log(args.at(-1).includes('/tags') ? ${JSON.stringify(JSON.stringify([names]))} : '[[{"id":7,"tag_name":"v0.9.0"}],[]]');
`);
  chmodSync(join(dir, 'gh'), 0o755);
  const command = env => spawnSync(process.execPath, [fileURLToPath(new URL('release-notes.mjs', import.meta.url)), '0.9.0'], {
    encoding: 'utf8', env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}`, GITHUB_REPOSITORY: 'owner/project', ...env },
  });
  const failed = command({ FAIL: '1' });
  assert.equal(failed.status, 1);
  assert.equal(failed.stdout, '');
  assert.match(failed.stderr, /HTTP 500/);

  const { status, stdout, stderr } = command({});
  assert.deepEqual({ status, stdout, stderr }, { status: 0, stdout: 'Updated the release v0.9.0\n', stderr: '' });
  const { args, input } = JSON.parse(readFileSync(join(dir, 'sent'), 'utf8'));
  assert.deepEqual(args, ['api', '--method', 'PATCH', 'repos/owner/project/releases/7', '--input', '-']);
  assert.equal(input.name, 'Scrollframe 0.9.0');
  assert.equal(input.make_latest, 'true');
});
