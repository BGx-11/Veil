import { description, pageMetadata, site } from "./metadata";
import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowUpRight, Download, Plus } from "lucide-react";
import { BrowserTour } from "./tour/BrowserTour";
import { Lake, NightSky } from "./tour/Scenery";
import { version } from "../../package.json";
import styles from "./tour/site.module.css";

const repository = "https://github.com/BGx-11/Veil";
const release = `${repository}/releases/tag/v${version}`;
const download = `${repository}/releases/latest/download/Veil_Browser_Setup`;

export const metadata = pageMetadata("/", "Veil Browser by BGx | Open-source browser for Windows", description);

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", "@id": site + "/#website", name: "Veil", alternateName: "Veil Browser", url: site + "/" },
    {
      "@type": "SoftwareApplication", name: "Veil", alternateName: "Veil Browser",
      description, url: site + "/", image: site + "/veil-browser.jpg",
      applicationCategory: "BrowserApplication", operatingSystem: "Windows 10 or 11 (64-bit)",
      softwareVersion: version, downloadUrl: download + ".exe", releaseNotes: release,
      author: { "@type": "Person", name: "BGx", url: "https://iambgx.in/" },
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      isPartOf: { "@id": site + "/#website" },
    },
  ],
};

const questions = [
  {
    title: `What’s new in Veil ${version}?`,
    body: <>The new dark theme and private windows have distinct start pages. Searches open in DuckDuckGo by default. If you see a human check, you can switch providers for that search. <a href={release}>Read the release notes</a>.</>,
  },
  {
    title: "Which version should I download?",
    body: <>The installer is for 64-bit Windows 10 and 11. The <a href={download + ".zip"}>ZIP file</a> contains the same installer. Extract it before running setup.</>,
  },
  {
    title: "What can I do in the preview?",
    body: <>Switch between a sample article, a reading view, a second page and a scratchpad. You can type in the scratchpad. The preview discards your notes when you reload this page. <Link href="/guide/">Read the Windows guide</Link>.</>,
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
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }} />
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
            <a className={styles.download} href={download + ".exe"}>
              <Download size={19} /> Download for Windows
            </a>
            <a href="#features" className={styles.tourLink}>Try the preview <ArrowDown size={16} /></a>
          </div>
          <p className={styles.platform}>
            <a href={release}>Latest release · v{version}</a>
            <span>Windows 10 / 11 · 64-bit</span>
          </p>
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
          <Link href="/guide/">Guide</Link>
          <Link href="/terms/">Terms</Link>
          <Link href="/privacy/">Privacy</Link>
          <a href={repository}>GitHub <ArrowUpRight size={14} /></a>
        </nav>
      </footer>
    </div>
  );
}
