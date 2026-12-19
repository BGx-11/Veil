import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNavigationInput } from './src/lib/urlParser.ts';
import { useBrowserStore } from './src/lib/store.ts';

const defaults = useBrowserStore.getInitialState().settings;
test('a new profile uses free web search and preserves operators and punctuation', () => {
  const query = '"exact words" C++ #1 & 100%';
  const url = new URL(parseNavigationInput(query, defaults));
  assert.equal(url.hostname, 'html.duckduckgo.com');
  assert.equal(url.searchParams.get('q'), query);
  assert.equal(url.searchParams.size, 1);
});

test('addresses, pasted links, and internal pages do not become searches', () => {
  for (const [text, url] of [
    ['example.org?a=2#b', 'https://example.org/?a=2#b'],
    ['"example.org/a"', 'https://example.org/a'],
    ['HTTP://example.org/one two', 'http://example.org/one%20two'],
    ['veil://notes', 'veil://notes'],
    ['https://user:pass@example.org', ''],
    ['file:///path', ''],
    ['javascript:alert(1)', ''],
  ]) assert.equal(parseNavigationInput(text, defaults), url);
});

test('a provider choice and compact results are both respected', () => {
  const engine = { ...defaults, searchEngine: 'yahoo' };
  const url = new URL(parseNavigationInput('two words', engine));
  assert.equal(url.hostname, 'search.yahoo.com');
  assert.equal(url.searchParams.get('p'), 'two words');
  assert.equal(parseNavigationInput('two words', { ...engine, compactSearch: true }), 'search://two%20words');
  assert.equal(parseNavigationInput('hello', { ...defaults, searchEngine: 'searxng', searxngUrl: 'https://search.example/base' }), 'https://search.example/base/search?q=hello');
});
