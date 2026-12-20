import Link from 'next/link';
import Guide from '../Guide';
import { pageMetadata } from '../metadata';

export const metadata = pageMetadata(
  '/guide/', 'How to use split tabs, Reader Mode and private windows in Veil',
  'Use the Windows browser to take notes beside an article, compare two tabs and keep private browsing separate from regular history.'
);

export default function BrowserGuide() {
  return (
    <Guide title="Read and take notes in Veil">
      <p>Start with the <Link href="/#features">interactive tour</Link> to try the reading tools on a sample article. The steps below apply to the Windows app.</p>
      <h2>Open an article in Reader Mode</h2>
      <p>Press <kbd>Ctrl + L</kbd>, paste the article address and press Enter. When the page finishes loading, select the book icon in the address bar. Select it again to return to the original layout.</p>
      <p>Reader Mode works best on pages with a clear main article. If a page looks incomplete, switch back to the original.</p>
      <h2>Keep notes beside a page</h2>
      <p>Start with just the article open in your workspace. Open Notes from the sidebar or More tools. Create a note, return to the article and choose Split view from More tools. Drag the divider to give either side more room. Choose Exit split view to go back to one pane.</p>
      <h2>Open a private window</h2>
      <p>Press <kbd>Ctrl + Shift + N</kbd> or choose New private window from More tools. Look for the Incognito label in the title bar. Veil skips saved history there and discards private notes when that window closes.</p>
      <p>Downloaded files stay on your device. The <Link href="/privacy/">privacy guide</Link> explains what websites and search providers can still see.</p>
      <h2>When a search asks for verification</h2>
      <p>Use the provider’s form, or choose the one-time search option to send the query to another provider. Choosing it once keeps your default search engine unchanged.</p>
    </Guide>
  );
}
