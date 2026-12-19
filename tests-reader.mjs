import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('');
globalThis.window = dom.window;
globalThis.document = dom.window.document;
const { sanitizeReaderHtml } = await import('./src/lib/sanitizeReader.ts');

test('reader strips executable content but retains article text', () => {
  const result = sanitizeReaderHtml('<p>Useful article</p><img src="x" onerror="alert(1)"><a href="javascript:alert(2)">link</a><iframe src="https://evil.example"></iframe><style>body{display:none}</style>');
  assert.match(result, /Useful article/);
  assert.doesNotMatch(result, /onerror|javascript:|<iframe|<style/i);
});
