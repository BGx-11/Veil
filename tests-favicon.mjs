import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bundledSiteIcon, faviconCandidates } from './src/lib/favicon.ts';

test('uses the website icon with a root fallback', () => {
  assert.deepEqual(faviconCandidates('https://example.com/page', '/assets/icon.png'), ['https://example.com/assets/icon.png', 'https://example.com/favicon.ico']);
  assert.deepEqual(faviconCandidates('https://example.com/page'), ['https://example.com/favicon.ico']);
});

test('never sends icon requests to unrelated sites or unsupported pages', () => {
  assert.deepEqual(faviconCandidates('https://example.com', 'https://other.example/track'), ['https://example.com/favicon.ico']);
  assert.deepEqual(faviconCandidates('veil://settings'), []);
  assert.deepEqual(faviconCandidates('https://user:pass@example.com'), []);
});

test('bundled site logos are matched only to their own domains', () => {
  assert.equal(bundledSiteIcon('https://github.com/BGx-11'), '/icons/github.svg');
  assert.equal(bundledSiteIcon('https://www.x.com/'), '/icons/x.svg');
  assert.equal(bundledSiteIcon('https://twitter.com'), '/icons/x.svg');
  for (const url of ['https://x.com.example.com/', 'https://github.com@other.test', 'unknown', 'veil://notes']) {
    assert.equal(bundledSiteIcon(url), undefined);
  }
});
