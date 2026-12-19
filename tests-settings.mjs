import test from 'node:test';
import assert from 'node:assert/strict';
import { portableSettings } from './src/lib/settingsBackup.ts';

test('settings backup round-trips user content without credentials or permission changes', () => {
  const data = {
    bookmarks: [{ url: 'https://example.com/', title: 'A' }],
    notes: [{ id: '1', title: 'Note', content: 'hello', updatedAt: 125 }],
    sidebarApps: [{ id: '1', name: 'Notes', url: 'veil://notes', icon: 'FileText' }],
    darkMode: true, defaultZoom: 110, searchEngine: 'brave',
  };
  const backup = portableSettings({ ...data, passwords: [{ password: 'private' }], slmConsent: true,
    torMode: true, torWarningDismissed: true, searchFallback: true, normalMode: true, hasCompletedSetup: true });
  assert.deepEqual(JSON.parse(JSON.stringify(backup)), data);
  assert.deepEqual(portableSettings(JSON.parse(JSON.stringify(backup))), backup);
});

test('invalid settings and unsafe addresses invalidate the entire import', () => {
  for (const input of [[], null, { torStatus: 'connected' }, { darkMode: 'false' }, { defaultZoom: -1 },
    { bookmarks: [{ title: 'A', url: 'file:///test' }] },
    { newTabShortcuts: [{ id: '1', name: 'A', url: 'veil://notes' }] },
    { sidebarApps: [{ id: '1', name: 'A', url: 'https://user:pass@example.com/' }] },
    { notes: [{ id: '1', title: '', content: {}, updatedAt: 3 }] }]) {
    assert.throws(() => portableSettings(input));
  }
});
