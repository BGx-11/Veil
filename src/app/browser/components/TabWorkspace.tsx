import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Panel, Group as PanelGroup, Separator as PanelResizeHandle } from 'react-resizable-panels';
import { Shield, Moon, Zap, X } from 'lucide-react';
import { useBrowserStore, NEWTAB, HISTORY, isInternal } from '@/lib/store';
import NewTab from '../../NewTab';
import Downloads from '../../Downloads';
import History from '../../History';
import SearchResults from '../../SearchResults';
import ReaderMode from '../../ReaderMode';
import FindBar from '../../FindBar';
import Settings from '../../Settings';
import Notes from '@/app/Notes';
import Inspector from '@/app/Inspector';
import Bookmarks from '@/app/Bookmarks';
import Passwords from '@/app/Passwords';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { engineNames, searchAlternative } from '@/lib/urlParser';
import { privateProxyQuery } from '@/lib/privateSession';

export default function TabWorkspace({ nav, wvRefs, onToggleSetting }: {
  nav: (tabId: string, url: string) => void;
  wvRefs: React.RefObject<Record<string, HTMLIFrameElement>>;
  onToggleSetting: React.ComponentProps<typeof Settings>['onToggle'];
}) {
  const { tabs, activeId, splitTabId, settings, updateTab, findBarOpen, setFindBarOpen, activeWebPanelUrl, isIncognito } = useBrowserStore();
  const [discardedTabs, setDiscardedTabs] = useState<Set<string>>(new Set());
  const inactivityTimers = useRef<Record<string, NodeJS.Timeout>>({});

  useEffect(() => {
    const timers = inactivityTimers.current;
    return () => {
      for (const id of Object.keys(timers)) { clearTimeout(timers[id]); delete timers[id]; }
    };
  }, []);

  // Track the visit and the first real title separately. Loading a page may
  // finish before SQLite returns its row ID, and multiple tabs can share a URL.
  const visits = useRef(new Map<string, { url: string; row: Promise<number | null>; titled: boolean }>());
  const workspaces = useBrowserStore(state => state.workspaces);
  useEffect(() => {
    if (!isTauri() || isIncognito) return;
    const records = visits.current;
    const live = new Set(tabs.map(tab => tab.id));
    for (const id of records.keys()) if (!live.has(id)) records.delete(id);
    for (const tab of tabs) {
      const { url, id } = tab;
      if (isInternal(url) || workspaces.some(ws => ws.id === tab.workspaceId && ws.ephemeral)) {
        records.delete(id);
        continue;
      }
      let visit = records.get(id);
      if (!visit || visit.url !== url) {
        const row = invoke<number>('add_history', { url, title: url, favicon: null }).catch(() => {
          useBrowserStore.getState().addToast('Could not save this visit', 'warning');
          return null;
        });
        visit = { url, row, titled: false };
        records.set(id, visit);
      }
      const title = tab.title.trim();
      if (!visit.titled && title && title !== url) {
        visit.titled = true;
        visit.row.then(row => {
          if (row !== null) return invoke('set_history_title', { id: row, url, title });
        }).catch(() => useBrowserStore.getState().addToast('Could not save the page title', 'warning'));
      }
    }
  }, [isIncognito, tabs, workspaces]);

  useEffect(() => {
    for (const tab of tabs) {
      const frame = wvRefs.current[tab.id];
      if (frame && frame.dataset.muted !== String(!!tab.muted)) {
        frame.setAttribute('data-muted', String(!!tab.muted));
        frame.contentWindow?.postMessage({ type: 'veil-mute', muted: !!tab.muted }, '*');
      }
    }
  }, [tabs, wvRefs]);

  const navRef = useRef(nav);
  const tabsRef = useRef(tabs);
  
  useEffect(() => { navRef.current = nav; }, [nav]);
  useEffect(() => { tabsRef.current = tabs; }, [tabs]);



  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      if (!e.data || !e.data.type) return;
      
      const sourceTab = tabsRef.current.find(tab => wvRefs.current[tab.id]?.contentWindow === e.source);
      if (!sourceTab) return;
      const { type, url, title } = e.data;
      if (type === 'navigate' && typeof url === 'string') {
        try {
          const parsed = new URL(url);
          if (parsed.protocol === 'http:' || parsed.protocol === 'https:') navRef.current(sourceTab.id, parsed.href);
        } catch { /* Ignore malformed page messages. */ }
      } else if (type === 'page-info' && typeof title === 'string') {
        const changes = { title: title.slice(0, 300) };
        if (typeof e.data.verification === 'boolean') {
          const searchCheck = e.data.verification && e.data.address === sourceTab.url && !!searchAlternative(sourceTab.url);
          updateTab(sourceTab.id, { ...changes, searchCheck });
        } else {
          updateTab(sourceTab.id, changes);
        }
      } else if (type === 'favicon' && typeof url === 'string') {
        try {
          const icon = new URL(url);
          const page = new URL(sourceTab.url);
          if (icon.origin === page.origin && !icon.username && !icon.password) updateTab(sourceTab.id, { favicon: icon.href });
        } catch { /* Ignore invalid page messages. */ }
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [updateTab, wvRefs]);

  useEffect(() => {
    if (activeId && inactivityTimers.current[activeId]) {
      clearTimeout(inactivityTimers.current[activeId]);
      delete inactivityTimers.current[activeId];
      setDiscardedTabs(prev => { const next = new Set(prev); next.delete(activeId); return next; });
    }
    if (splitTabId && inactivityTimers.current[splitTabId]) {
      clearTimeout(inactivityTimers.current[splitTabId]);
      delete inactivityTimers.current[splitTabId];
      setDiscardedTabs(prev => { const next = new Set(prev); next.delete(splitTabId); return next; });
    }
    tabs.forEach(tab => {
      const isInactive = tab.id !== activeId && tab.id !== splitTabId;
      if (isInactive && !inactivityTimers.current[tab.id] && !discardedTabs.has(tab.id) && !isInternal(tab.url)) {
        inactivityTimers.current[tab.id] = setTimeout(() => { setDiscardedTabs(prev => new Set(prev).add(tab.id)); }, 10 * 60 * 1000);
      }
    });
    const timers = inactivityTimers.current;
    const currentTabIds = new Set(tabs.map(t => t.id));
    for (const id of Object.keys(timers)) {
      if (!currentTabIds.has(id)) { clearTimeout(timers[id]); delete timers[id]; }
    }
  }, [tabs, activeId, splitTabId, discardedTabs]);

  const renderTabContent = (tabId: string) => {
    const tab = tabs.find(t => t.id === tabId);
    if (!tab) return null;

    // ── Sleeping Tab ──
    if (discardedTabs.has(tab.id)) {
      return (
        <div className="w-full h-full flex items-center justify-center bg-[var(--bg-element)] backdrop-blur-3xl">
          <div className="flex flex-col items-center text-center p-10 rounded-3xl glass-panel max-w-sm border border-[var(--border-color)]">
            <div className="w-20 h-20 rounded-full flex items-center justify-center mb-6 bg-[var(--surface-icon-bg)] shadow-inner">
              <Moon size={36} className="text-[var(--text-tertiary)]" />
            </div>
            <h3 className="text-xl font-medium mb-3 text-[var(--text-primary)] tracking-wide">Tab is Sleeping</h3>
            <p className="text-sm text-[var(--text-secondary)] mb-8 leading-relaxed">
              This tab was suspended to conserve memory and keep your browser fast.
            </p>
            <button
              className="px-8 py-3 rounded-full font-medium glass-btn-accent transition-all shadow-md"
              onClick={() => {
                setDiscardedTabs(prev => { const next = new Set(prev); next.delete(tab.id); return next; });

              }}
            >
              <Zap size={18} className="inline mr-2 -mt-0.5" />
              Wake Tab
            </button>
          </div>
        </div>
      );
    }

    if (tab.url === NEWTAB) return <NewTab onToggleSetting={onToggleSetting} onNavigate={(u: string) => nav(tab.id, u)} />;
    if (tab.url === 'veil://downloads') return <Downloads />;
    if (tab.url === 'veil://notes') return <Notes />;
    if (tab.url === 'veil://passwords') return <Passwords />;
    if (tab.url === 'veil://inspector') return <Inspector />;
    if (tab.url === 'veil://bookmarks') return <Bookmarks onNavigate={(u: string) => nav(tab.id, u)} />;
    if (tab.url === HISTORY) return <History onNavigate={(u: string) => nav(tab.id, u)} />;
    if (tab.url === 'veil://settings') return <div className="w-full h-full overflow-y-auto bg-[var(--bg-base)]"><Settings settings={settings} onToggle={onToggleSetting} /></div>;
    if (tab.url.startsWith('search://')) return <SearchResults key={tab.url + ':' + (tab.reloadKey ?? 0)} query={tab.url.replace('search://', '')} onNavigate={(u: string) => nav(tab.id, u)} />;

    const choice = tab.searchCheck && searchAlternative(tab.url);
    return (
        <>
          {/* Progress Bar */}
          {tab.loading && !tab.error && !tab.readerMode && (
            <div className="absolute top-0 left-0 right-0 h-[2px] bg-transparent z-50 overflow-hidden">
              <div 
                className="h-full bg-[var(--accent-primary)] transition-all duration-300 ease-out shadow-[var(--glow-primary)]" 
                style={{ width: `${tab.loadProgress || 30}%` }} 
              />
            </div>
          )}

          <div
            className="p-2 pb-3 w-full h-full flex-col"
            style={{
              display: tab.error || tab.readerMode ? 'none' : 'flex',
            }}
          >
            {choice && (
              <aside className="search-check" aria-label="Search verification">
                <span role="status">{engineNames[choice.provider]} needs a human check. Complete it below or switch for this search.</span>
                <button onClick={() => nav(tab.id, choice.url)}>Try {engineNames[choice.engine]} once</button>
                {!isIncognito && choice.engine !== settings.searchEngine && (
                  <button onClick={() => {
                    useBrowserStore.getState().updateSettings({ searchEngine: choice.engine });
                    nav(tab.id, choice.url);
                  }}>Use {engineNames[choice.engine]} by default</button>
                )}
                <button aria-label="Dismiss search options" onClick={() => updateTab(tab.id, { searchCheck: false })}><X size={16} /></button>
              </aside>
            )}
            <div className="w-full flex-1 min-h-0 rounded-2xl overflow-hidden shadow-2xl relative" style={{ border: '1px solid var(--border-color)', background: 'white' }}>
              <iframe
                ref={(el) => { if (el) wvRefs.current[tab.id] = el; else delete wvRefs.current[tab.id]; }}
                onLoad={event => {
                  event.currentTarget.contentWindow?.postMessage({ type: 'veil-mute', muted: !!tab.muted }, '*');
                  updateTab(tab.id, { loading: false, loadProgress: 100 });
                }}
                onError={() => updateTab(tab.id, { error: 'Failed to load page', loading: false })}
                src={`http://127.0.0.1:8181/proxy?url=${encodeURIComponent(tab.url)}${privateProxyQuery(isIncognito)}`}
                style={{
                  width: '100%',
                  height: '100%',
                  border: 'none',
                  background: 'white',
                  zoom: (tab.zoomLevel || 100) / 100,
                }}
                sandbox="allow-scripts allow-forms allow-popups"
                title={tab.title}
              />
            </div>
          </div>

          {tab.readerMode && <ReaderMode key={tab.url} isOpen={true} onClose={() => updateTab(tab.id, { readerMode: false })} url={tab.url} />}

          {/* ── Error State ── */}
          {tab.error && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--bg-element)]/80 backdrop-blur-xl">
              <div className="flex flex-col items-center text-center p-10 rounded-3xl glass-panel max-w-sm border border-red-500/20 shadow-[var(--glow-danger)]">
                <div className="w-20 h-20 rounded-full flex items-center justify-center mb-6 bg-red-500/10 text-red-500 ring-1 ring-red-500/30">
                  <Shield size={36} />
                </div>
                <h2 className="text-xl font-medium mb-3 text-[var(--text-primary)] tracking-wide">
                  {tab.error.startsWith('HTTPS_UPGRADE_FAILED') ? 'Insecure Connection' : 'Connection Failed'}
                </h2>
                <p className="text-sm text-[var(--text-secondary)] mb-8 leading-relaxed">{tab.error}</p>
                <button
                  className="px-8 py-3 rounded-full font-medium glass-btn-accent transition-all shadow-md"
                  onClick={() => {
                    const wv = wvRefs.current[tab.id];
                    if (wv) wv.setAttribute('src', wv.src);
                    updateTab(tab.id, { error: undefined, loading: true });
                  }}
                >
                  Try Again
                </button>
              </div>
            </div>
          )}
        </>
      );
  };

  const renderPanel = (tabId: string) => (
    <div className="relative w-full h-full overflow-hidden content-frame">
      {renderTabContent(tabId)}
      {findBarOpen && (activeId === tabId || splitTabId === tabId) && !isInternal(tabs.find(t => t.id === tabId)?.url || '') && (
        <FindBar isOpen={findBarOpen} onClose={() => setFindBarOpen(false)} webviewRef={wvRefs} tabId={tabId} />
      )}
    </div>
  );

  if (splitTabId) {
    return (
      <div className="flex w-full h-full overflow-hidden relative">
        <PanelGroup orientation="horizontal">
          <Panel minSize={20}>
            {renderPanel(activeId)}
          </Panel>
          <PanelResizeHandle className="w-1.5 mx-1 cursor-col-resize hover:bg-[var(--surface-icon-hover)] rounded-full transition-colors" />
          <Panel minSize={20}>
            {renderPanel(splitTabId)}
          </Panel>
        </PanelGroup>

        {/* Floating Web Panel */}
        <AnimatePresence>
          {activeWebPanelUrl && (
            <motion.div
              initial={{ x: '100%', opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: '100%', opacity: 0 }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="absolute top-0 bottom-0 right-0 w-[400px] z-50 shadow-2xl border-l border-[var(--border-color)] bg-[var(--bg-element)] overflow-hidden flex flex-col"
            >
              <div className="h-10 flex items-center justify-between px-3 border-b border-[var(--border-color)] drag-region bg-[var(--glass-bg)]">
                <span className="font-semibold text-sm">Web Panel</span>
                <button onClick={() => useBrowserStore.getState().setActiveWebPanelUrl(null)} className="w-6 h-6 rounded flex items-center justify-center hover:bg-black/10 transition-colors no-drag">
                  <X size={14} />
                </button>
              </div>
              <iframe
                src={`http://127.0.0.1:8181/proxy?url=${encodeURIComponent(activeWebPanelUrl!)}${privateProxyQuery(isIncognito)}`}
                className="w-full flex-1 border-none bg-white"
                sandbox="allow-scripts allow-forms allow-popups"
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden content-frame">
      {tabs.map((tab) => (
        <div key={tab.id} style={{ display: activeId === tab.id ? 'block' : 'none', width: '100%', height: '100%' }}>
          {activeId === tab.id || !discardedTabs.has(tab.id) ? renderTabContent(tab.id) : null}
          {findBarOpen && activeId === tab.id && !isInternal(tab.url) && (
            <FindBar isOpen={findBarOpen} onClose={() => setFindBarOpen(false)} webviewRef={wvRefs} tabId={tab.id} />
          )}
        </div>
      ))}

      {/* Floating Web Panel */}
      <AnimatePresence>
        {activeWebPanelUrl && (
          <motion.div
            initial={{ x: '100%', opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '100%', opacity: 0 }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="absolute top-0 bottom-0 right-0 w-[400px] z-50 shadow-2xl border-l border-white/20 bg-[var(--bg-element)] backdrop-blur-xl overflow-hidden flex flex-col"
          >
            <div className="h-10 flex items-center justify-between px-3 border-b border-white/10 drag-region bg-black/10">
              <span className="font-semibold text-sm text-[var(--text-primary)]">Web Panel</span>
              <button onClick={() => useBrowserStore.getState().setActiveWebPanelUrl(null)} className="w-6 h-6 rounded flex items-center justify-center hover:bg-white/20 text-[var(--text-secondary)] transition-colors no-drag">
                <X size={14} />
              </button>
            </div>
            <iframe
              src={`http://127.0.0.1:8181/proxy?url=${encodeURIComponent(activeWebPanelUrl!)}${privateProxyQuery(isIncognito)}`}
              className="w-full flex-1 border-none bg-white"
              sandbox="allow-scripts allow-forms allow-popups"
            />
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}
