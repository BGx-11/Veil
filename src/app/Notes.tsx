'use client';

import { useRef, useState } from 'react';
import { useBrowserStore, type Note } from '@/lib/store';
import { FilePenLine, Plus, Search, Trash2 } from 'lucide-react';

const date = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

export default function Notes() {
  const notes = useBrowserStore(state => state.settings.notes);
  const isPrivate = useBrowserStore(state => state.isIncognito);
  const update = useBrowserStore(state => state.updateSettings);
  const [selected, select] = useState(notes[0]?.id);
  const [query, setQuery] = useState('');
  const [deleted, setDeleted] = useState<Note | null>(null);
  const title = useRef<HTMLInputElement>(null);
  const current = notes.find(note => note.id === selected) ?? notes[0];
  const matches = notes.filter(note =>
    (note.title + ' ' + note.content).toLowerCase().includes(query.trim().toLowerCase()));

  function create() {
    const note = { id: crypto.randomUUID(), title: '', content: '', updatedAt: Date.now() };
    update({ notes: [note, ...notes] });
    select(note.id);
    setQuery('');
    requestAnimationFrame(() => title.current?.focus());
  }

  function change(fields: Partial<Pick<Note, 'title' | 'content'>>) {
    const next = { ...current, ...fields, updatedAt: Date.now() };
    update({ notes: [next, ...notes.filter(note => note.id !== next.id)] });
    select(next.id);
  }

  return (
    <section className="notebook" aria-label="Notes">
      <aside>
        <header>
          <h2>Notes</h2>
          <button type="button" aria-label="New note" onClick={create}><Plus size={18} /></button>
        </header>
        <label><Search size={14} /><input type="search" value={query} aria-label="Search notes" placeholder="Find a note" onChange={event => setQuery(event.target.value)} /></label>
        <div className="notes-list">
          {matches.map(note => (
            <button key={note.id} type="button" aria-pressed={note.id === current?.id} onClick={() => select(note.id)}>
              <strong>{note.title.trim() || 'Untitled'}</strong>
              <span>{date.format(note.updatedAt)} · {note.content.trim() || 'Empty note'}</span>
            </button>
          ))}
          {!matches.length && <p>{query ? 'No matching notes' : 'No notes yet'}</p>}
        </div>
        {deleted && <button type="button" onClick={() => {
          // Keep newer edits when undoing a deletion.
          update({ notes: [deleted, ...notes.filter(note => note.id !== deleted.id)] });
          select(deleted.id);
          setQuery('');
          setDeleted(null);
        }}>Undo delete</button>}
      </aside>
      <div className="notes-editor">
        {current ? (
          <>
            <header>
              <span>{isPrivate ? 'Only in this private window' : 'Local note'} · {current.content.length.toLocaleString()} characters</span>
              <button aria-label="Delete note" title="Delete note" onClick={() => {
                setDeleted(current);
                update({ notes: notes.filter(note => note.id !== current.id) });
              }}><Trash2 size={16} /></button>
            </header>
            <input aria-label="Note title" ref={title} placeholder="Untitled" value={current.title}
              maxLength={512} onChange={event => change({ title: event.target.value })} />
            <textarea aria-label="Note text" placeholder="Write something…" value={current.content}
              onChange={event => change({ content: event.target.value })} />
          </>
        ) : (
          <button className="empty-note" onClick={create}><FilePenLine size={25} />Write your first note</button>
        )}
      </div>
    </section>
  );
}
