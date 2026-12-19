import { test } from 'node:test';
import assert from 'node:assert/strict';
import { faviconCandidates } from './src/lib/favicon.ts';

test('uses the website icon with a root fallback', () => {
  assert.deepEqual(faviconCandidates('https://example.com/page', '/assets/icon.png'), ['https://example.com/assets/icon.png', 'https://example.com/favicon.ico']);
  assert.deepEqual(faviconCandidates('https://example.com/page'), ['https://example.com/favicon.ico']);
});

test('never sends icon requests to unrelated sites or unsupported pages', () => {
  assert.deepEqual(faviconCandidates('https://example.com', 'https://other.example/track'), ['https://example.com/favicon.ico']);
  assert.deepEqual(faviconCandidates('veil://settings'), []);
  assert.deepEqual(faviconCandidates('https://user:pass@example.com'), []);
});
