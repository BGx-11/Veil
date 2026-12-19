'use client';

import { memo, useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, Check, Ellipsis, Plus, Search, Shield, X } from 'lucide-react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { engineNames as engines, parseNavigationInput } from '@/lib/urlParser';
import { useBrowserStore, type ShortcutItem } from '@/lib/store';
import SiteIcon from './browser/components/SiteIcon';
import { Eclipse, Nightscape } from './browser/components/Nightscape';
import { Lake } from './tour/Scenery';

const Landscape = memo(Lake);
function frequentSites(visits: { url: string }[]) {
  const sites = new Map<string, { origin: string; domain: string; count: number }>();
  for (const visit of visits) {
    try {
      const { hostname, origin, protocol } = new URL(visit.url);
      if (!['http:', 'https:'].includes(protocol) || hostname === '127.0.0.1') continue;
      const site = sites.get(hostname);
      if (site) site.count++;
      else sites.set(hostname, { domain: hostname.replace(/^www\./, ''), origin, count: 1 });
    } catch { /* Ignore malformed entries from older builds. */ }
  }
  return [...sites.values()].sort((a, b) => b.count - a.count).slice(0, 3);
}

interface NewTabProps {
  onNavigate: (url: string) => void;
  onToggleSetting: (key: 'normalMode' | 'torMode') => void;
}

export default function NewTab({ onNavigate, onToggleSetting }: NewTabProps) {
  const settings = useBrowserStore(state => state.settings);
  const updateSettings = useBrowserStore(state => state.updateSettings);
  const isPrivate = useBrowserStore(state => state.isIncognito);
  const temporary = useBrowserStore(state =>
    !!state.workspaces.find(workspace => workspace.id === state.activeWorkspaceId)?.ephemeral);
  const hideHistory = isPrivate || temporary;
  const night = settings.darkMode || isPrivate;
  const [topSites, setTopSites] = useState<ReturnType<typeof frequentSites>>([]);
  const [editing, setEditing] = useState<ShortcutItem | null>(null);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const [now, setNow] = useState(() => new Date());
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const shortcuts = settings.newTabShortcuts ?? [];

  useEffect(() => {
    if (night) return;
    const timer = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, [night]);

  useEffect(() => {
    if (hideHistory || !isTauri()) return;
    let active = true;
    const clear = () => { active = false; setTopSites([]); };
    window.addEventListener('veil-history-cleared', clear);
    invoke<{ url: string }[]>('get_history', { limit: 1000 })
      .then(visits => { if (active) setTopSites(frequentSites(visits)); })
      .catch(() => { if (active) setTopSites([]); });
    return () => {
      active = false;
      window.removeEventListener('veil-history-cleared', clear);
    };
  }, [hideHistory]);

  function showEditor(shortcut: ShortcutItem | null) {
    setEditing(shortcut);
    setError('');
    dialog.current?.showModal();
    requestAnimationFrame(() => dialog.current?.querySelector('input')?.focus());
  }

  function saveShortcut(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get('name')).trim();
    const address = String(fields.get('address')).trim();
    let url: URL;
    try {
      url = new URL(/^[a-z]+:/i.test(address) ? address : 'https://' + address);
      if (!['http:', 'https:'].includes(url.protocol) || !name || url.username || url.password) throw Error();
    } catch {
      setError('Enter a name and an HTTP or HTTPS address without login details.');
      return;
    }
    const shortcut = { id: editing?.id ?? crypto.randomUUID(), name, url: url.href, icon: 'Globe' };
    updateSettings({
      newTabShortcuts: editing ? shortcuts.map(item => item.id === editing.id ? shortcut : item) : [...shortcuts, shortcut],
    });
    dialog.current?.close();
    event.currentTarget.reset();
  }

  const tor = settings.torMode
    ? settings.torStatus === 'connected' ? 'Tor connected' : settings.torStatus === 'connecting' ? 'Tor connecting' : 'Tor unavailable'
    : 'Tor off';

  return (
    <div className="start-page" data-night={night} data-private={isPrivate}>
      {night ? <Nightscape lunar={isPrivate} /> : <div className="start-landscape" aria-hidden="true"><Landscape /></div>}
      <div className="start-content">
        <header className="start-header">
          {isPrivate ? <Eclipse /> : <span className="veil-mark" aria-hidden="true" />}
          <div>
            {!night && <p>{now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>}
            <h1>{isPrivate ? 'Private window' : night ? 'Veil' : <>{greeting}<em>.</em></>}</h1>
          </div>
        </header>
        <form className="start-search" onSubmit={event => {
          event.preventDefault();
          const url = parseNavigationInput(String(new FormData(event.currentTarget).get('query')), settings);
          if (url) onNavigate(url);
          else useBrowserStore.getState().addToast('Enter a search or a valid web address.', 'info');
        }}>
          <Search size={20} aria-hidden="true" />
          <input name="query" autoComplete="off" placeholder={`Search ${engines[settings.searchEngine] || 'the web'}`} aria-label="Search or enter an address" />
          <button type="submit" aria-label="Go"><ArrowRight size={19} /></button>
        </form>
        {temporary && !isPrivate && <p className="private-description">This workspace skips browsing history. It shares your regular notes and settings.</p>}
        {isPrivate ? (
          <p className="private-description">
            Veil won’t save your browsing history. Notes disappear when you close this window.
            Downloads stay on your device.
          </p>
        ) : (
          <section className="start-section" aria-label="Shortcuts">
            {!night && <div className="start-section-head">
              <h2>Shortcuts</h2>
              <button type="button" onClick={() => showEditor(null)}><Plus size={15} /> Add shortcut</button>
            </div>}
            <div className="start-shortcuts">
              {shortcuts.map(shortcut => (
                <div key={shortcut.id} className="start-shortcut">
                  <button onClick={() => onNavigate(shortcut.url)} title={shortcut.url}>
                    <SiteIcon url={shortcut.url} size={20} /><span>{shortcut.name}</span>
                  </button>
                  <button aria-label={`Edit ${shortcut.name}`} onClick={() => showEditor(shortcut)}><Ellipsis size={16} /></button>
                </div>
              ))}
              {night && <button className="add-shortcut" type="button" aria-label="Add shortcut" title="Add shortcut" onClick={() => showEditor(null)}>
                <Plus size={21} /><span>Add shortcut</span>
              </button>}
              {!night && !shortcuts.length && <p>Add a site you visit often.</p>}
            </div>
          </section>
        )}
        {!hideHistory && topSites.length > 0 && (
          <section className="start-section" aria-label="Frequently visited">
            <div className="start-section-head"><h2>Frequently visited</h2></div>
            <div className="start-visits">
              {topSites.map(site => <button key={site.origin} onClick={() => onNavigate(site.origin)}>
                <span>{site.domain}</span><ArrowUpRight size={14} />
              </button>)}
            </div>
          </section>
        )}
        {!night && <footer className="start-footer">
          <button type="button" disabled={isPrivate || settings.torMode} onClick={() => onToggleSetting('normalMode')} aria-pressed={!settings.normalMode}>
            <Shield size={15} />{settings.normalMode ? 'Filters off' : 'Filters on'}
          </button>
          <button type="button" disabled={!isTauri()} onClick={() => onToggleSetting('torMode')} aria-pressed={settings.torMode}
            title="Routing is limited to supported proxy requests">
            <span className={tor === 'Tor connected' ? 'status-on' : ''} />{tor}
          </button>
        </footer>}
      </div>
      <dialog ref={dialog} className="shortcut-editor" aria-labelledby="edit-title">
        <form key={editing?.id ?? 'new'} onSubmit={saveShortcut} onReset={() => dialog.current?.close()}>
          <header><h2 id="edit-title">{editing ? 'Edit shortcut' : 'Add shortcut'}</h2>
            <button type="reset" aria-label="Cancel"><X size={18} /></button>
          </header>
          <label>Name<input name="name" defaultValue={editing?.name} required maxLength={60} /></label>
          <label>Website<input name="address" defaultValue={editing?.url} placeholder="example.com" required /></label>
          {error && <p role="alert">{error}</p>}
          <footer>
            {editing && <button type="button" onClick={() => {
              updateSettings({ newTabShortcuts: shortcuts.filter(item => item.id !== editing.id) });
              dialog.current?.close();
            }}>Remove</button>}
            <button type="submit"><Check size={16} /> Save</button>
          </footer>
        </form>
      </dialog>
    </div>
  );
}
