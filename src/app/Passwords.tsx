'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Eye, EyeOff, KeyRound, Lock, Plus, Search, Trash2 } from 'lucide-react';
import { secureDb } from '@/lib/secureDb';
import { useBrowserStore, type PasswordEntry } from '@/lib/store';

const emptyForm = { domain: '', username: '', password: '' };
const inputClass = 'w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-element)] px-3 py-2.5 text-sm text-[var(--text-primary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]';
const buttonClass = 'rounded-lg border border-[var(--border-color)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--glass-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] disabled:opacity-50';

export default function Passwords() {
  const { settings, updateSettings, addToast } = useBrowserStore();
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [master, setMaster] = useState('');
  const [confirmMaster, setConfirmMaster] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [passwords, setPasswords] = useState<PasswordEntry[]>([]);
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  const [deleteId, setDeleteId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    secureDb.isInitialized().then(value => { if (active) setInitialized(value); }).catch(() => { if (active) setError('Could not open the local vault.'); });
    return () => { active = false; secureDb.lock(); };
  }, []);

  const filtered = useMemo(() => {
    const text = query.trim().toLocaleLowerCase();
    return passwords.filter(entry => !text || entry.domain.toLocaleLowerCase().includes(text) || entry.username.toLocaleLowerCase().includes(text));
  }, [passwords, query]);

  const unlock = async (event: React.FormEvent) => {
    event.preventDefault();
    if (initialized === false && master !== confirmMaster) { setError('The master passwords do not match.'); return; }
    setBusy(true); setError('');
    try {
      await secureDb.unlock(master);
      const legacy = settings.passwords || [];
      await secureDb.migratePasswords(legacy);
      const entries = await secureDb.listPasswords();
      if (legacy.length) updateSettings({ passwords: [] });
      setPasswords(entries); setUnlocked(true); setInitialized(true); setMaster(''); setConfirmMaster('');
      if (legacy.length) addToast('Existing passwords moved into the vault.', 'success');
    } catch (cause) {
      secureDb.lock();
      setError(cause instanceof Error ? cause.message : 'Could not unlock the vault.');
    } finally { setBusy(false); }
  };

  const lock = () => { secureDb.lock(); setUnlocked(false); setPasswords([]); setVisible({}); setForm(emptyForm); setEditing(false); setEditingId(null); setDeleteId(null); };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.domain.trim() || !form.username.trim() || !form.password) { setError('Fill in the website, username and password.'); return; }
    setBusy(true); setError('');
    try {
      const entry = { ...form, domain: form.domain.trim(), username: form.username.trim(), id: editingId || crypto.randomUUID(), updatedAt: Date.now() };
      await secureDb.savePassword(entry);
      setPasswords(await secureDb.listPasswords()); setForm(emptyForm); setEditing(false); setEditingId(null);
      addToast('Password saved.', 'success');
    } catch { setError('Could not save the password. Your existing entries are unchanged.'); }
    finally { setBusy(false); }
  };
  const remove = async (id: string) => {
    setBusy(true); setError('');
    try { await secureDb.deletePassword(id); setPasswords(await secureDb.listPasswords()); setDeleteId(null); }
    catch { setError('Could not delete the password.'); }
    finally { setBusy(false); }
  };
  const copy = async (value: string) => {
    try { await navigator.clipboard.writeText(value); addToast('Password copied.', 'success'); }
    catch { addToast('Could not copy the password.', 'warning'); }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-10 text-[var(--text-primary)] sm:px-10">
      <div className="mx-auto max-w-3xl space-y-7">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div><h1 className="text-2xl font-semibold">Passwords</h1><p className="mt-1 text-sm text-[var(--text-secondary)]">Encrypted on this device with your master password.</p></div>
          {unlocked && <button className={buttonClass} onClick={lock}><Lock size={15} className="mr-2 inline" />Lock vault</button>}
        </header>
        {error && <p role="alert" className="rounded-lg border border-red-500/40 px-4 py-3 text-sm text-[var(--text-primary)]">{error}</p>}
        {!unlocked ? (
          <form onSubmit={unlock} className="max-w-lg space-y-5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-element)] p-6">
            <div><h2 className="text-lg font-semibold">{initialized === false ? 'Create a vault' : 'Unlock your vault'}</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">{initialized === false ? 'Choose a master password of at least 12 characters. Veil cannot recover it if it is lost.' : 'Enter your master password to view your saved passwords.'}</p></div>
            {(settings.passwords || []).length > 0 && <p className="text-sm text-[var(--text-secondary)]">Existing saved passwords will be moved into the encrypted vault after you unlock it.</p>}
            <label className="block space-y-2 text-sm">Master password<input className={inputClass} type="password" autoComplete={initialized === false ? 'new-password' : 'current-password'} value={master} onChange={e => setMaster(e.target.value)} required /></label>
            {initialized === false && <label className="block space-y-2 text-sm">Confirm master password<input className={inputClass} type="password" autoComplete="new-password" value={confirmMaster} onChange={e => setConfirmMaster(e.target.value)} required /></label>}
            <button className={`${buttonClass} bg-[var(--accent-primary)] text-white`} disabled={busy || initialized === null} type="submit">{busy ? 'Opening…' : initialized === false ? 'Create vault' : 'Unlock'}</button>
          </form>
        ) : (
          <>
            <div className="flex flex-wrap gap-3"><label className="relative min-w-48 flex-1"><Search size={16} className="absolute left-3 top-3 text-[var(--text-tertiary)]" /><span className="sr-only">Search passwords</span><input className={`${inputClass} pl-10`} placeholder="Search passwords" value={query} onChange={e => setQuery(e.target.value)} /></label><button className={buttonClass} onClick={() => { setForm(emptyForm); setEditingId(null); setEditing(true); setError(''); }}><Plus size={16} className="mr-2 inline" />Add password</button></div>
            {editing && <form onSubmit={save} className="space-y-4 rounded-xl border border-[var(--border-color)] bg-[var(--bg-element)] p-5"><h2 className="font-semibold">{editingId ? 'Edit password' : 'New password'}</h2><div className="grid gap-4 sm:grid-cols-2"><label className="space-y-1 text-sm">Website<input className={inputClass} value={form.domain} onChange={e => setForm({ ...form, domain: e.target.value })} required /></label><label className="space-y-1 text-sm">Username<input className={inputClass} value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} required /></label></div><label className="block space-y-1 text-sm">Password<input className={inputClass} type="password" autoComplete="new-password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} required /></label><div className="flex gap-2"><button className={`${buttonClass} bg-[var(--accent-primary)] text-white`} disabled={busy}>Save</button><button type="button" className={buttonClass} onClick={() => { setEditing(false); setForm(emptyForm); setEditingId(null); }}>Cancel</button></div></form>}
            {filtered.length === 0 ? <p className="py-10 text-sm text-[var(--text-secondary)]">{query ? 'No matching passwords.' : 'No passwords saved yet.'}</p> : <ul className="divide-y divide-[var(--border-color)] border-y border-[var(--border-color)]">{filtered.map(entry => <li key={entry.id} className="flex flex-wrap items-center gap-3 py-4"><div className="min-w-40 flex-1"><p className="break-all font-medium">{entry.domain}</p><p className="break-all text-sm text-[var(--text-secondary)]">{entry.username}</p><p className="mt-1 font-mono text-sm">{visible[entry.id] ? entry.password : '••••••••'}</p></div><div className="flex items-center gap-1"><button className={buttonClass} aria-label={visible[entry.id] ? `Hide password for ${entry.domain}` : `Show password for ${entry.domain}`} onClick={() => setVisible({ ...visible, [entry.id]: !visible[entry.id] })}>{visible[entry.id] ? <EyeOff size={16} /> : <Eye size={16} />}</button><button className={buttonClass} aria-label={`Copy password for ${entry.domain}`} onClick={() => copy(entry.password)}><Copy size={16} /></button><button className={buttonClass} aria-label={`Edit ${entry.domain}`} onClick={() => { setEditingId(entry.id); setForm({ domain: entry.domain, username: entry.username, password: entry.password }); setEditing(true); }}><KeyRound size={16} /></button><button className={buttonClass} aria-label={`Delete ${entry.domain}`} onClick={() => setDeleteId(entry.id)}><Trash2 size={16} /></button></div>{deleteId === entry.id && <div className="w-full text-sm">Delete this entry? <button className="ml-2 underline" disabled={busy} onClick={() => remove(entry.id)}>Delete</button><button className="ml-3 underline" onClick={() => setDeleteId(null)}>Cancel</button></div>}</li>)}</ul>}
          </>
        )}
      </div>
    </div>
  );
}
