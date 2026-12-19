import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowUpRight, Download, Plus } from "lucide-react";
import { BrowserTour } from "./tour/BrowserTour";
import { Lake, NightSky } from "./tour/Scenery";
import styles from "./tour/site.module.css";

const repository = "https://github.com/BGx-11/Veil";
const version = "2.0.0";
const release = `${repository}/releases/tag/v${version}`;
const installer = `${repository}/releases/download/v${version}/Veil_Browser_Setup.exe`;

export const metadata: Metadata = {
  title: "Veil — An open-source browser for Windows",
  description: "Try Veil’s reader, compare two pages side by side and take notes. Explore the browser or download the Windows release.",
};

const questions = [
  {
    title: "Which version should I download?",
    body: <>The installer is for 64-bit Windows 10 and 11. You can also find the ZIP file and release notes on <a href={release}>GitHub</a>.</>,
  },
  {
    title: "What can I do in the preview?",
    body: <>Switch between a sample article, a reading view, a second page and a scratchpad. You can type in the scratchpad. The preview discards your notes when you reload this page.</>,
  },
  {
    title: "Can I use the reader without AI?",
    body: <>Yes. Reader Mode simplifies the page layout. Summaries are a separate feature that uses a local model and may require a download on first use.</>,
  },
  {
    title: "Does Tor mode cover every connection?",
    body: <>No. Tor mode applies to supported proxy requests. Some features can still connect directly. Don’t rely on Veil for anonymity. Read the <Link href="/privacy/">privacy details</Link> before using it.</>,
  },
];

export default function LandingPage() {
  return (
    <div id="home" className={styles.site}>
      <div className={styles.sky} aria-hidden="true"><NightSky /></div>
      <header className={styles.header}>
        <a className={styles.brand} href="#home" aria-label="Veil home">
          <Image src="/mark.svg" alt="" width={38} height={38} priority />
          Veil
        </a>
        <nav className={styles.links} aria-label="Main">
          <a href="#features">Tour</a>
          <Link href="/privacy/">Privacy</Link>
          <a href="#faq">FAQ</a>
          <a className={styles.source} href={repository}>GitHub <ArrowUpRight size={15} /></a>
        </nav>
      </header>
      <main>
        <section className={styles.intro}>
          <h1>A calmer way <em>to browse.</em></h1>
          <p>Read an article, compare two tabs and keep notes close by. Veil is an open-source browser for Windows.</p>
          <div className={styles.actions}>
            <a className={styles.download} href={installer}>
              <Download size={19} /> Download for Windows
            </a>
            <a href="#features" className={styles.tourLink}>Try the preview <ArrowDown size={16} /></a>
          </div>
          <p className={styles.platform}>Windows 10 / 11 · 64-bit <span>·</span> <a href={release}>v{version}</a></p>
        </section>

        <BrowserTour><Lake /></BrowserTour>

        <section className={styles.faq} id="faq" aria-labelledby="faq-title">
          <h2 id="faq-title">Before you <em>download.</em></h2>
          <div>
            {questions.map(({ title, body }) => (
              <details key={title}>
                <summary>{title}<Plus size={20} aria-hidden="true" /></summary>
                <p>{body}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <a href="https://iambgx.in" className={styles.credit}>Made by <Image src="/bgx.svg" width={33} height={33} alt="BGx" /></a>
        <nav className={styles.links} aria-label="Footer">
          <Link href="/terms/">Terms</Link>
          <Link href="/privacy/">Privacy</Link>
          <a href={repository}>GitHub <ArrowUpRight size={14} /></a>
        </nav>
      </footer>
    </div>
  );
}
