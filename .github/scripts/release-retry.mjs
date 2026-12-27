import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export async function retryPending({ repo, pulls, current, approved, lookup }) {
  const latest = pulls.filter(pr => pr.merged_at && pr.base.ref === 'main' &&
    pr.head.ref === 'changeset-release/main' && pr.head.repo?.full_name === repo)
    .sort((a, b) => b.merged_at.localeCompare(a.merged_at))[0];
  if (!latest) throw Error('No merged Changesets PR for main');

  const versions = packages => packages.map(pkg => JSON.stringify([pkg.name, pkg.version])).sort();
  const expected = versions(approved(latest.merge_commit_sha));
  const actual = versions(current);
  if (!actual.length || actual.length !== expected.length || actual.some((v, i) => v !== expected[i])) {
    throw Error('Package names and versions do not match the latest Changesets merge');
  }

  let pending = false;
  for (const { name, version } of current) {
    const status = await lookup(name, version);
    if (status === 404) pending = true;
    else if (status !== 200) throw Error(`npm registry returned ${status} for ${name}@${version}`);
  }
  return pending;
}

const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' });
function packagesAt(sha) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw Error('Invalid commit');
  run('git', 'merge-base', '--is-ancestor', sha, process.env.GITHUB_SHA);
  return run('git', 'ls-tree', '-r', '--name-only', sha, 'packages').split('\n')
    .filter(path => /^packages\/[^/]+\/package\.json$/.test(path))
    .map(path => JSON.parse(run('git', 'show', `${sha}:${path}`)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_REPOSITORY: repo, GITHUB_SHA, GITHUB_OUTPUT } = process.env;
  const head = encodeURIComponent(`${repo.split('/')[0]}:changeset-release/main`);
  const endpoint = `repos/${repo}/pulls?state=closed&base=main&head=${head}&per_page=100`;
  const pulls = JSON.parse(run('gh', 'api', '--paginate', '--slurp', endpoint)).flat();
  const pending = await retryPending({
    repo, pulls, current: packagesAt(GITHUB_SHA), approved: packagesAt,
    async lookup(name, version) {
      const url = `https://registry.npmjs.org/${encodeURIComponent(name)}/${encodeURIComponent(version)}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
      await response.body?.cancel();
      return response.status;
    },
  });
  appendFileSync(GITHUB_OUTPUT, `merged=${pending}\n`);
}
