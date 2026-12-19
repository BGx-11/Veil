'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Clock, Search, Trash2 } from 'lucide-react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { useBrowserStore } from '@/lib/store';
import SiteIcon from '@/app/browser/components/SiteIcon';

interface Visit { id: number; url: string; title: string; timestamp: number }
const pageSize = 60;
const date = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

export default function History({ onNavigate }: { onNavigate: (url: string) => void }) {
  const privateWindow = useBrowserStore(state => state.isIncognito);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [query, setQuery] = useState('');
  const [more, setMore] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'clearing'>('loading');
  const request = useRef(0);
  const cancelPending = useCallback(() => { request.current++; }, []);
  const desktop = isTauri();

  const load = useCallback(async (last?: Visit) => {
    const id = ++request.current;
    setStatus('loading');
    try {
      const batch = await invoke<Visit[]>('get_history', {
        limit: pageSize + 1,
        query,
        before: last ? { id: last.id, timestamp: last.timestamp } : null,
      });
      if (request.current !== id) return;
      setMore(batch.length > pageSize);
      setVisits(existing => [...(last ? existing : []), ...batch.slice(0, pageSize)]);
      setStatus('ready');
    } catch {
      if (request.current === id) setStatus('error');
    }
  }, [query]);

  useEffect(() => {
    if (privateWindow || !desktop) return;
    const delay = window.setTimeout(() => load(), query ? 200 : 0);
    const cleared = () => {
      window.clearTimeout(delay);
      request.current++;
      setVisits([]);
      setMore(false);
      setConfirm(false);
      setStatus('ready');
    };
    window.addEventListener('veil-history-cleared', cleared);
    return () => {
      cancelPending();
      window.clearTimeout(delay);
      window.removeEventListener('veil-history-cleared', cleared);
    };
  }, [privateWindow, desktop, query, load, cancelPending]);

  async function clear() {
    setStatus('clearing');
    request.current++;
    try {
      await invoke('clear_history');
      window.dispatchEvent(new Event('veil-history-cleared'));
    } catch {
      setStatus('ready');
      setConfirm(false);
      useBrowserStore.getState().addToast('Could not clear browsing history.', 'warning');
    }
  }

  const available = !privateWindow && desktop;
  const busy = status === 'loading' || status === 'clearing';
  return (
    <main className="library">
      <div className="library-content">
        <header className="library-title">
          <h1><Clock size={24} />History</h1>
          {available && (
            <button className="library-action" onClick={() => setConfirm(true)} disabled={busy || !visits.length}>
              <Trash2 size={15} /> Clear history
            </button>
          )}
        </header>
        {!available ? (
          <p className="library-empty">{privateWindow ? 'History is hidden in private windows.' : 'Browsing history is available in the desktop app.'}</p>
        ) : (
          <>
            {confirm && <div className="library-confirm">
              <span>Delete all visits, including those outside this search?</span>
              <button className="library-action" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
              <button className="library-action danger" disabled={busy} onClick={clear}>Delete all</button>
            </div>}
            <label className="start-search">
              <Search size={18} />
              <input type="search" value={query} placeholder="Search all visits" aria-label="Search history"
                disabled={status === 'clearing'}
                onChange={event => {
                  if (event.target.value === query) return;
                  request.current++;
                  setQuery(event.target.value);
                  setStatus('loading');
                  setVisits([]);
                  setMore(false);
                  setConfirm(false);
                }} />
            </label>
            {visits.map((visit, i) => (
              <div key={visit.id}>
                {(!i || date.format(visit.timestamp) !== date.format(visits[i - 1].timestamp)) &&
                  <h2>{date.format(visit.timestamp)}</h2>}
                <button className="visit" onClick={() => onNavigate(visit.url)} title={visit.url}>
                  <SiteIcon url={visit.url} size={19} />
                  <span><strong>{visit.title || visit.url}</strong>{visit.title !== visit.url && <small>{visit.url}</small>}</span>
                  <time>{time.format(visit.timestamp)}</time>
                  <ArrowUpRight size={15} />
                </button>
              </div>
            ))}
            <div className="library-empty" role="status">
              {busy ? (status === 'loading' ? 'Loading visits…' : 'Clearing visits…')
                : status === 'error' ? <>Couldn’t load your history. <button className="library-action" onClick={() => load(visits.at(-1))}>Retry</button></>
                : more ? <button className="library-action" onClick={() => load(visits.at(-1))}>Show older visits</button>
                : !visits.length && (query ? 'No matching visits.' : 'No visits yet.')}
            </div>
          </>
        )}
      </div>
    </main>
  );
}
