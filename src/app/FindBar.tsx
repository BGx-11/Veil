'use client';

import React, { useState, useEffect, useRef } from 'react';
import { X, ChevronUp, ChevronDown, CaseSensitive, Search } from 'lucide-react';

interface FindBarProps { isOpen: boolean; onClose: () => void; webviewRef: React.RefObject<Record<string, HTMLIFrameElement>>; tabId: string; }

export default function FindBar({ isOpen, onClose, webviewRef, tabId }: FindBarProps) {
  const [query, setQuery] = useState('');
  const [matchInfo, setMatchInfo] = useState<{ activeMatchOrdinal: number; matches: number } | null>(null);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);


  useEffect(() => {
    const frame = webviewRef.current[tabId];
    if (isOpen && inputRef.current) { inputRef.current.focus(); inputRef.current.select(); }
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame?.contentWindow || event.data?.type !== 'veil-find-result') return;
      setMatchInfo(event.data.found ? { activeMatchOrdinal: 1, matches: 1 } : { activeMatchOrdinal: 0, matches: 0 });
    };
    window.addEventListener('message', onMessage);
    return () => { window.removeEventListener('message', onMessage); frame?.contentWindow?.postMessage({ type: 'veil-find', query: '' }, '*'); };
  }, [isOpen, webviewRef, tabId]);

  const doFind = (text: string, forward = true, matchCase = caseSensitive) => {
    if (!text) setMatchInfo(null);
    webviewRef.current[tabId]?.contentWindow?.postMessage({ type: 'veil-find', query: text, backwards: !forward, caseSensitive: matchCase }, '*');
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => { const val = e.target.value; setQuery(val); doFind(val, true); };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); doFind(query, !e.shiftKey); }
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };
  const toggleCase = () => {
    const next = !caseSensitive; setCaseSensitive(next);
    if (query) doFind(query, true, next);
  };

  if (!isOpen) return null;

  return (
    <div className="absolute top-4 right-4 z-50 animate-fade-in pointer-events-auto">
      <div
        className="flex items-center p-1.5 rounded-xl transition-all duration-300"
        style={{
          background: 'var(--glass-bg)',
          border: '1px solid var(--glass-border)',
          boxShadow: 'var(--shadow-glow-accent)',
          backdropFilter: 'blur(24px)',
          WebkitBackdropFilter: 'blur(24px)',
        }}
      >
        <div className="flex items-center px-3 gap-2 flex-1 min-w-[200px]">
          <Search size={14} style={{ color: 'var(--text-tertiary)' }} />
          <input
            ref={inputRef} type="text" value={query} onChange={handleInputChange} onKeyDown={handleKeyDown}
            placeholder="Find in page…"
            className="w-full bg-transparent outline-none text-sm font-medium"
            style={{ color: 'var(--text-primary)' }}
          />
          {query && matchInfo && (
            <span className="text-xs whitespace-nowrap" style={{ color: matchInfo.matches === 0 ? 'var(--danger)' : 'var(--text-tertiary)' }}>
              {matchInfo.matches > 0 ? 'Found' : 'No matches'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 pl-2" style={{ borderLeft: '1px solid var(--glass-border)' }}>
          <button
            className="w-7 h-7 flex items-center justify-center rounded-lg transition-colors"
            style={{ background: caseSensitive ? 'var(--glass-bg-active)' : 'transparent', color: caseSensitive ? 'var(--accent)' : 'var(--text-tertiary)' }}
            onClick={toggleCase} title="Match Case"
            onMouseEnter={e => { if (!caseSensitive) e.currentTarget.style.background = 'var(--glass-bg-hover)'; }}
            onMouseLeave={e => { if (!caseSensitive) e.currentTarget.style.background = 'transparent'; }}
          >
            <CaseSensitive size={14} />
          </button>
          <button
            className="w-7 h-7 flex items-center justify-center rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            style={{ color: 'var(--text-primary)' }} onClick={() => doFind(query, false)} disabled={!query || !matchInfo?.matches} title="Previous (Shift+Enter)"
            onMouseEnter={e => { if (!e.currentTarget.disabled) e.currentTarget.style.background = 'var(--glass-bg-hover)'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
          >
            <ChevronUp size={14} />
          </button>
          <button
            className="w-7 h-7 flex items-center justify-center rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            style={{ color: 'var(--text-primary)' }} onClick={() => doFind(query, true)} disabled={!query || !matchInfo?.matches} title="Next (Enter)"
            onMouseEnter={e => { if (!e.currentTarget.disabled) e.currentTarget.style.background = 'var(--glass-bg-hover)'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
          >
            <ChevronDown size={14} />
          </button>
          <button
            className="w-7 h-7 flex items-center justify-center rounded-lg transition-colors ml-1"
            style={{ color: 'var(--text-tertiary)', background: 'var(--danger-surface)' }} onClick={onClose} title="Close (Esc)"
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--danger)'; }}
            onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-tertiary)'; }}
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
