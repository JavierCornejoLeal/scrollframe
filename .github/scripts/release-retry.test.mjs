import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retryPending } from './release-retry.mjs';

const repo = 'owner/project';
const pr = {
  head: { ref: 'changeset-release/main', repo: { full_name: repo } },
  base: { ref: 'main' }, merged_at: '2026-01-02T00:00:00Z', merge_commit_sha: 'a'.repeat(40),
};
const pkg = { name: '@scrollframe/core', version: '0.6.0' };
const input = {
  repo, pulls: [pr, { ...pr, merged_at: '2026-01-01T00:00:00Z', merge_commit_sha: 'b'.repeat(40) }],
  current: [pkg], approved: sha => { assert.equal(sha, pr.merge_commit_sha); return [pkg]; },
  lookup: async () => 404,
};

test('only the latest merged version PR from this repository authorizes a retry', async () => {
  assert.equal(await retryPending(input), true);
  for (const change of [{ merged_at: null }, { head: { ...pr.head, repo: { full_name: 'fork/project' } } }, { head: { ...pr.head, ref: 'feature' } }, { base: { ref: 'dev' } }]) {
    await assert.rejects(retryPending({ ...input, pulls: [{ ...pr, ...change }] }), /No merged/);
  }
  for (const current of [[{ ...pkg, version: '0.6.1' }], [{ ...pkg, name: 'other' }], []]) {
    await assert.rejects(retryPending({ ...input, current }), /do not match/);
  }
});

test('published versions skip; registry failures do not count as missing versions', async () => {
  assert.equal(await retryPending({ ...input, lookup: async () => 200 }), false);
  await assert.rejects(retryPending({ ...input, lookup: async () => 503 }), /503/);
  await assert.rejects(retryPending({ ...input, lookup: async () => { throw Error('offline'); } }), /offline/);
});
