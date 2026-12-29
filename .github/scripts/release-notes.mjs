// Creates or updates the GitHub release of a version (see docs/releases/README.md):
//   node .github/scripts/release-notes.mjs <version> [--dry-run]
// Without a version it takes the highest one in PUBLISHED_PACKAGES, the list changesets/action gives after publishing.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const VERSION = /^\d+\.\d+\.\d+$/;
// Plain titles for people, in the order they are shown.
const TITLES = { Major: 'Breaking changes', Minor: 'New features and changes', Patch: 'Fixes and small changes' };
const LEVELS = Object.keys(TITLES);

function compareVersions(a, b) {
  const [left, right] = [a, b].map(version => version.split('.').map(Number));
  const i = left.findIndex((part, index) => part !== right[index]);
  return i < 0 ? 0 : left[i] - right[i];
}

/** The version of a `v0.9.0` or `@scrollframe/core@0.9.0` tag. */
const tagVersion = name => name.match(/^(?:v|.+@)(\d+\.\d+\.\d+)$/)?.[1];

/** The changes a changelog lists under a version, without the "Updated dependencies" ones; undefined if it has no such version. */
function changesOf(changelog, version) {
  let changes, level, change, fence;
  for (const line of changelog.split(/\r?\n/)) {
    const mark = line.match(/^\s*(```+|~~~+)/)?.[1];
    const inCode = fence !== undefined;
    if (mark && !inCode) fence = mark;
    else if (inCode && line.trim() === fence) fence = undefined;

    if (!inCode && line.startsWith('## ')) {
      if (changes) break;
      if (line.slice(3).trim() === version) changes = [];
    } else if (!changes) continue;
    else if (!inCode && line.startsWith('### ')) {
      level = LEVELS.find(name => line === `### ${name} Changes`) ?? 'Patch';
      change = undefined;
    } else if (!inCode && line.startsWith('- ')) {
      change = { level, lines: [line] };
      if (!/^- Updated dependencies( \[.*\])?$/.test(line)) changes.push(change);
    } else change?.lines.push(line);
  }
  return changes?.map(({ level, lines }) => ({ level, text: lines.join('\n').trimEnd() }));
}

function generated(packages) {
  // The same changeset is written, word for word and with its commit hash, in every package it touches. The hash alone
  // is not enough to tell changes apart: one commit can bring several changesets.
  const changes = new Map();
  for (const { name, changes: own } of packages) {
    for (const { level, text } of own) {
      const known = changes.get(text) ?? { level, text, names: [] };
      if (LEVELS.indexOf(level) < LEVELS.indexOf(known.level)) known.level = level;
      known.names.push(name.replace(/^@[^/]+\//, ''));
      changes.set(text, known);
    }
  }
  if (!changes.size) return 'Only the dependencies between packages were updated.';
  return LEVELS.flatMap(level => {
    const group = [...changes.values()].filter(change => change.level === level);
    return group.length ? [`## ${TITLES[level]}`, ...group.map(({ text, names }) => `${text}\n\n  *In ${names.join(', ')}.*`)] : [];
  }).join('\n\n');
}

function footer({ version, packages, tags, repo }) {
  const lines = packages.map(pkg => `- [${pkg.name} ${pkg.version}](https://www.npmjs.com/package/${pkg.name}/v/${pkg.version})` +
    (pkg.changes.length ? '' : ' (no changes of its own)'));
  const previous = tags.map(({ name }) => ({ name, version: tagVersion(name) }))
    .filter(tag => tag.version && compareVersions(tag.version, version) < 0)
    .sort((a, b) => compareVersions(b.version, a.version) || b.name.startsWith('v') - a.name.startsWith('v'))[0];
  const link = previous && `[All the code changes since ${previous.version}](https://github.com/${repo}/compare/${encodeURIComponent(previous.name)}...v${version})`;
  return ['## Packages', lines.join('\n'), link].filter(Boolean).join('\n\n');
}

export async function releaseNotes({ args, published, repo, packages, notes, github, log }) {
  const versions = args.filter(arg => arg !== '--dry-run');
  const usage = 'Usage: node .github/scripts/release-notes.mjs <version> [--dry-run]';
  if (versions.length > 1 || versions[0]?.startsWith('-') || (!versions.length && !published)) throw Error(usage);

  const run = versions.length ? [] : JSON.parse(published);
  const version = versions[0] ?? run.map(pkg => pkg.version).sort(compareVersions).at(-1);
  if (!version) return log('Nothing was published: no release to create');
  if (!VERSION.test(version)) throw Error(`Invalid version: ${version}`);

  // From the changelogs, not only from this run: a retry publishes just the packages that were missing.
  const included = packages.flatMap(({ name, changelog }) => {
    const changes = changesOf(changelog, version);
    if (changes) return [{ name, version, changes }];
    const other = run.find(pkg => pkg.name === name)?.version;
    return other ? [{ name, version: other, changes: changesOf(changelog, other) ?? [] }] : [];
  });
  if (!included.length) throw Error(`No package has version ${version} in its changelog`);

  const tags = await github.tags();
  const body = `${notes(version)?.trim() || generated(included)}\n\n${footer({ version, packages: included, tags, repo })}`;
  if (args.includes('--dry-run')) return log(body);

  // Each package gets its npm tag once it is published: never announce a version that is not on npm.
  const commits = included.map(pkg => {
    const name = `${pkg.name}@${pkg.version}`;
    const tag = tags.find(tag => tag.name === name);
    if (!tag) throw Error(`No tag ${name}: is it published to npm?`);
    return { version: pkg.version, sha: tag.commit.sha };
  });
  const tag = `v${version}`;
  const existing = (await github.releases()).find(release => release.tag_name === tag);
  const isLatest = tags.every(({ name }) => compareVersions(tagVersion(name) ?? version, version) <= 0);
  await github.save(existing?.id, {
    tag_name: tag,
    // Where GitHub creates the tag; ignored when it already exists.
    target_commitish: commits.find(commit => commit.version === version).sha,
    name: `Scrollframe ${version}`,
    body, draft: false, prerelease: false, make_latest: String(isLatest),
  });
  log(`${existing ? 'Updated' : 'Created'} the release ${tag}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = new URL('../../', import.meta.url);
  const read = path => readFileSync(new URL(path, root), 'utf8');
  const gh = (args, input) => execFileSync('gh', args, { cwd: fileURLToPath(root), encoding: 'utf8', input, maxBuffer: 2 ** 26, stdio: ['pipe', 'pipe', 'inherit'] });
  const repo = process.env.GITHUB_REPOSITORY || gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']).trim();
  const list = what => JSON.parse(gh(['api', '--paginate', '--slurp', `repos/${repo}/${what}?per_page=100`])).flat();
  try {
    await releaseNotes({
      args: process.argv.slice(2), published: process.env.PUBLISHED_PACKAGES, repo,
      packages: readdirSync(new URL('packages/', root)).filter(dir => existsSync(new URL(`packages/${dir}/CHANGELOG.md`, root)))
        .map(dir => ({ name: JSON.parse(read(`packages/${dir}/package.json`)).name, changelog: read(`packages/${dir}/CHANGELOG.md`) })),
      notes: version => existsSync(new URL(`docs/releases/${version}.md`, root)) ? read(`docs/releases/${version}.md`) : undefined,
      github: {
        tags: () => list('tags'),
        releases: () => list('releases'),
        save: (id, fields) => gh(['api', '--method', id ? 'PATCH' : 'POST', `repos/${repo}/releases${id ? `/${id}` : ''}`, '--input', '-'], JSON.stringify(fields)),
      },
      log: console.log,
    });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
