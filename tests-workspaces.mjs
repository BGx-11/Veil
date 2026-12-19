import test from 'node:test';
import assert from 'node:assert/strict';
import { useBrowserStore as store, NEWTAB } from './src/lib/store.ts';

const browser = store.getState;
test.beforeEach(() => store.setState(store.getInitialState(), true));

test('switching workspaces changes the displayed page and clears the second pane', () => {
  const start = browser().activeId;
  browser().addTab('veil://notes');
  browser().setSplitTabId(start);
  browser().setActiveWorkspaceId('work');
  const work = browser();
  assert.equal(work.splitTabId, null);
  assert.equal(work.tabs.find(tab => tab.id === work.activeId).workspaceId, 'work');
  assert.equal(work.tabs.find(tab => tab.id === work.activeId).url, NEWTAB);
  work.setActiveWorkspaceId('default');
  assert.equal(browser().activeId, start);
  browser().setActiveId(work.activeId);
  assert.equal(browser().activeWorkspaceId, 'work');
});

test('close, reopen and remove keep a valid tab in the current workspace', () => {
  browser().setActiveWorkspaceId('work');
  const active = browser().activeId;
  browser().closeTab(active);
  assert.notEqual(browser().activeId, active);
  assert.equal(browser().tabs.find(tab => tab.id === browser().activeId).workspaceId, 'work');
  browser().setActiveWorkspaceId('default');
  browser().reopenClosedTab();
  assert.equal(browser().recentlyClosed.length, 1);
  browser().setActiveWorkspaceId('work');
  browser().reopenClosedTab();
  assert.equal(browser().recentlyClosed.length, 0);
  browser().removeWorkspace('work');
  assert.equal(browser().activeWorkspaceId, 'default');
  assert.equal(browser().activeId, browser().tabs[0].id);
  assert.equal(browser().tabs.length, 1);
});

test('closing one split pane leaves the other tab active', () => {
  const start = browser().activeId;
  browser().addTab('veil://bookmarks');
  browser().setSplitTabId(start);
  browser().closeTab(browser().activeId);
  assert.equal(browser().splitTabId, null);
  assert.equal(browser().activeId, start);
});
