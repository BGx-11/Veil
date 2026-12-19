"use client";

import { useState, type ReactNode } from "react";
import { BookOpen, Columns2, Globe, Mountain, NotebookPen } from "lucide-react";
import styles from "./site.module.css";

const views = [
  { id: "page", label: "Page", icon: Globe, hint: "Try the tools above with this sample article." },
  { id: "reader", label: "Reader", icon: BookOpen, hint: "Reader Mode gives the article a simpler layout." },
  { id: "split", label: "Split view", icon: Columns2, hint: "Keep one page open while you check another." },
  { id: "notes", label: "Notes", icon: NotebookPen, hint: "Try a note here. Reloading this preview clears it." },
] as const;

type View = (typeof views)[number]["id"];

function ReadingView() {
  return (
    <article className={styles.reader} tabIndex={0}>
      <span>Field Notes · Issue 08</span>
      <h2>The blue hour</h2>
      <p>We reached the lake just as the last boat came in. On the bank, someone was knocking mud off a pair of boots. The sound carried all the way across the water.</p>
      <p>For a few minutes the ridge held on to the light. Then the pines and their reflections joined into a single dark line. I raised the camera, took one frame, and put it back in my bag.</p>
      <p>On the walk home I kept turning around. The lake was still getting bluer.</p>
    </article>
  );
}

export function BrowserTour({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>("page");
  const [note, setNote] = useState("");
  const paired = view === "split" || view === "notes";

  return (
    <section className={styles.tour} id="features" aria-label="Interactive browser preview">
      <div className={styles.window}>
        <div className={styles.toolbar}>
          <div className={styles.address} aria-hidden="true">
            <Mountain size={16} /> fieldnotes.example / lake
          </div>
          <div className={styles.switcher} role="group" aria-label="Preview tools">
            {views.map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" aria-pressed={view === id}
                aria-controls="preview" onClick={() => setView(id)}>
                <Icon size={16} aria-hidden="true" />{label}
              </button>
            ))}
          </div>
        </div>
        <div className={styles.viewport} data-paired={paired} id="preview">
          {view === "reader" ? <ReadingView /> : (
            <article className={styles.cover}>
              {children}
              <div className={styles.caption}>
                <span>Field Notes &nbsp; / &nbsp; 08</span>
                <h2>The blue hour</h2>
              </div>
            </article>
          )}
          {view === "split" && (
            <article className={styles.itinerary} tabIndex={0}>
              <span>Trail journal</span>
              <h2>Lake walk</h2>
              <dl>
                <dt>16:30</dt><dd>Start at the pine trail</dd>
                <dt>17:10</dt><dd>Cross the wooden bridge</dd>
                <dt>17:45</dt><dd>Photograph the lake</dd>
                <dt>18:15</dt><dd>Return by the east path</dd>
              </dl>
            </article>
          )}
          {view === "notes" && (
            <div className={styles.notes}>
              <label htmlFor="scratchpad"><NotebookPen size={18} /> My notes</label>
              <textarea id="scratchpad" value={note} onChange={event => setNote(event.target.value)}
                aria-describedby="preview-hint" placeholder="Jot down a thought…" />
              <small>Preview only · Cleared on reload</small>
            </div>
          )}
        </div>
      </div>
      <p className={styles.hint} id="preview-hint" role="status">
        {views.find(option => option.id === view)?.hint}
      </p>
    </section>
  );
}
