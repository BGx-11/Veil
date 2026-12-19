'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { Search, Plus, ExternalLink, Globe, Shield, Lock, Code, Sparkles, FileText, BookOpen, Star, Newspaper, ShoppingBag, Gamepad2, Music, Film, Briefcase, Heart, Network, Moon, Sun, CloudSun, Sunset, X, Mail } from 'lucide-react';
import AuroraBackground from '@/app/browser/components/AuroraBackground';
import { parseNavigationInput } from '@/lib/urlParser';
import { useBrowserStore } from '@/lib/store';
import { safeInvoke } from '@/lib/ipcLogger';
import { invoke } from '@tauri-apps/api/core';
import SiteIcon from '@/app/browser/components/SiteIcon';

interface HistoryEntry { url: string; title: string; timestamp: number; favicon?: string; }

const iconMap: Record<string, any> = {
  ExternalLink, Globe, Code, Sparkles, FileText, BookOpen,
  Star, Newspaper, ShoppingBag, Gamepad2, Music, Film, Briefcase, Heart, Mail, Github: Code, Twitter: X, Youtube: Film
};

function getGreetingInfo() {
  const hour = new Date().getHours();
  if (hour < 5) return { text: 'Good Night', Icon: Moon };
  if (hour < 12) return { text: 'Good Morning', Icon: Sun };
  if (hour < 17) return { text: 'Good Afternoon', Icon: CloudSun };
  if (hour < 21) return { text: 'Good Evening', Icon: Sunset };
  return { text: 'Good Night', Icon: Moon };
}

function getTopSites(history: HistoryEntry[], max: number = 6): { domain: string; url: string; count: number; favicon: string }[] {
  const domainCount: Record<string, { url: string; count: number }> = {};
  for (const entry of history) {
    try {
      const u = new URL(entry.url);
      const domain = u.hostname;
      if (!domain || domain === '127.0.0.1') continue;
      if (!domainCount[domain]) domainCount[domain] = { url: u.origin, count: 0 };
      domainCount[domain].count++;
    } catch { }
  }
  return Object.entries(domainCount)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, max)
    .map(([domain, data]) => ({
      domain,
      url: data.url,
      count: data.count,
      favicon: ''
    }));
}

interface NewTabProps {
  onNavigate: (url: string) => void;
}

export default function NewTab({ onNavigate }: NewTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [showShortcutModal, setShowShortcutModal] = useState(false);
  const [newShortcutName, setNewShortcutName] = useState('');
  const [newShortcutUrl, setNewShortcutUrl] = useState('');

  const settings = useBrowserStore(state => state.settings);
  const isIncognito = useBrowserStore(state => state.isIncognito);
  const updateSettings = useBrowserStore(state => state.updateSettings);
  const torLogs = useBrowserStore(state => state.torLogs);
  const torStatus = settings.torStatus || 'disconnected';
  const addToast = useBrowserStore(state => state.addToast);
  const [globalHistory, setGlobalHistory] = useState<HistoryEntry[]>([]);

  const greetingInfo = useMemo(() => getGreetingInfo(), []);
  const topSites = useMemo(() => getTopSites(globalHistory), [globalHistory]);

  useEffect(() => {
    if (isIncognito || !(window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__) { setGlobalHistory([]); return; }
    let active = true;
    const clearVisibleHistory = () => setGlobalHistory([]);
    window.addEventListener('veil-history-cleared', clearVisibleHistory);
    invoke('get_history', { limit: 1000, offset: 0 })
      .then(res => { if (active) setGlobalHistory(res as HistoryEntry[]); })
      .catch(console.error);
    return () => { active = false; window.removeEventListener('veil-history-cleared', clearVisibleHistory); };
  }, [isIncognito]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;

    // But parseNavigationInput handles the actual string parsing.
    const url = parseNavigationInput(searchQuery);
    onNavigate(url);
  };

  const getSearchPlaceholder = () => {
    switch (settings.searchEngine) {
      case 'yahoo': return 'Search with Yahoo';
      case 'duckduckgo': return 'Search with DuckDuckGo';
      case 'google': return 'Search with Google';
      case 'bing': return 'Search with Bing';
      case 'brave': return 'Search with Brave';
      case 'searxng': return 'Search with SearXNG';
      default: return 'Search the web';
    }
  };

  const handleTorToggle = async () => {
    const newVal = !settings.torMode;
    updateSettings({ torStatus: newVal ? 'connecting' : 'disconnected' });
    const result = await safeInvoke<string>('toggle_tor', { enable: newVal });
    if (result) {
      updateSettings({ torMode: newVal });
      addToast(newVal ? 'Connecting to Tor…' : 'Tor disconnected.', 'info');
    } else updateSettings({ torMode: settings.torMode, torStatus: settings.torStatus || 'disconnected' });
  };

  return (
    <div className="start-page">
      <div className="start-content">
        <header className="start-header"><h1>New tab</h1><span>{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</span></header>
        <form className={`start-search ${isFocused ? 'start-search-focused' : ''}`} onSubmit={handleSearch}>
          <Search size={19} aria-hidden="true" />
          <input type="text" placeholder={getSearchPlaceholder()} value={searchQuery} onChange={e => setSearchQuery(e.target.value)} onFocus={() => setIsFocused(true)} onBlur={() => setIsFocused(false)} aria-label="Search or enter an address" />
          <span className="start-search-hint" aria-hidden="true">↵</span>
        </form>
        <section className="start-section" aria-label="Shortcuts">
          <div className="start-section-head"><h2>Shortcuts</h2><button type="button" onClick={() => setShowShortcutModal(true)}><Plus size={15} /> Add</button></div>
          <div className="start-shortcuts">
            {(settings.newTabShortcuts || []).map(shortcut => {
              const IconComponent = iconMap[shortcut.icon] || Globe;
              let domain = '';
              try { domain = new URL(shortcut.url).hostname.replace(/^www\./, ''); } catch { domain = shortcut.url; }
              return <button key={shortcut.id} onClick={() => onNavigate(shortcut.url)} className="start-shortcut"><span className="start-shortcut-icon"><SiteIcon url={shortcut.url} size={20}/></span><span className="start-shortcut-text"><strong>{shortcut.name}</strong><small>{domain}</small></span><span className="start-arrow" aria-hidden="true">↗</span></button>;
            })}
          </div>
        </section>
        {topSites.length > 0 && <section className="start-section" aria-label="Frequently visited"><div className="start-section-head"><h2>Frequently visited</h2></div><div className="start-visits">{topSites.slice(0, 3).map(site => <button key={site.domain} onClick={() => onNavigate(site.url)}><SiteIcon url={site.url} size={16}/><span>{site.domain.replace(/^www\./, '')}</span><small>{site.count} visits</small></button>)}</div></section>}
        <footer className="start-footer"><button type="button" onClick={handleTorToggle}><span className={`status-dot ${settings.torMode && torStatus === 'connected' ? 'status-on' : ''}`}/>{settings.torMode ? (torStatus === 'connected' ? 'Tor connected' : 'Tor connecting') : 'Tor off'}</button><span className="start-divider"/><button type="button" onClick={() => { const newVal = !settings.normalMode; updateSettings({ normalMode: newVal }); addToast(newVal ? 'Privacy filters paused.' : 'Privacy filters enabled.', 'info'); }}><Shield size={14}/>{settings.normalMode ? 'Filters off' : 'Filters on'}</button></footer>
      </div>
      {showShortcutModal && (
        <div className="absolute inset-0 z-50 flex items-center justify-center p-4 bg-black/30 backdrop-blur-md transition-opacity">
          <div className="bg-[var(--bg-primary)] shadow-[0_20px_60px_-15px_rgba(0,0,0,0.3)] border border-[var(--border-color)] rounded-[24px] p-8 w-full max-w-md flex flex-col relative overflow-hidden transform transition-all">
            <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-[var(--accent-primary)] via-purple-500 to-pink-500 opacity-90" />
            
            <h3 className="text-xl font-extrabold text-[var(--text-primary)] mb-6 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--accent-surface)] border border-[var(--border-color)] flex items-center justify-center text-[var(--accent-primary)] shadow-sm">
                <Plus size={20} />
              </div>
              Add New Shortcut
            </h3>
            
            <div className="flex flex-col gap-4 mb-8">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] pl-1">Shortcut Name</label>
                <input
                  type="text"
                  placeholder="e.g., GitHub"
                  value={newShortcutName}
                  onChange={e => setNewShortcutName(e.target.value)}
                  className="w-full bg-[var(--bg-element)] border-2 border-[var(--border-color)] hover:border-gray-400 dark:hover:border-gray-500 rounded-xl px-4 py-3.5 text-[15px] font-semibold text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none focus:border-[var(--accent-primary)] focus:bg-[var(--bg-primary)] focus:shadow-[0_0_0_4px_rgba(79,70,229,0.1)] transition-all"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] pl-1">URL Address</label>
                <input
                  type="text"
                  placeholder="e.g., https://github.com"
                  value={newShortcutUrl}
                  onChange={e => setNewShortcutUrl(e.target.value)}
                  className="w-full bg-[var(--bg-element)] border-2 border-[var(--border-color)] hover:border-gray-400 dark:hover:border-gray-500 rounded-xl px-4 py-3.5 text-[15px] font-semibold text-[var(--text-primary)] placeholder-[var(--text-tertiary)] outline-none focus:border-[var(--accent-primary)] focus:bg-[var(--bg-primary)] focus:shadow-[0_0_0_4px_rgba(79,70,229,0.1)] transition-all"
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      if (!newShortcutName.trim() || !newShortcutUrl.trim()) return;
                      const newShortcut = {
                        id: Date.now().toString(),
                        name: newShortcutName.trim(),
                        url: parseNavigationInput(newShortcutUrl.trim()),
                        icon: 'Globe'
                      };
                      updateSettings({
                        newTabShortcuts: [...(settings.newTabShortcuts || []), newShortcut]
                      });
                      addToast('Shortcut added', 'success');
                      setShowShortcutModal(false);
                      setNewShortcutName('');
                      setNewShortcutUrl('');
                    }
                  }}
                />
              </div>
            </div>
            
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => {
                  setShowShortcutModal(false);
                  setNewShortcutName('');
                  setNewShortcutUrl('');
                }}
                className="px-6 py-3 rounded-xl text-sm font-extrabold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-icon-hover)] transition-all"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (!newShortcutName.trim() || !newShortcutUrl.trim()) return;
                  const newShortcut = {
                    id: Date.now().toString(),
                    name: newShortcutName.trim(),
                    url: parseNavigationInput(newShortcutUrl.trim()),
                    icon: 'Globe'
                  };
                  updateSettings({
                    newTabShortcuts: [...(settings.newTabShortcuts || []), newShortcut]
                  });
                  addToast('Shortcut added', 'success');
                  setShowShortcutModal(false);
                  setNewShortcutName('');
                  setNewShortcutUrl('');
                }}
                disabled={!newShortcutName.trim() || !newShortcutUrl.trim()}
                className="px-6 py-3 rounded-xl text-sm font-extrabold text-white bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_4px_14px_0_rgba(99,102,241,0.39)] hover:shadow-[0_6px_20px_rgba(99,102,241,0.23)] hover:-translate-y-[1px] transition-all flex items-center gap-2"
              >
                <Plus size={16} />
                Save Shortcut
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
