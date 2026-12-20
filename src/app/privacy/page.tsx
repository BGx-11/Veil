import { pageMetadata } from '../metadata';
import Guide from "../Guide";

export const metadata = pageMetadata('/privacy/', 'Privacy in Veil | History, search and private windows',
  'Learn what Veil stores on your computer, what happens in a private window and which requests can reach search providers or other services.');

export default function PrivacyPage() {
  return (
    <Guide title="Privacy in Veil">
      <p>This page describes the desktop app and the interactive preview on this site. In the preview, your note stays in the open page and disappears when you reload it.</p>
      <h2>What stays on this device</h2>
      <p>In a regular window, Veil saves your preferences, bookmarks, shortcuts and notes locally. It keeps browsing history in a database on your computer. Sites can also save cookies and other data in the webview. Opening a page or displaying a site icon can contact that site.</p>
      <p>Use History or the Data section in Settings to clear saved visits. Cookies, cached content, downloads and exported backup files are separate. A backup can contain readable notes and bookmarks. Keep it somewhere private.</p>
      <h2>Private windows</h2>
      <p>Private windows skip Veil’s saved history. Files you download still remain on your computer. Sites you sign in to can identify you, and a private window does not hide your traffic from your network.</p>
      <h2>Search and suggestions</h2>
      <p>Submitting a search sends your query to your selected provider. The optional fallback can send it to another provider if the first returns no results. In a regular window with DuckDuckGo selected, typing can request suggestions before you submit. Veil may also request a Wikipedia summary for your search.</p>
      <h2>Filters and Tor</h2>
      <p>Veil can filter supported requests through a local proxy. Filters can miss requests and can prevent some sites from working. Tor mode applies to supported proxy traffic. Some features can still connect directly. Veil cannot guarantee anonymity.</p>
      <h2>Optional AI features</h2>
      <p>Enabling AI downloads model files from external hosts. Chat can use text from the current page and search summaries use result snippets. The models run on your device. Translation requires a separate model. Turning AI off in Settings leaves downloaded model files in the local cache.</p>
    </Guide>
  );
}
