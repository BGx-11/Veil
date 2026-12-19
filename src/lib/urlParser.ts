import type { BrowserSettings } from './store';

type SearchSettings = Pick<BrowserSettings, 'searchEngine' | 'compactSearch' | 'searxngUrl'>;

export const engineNames = {
  duckduckgo: 'DuckDuckGo', google: 'Google', bing: 'Bing',
  brave: 'Brave', yahoo: 'Yahoo', searxng: 'SearXNG',
};

const websites = {
  duckduckgo: 'https://html.duckduckgo.com/html/',
  google: 'https://www.google.com/search',
  bing: 'https://www.bing.com/search',
  brave: 'https://search.brave.com/search',
  yahoo: 'https://search.yahoo.com/search',
};

function searchFor(query: string, settings?: SearchSettings): string {
  const compact = 'search://' + encodeURIComponent(query);
  if (!settings || settings.compactSearch) return compact;
  const engine = settings.searchEngine;
  let target: URL;
  if (engine === 'searxng') {
    try {
      const root = new URL(settings.searxngUrl);
      if (root.protocol !== 'https:' || root.username || root.password) return compact;
      if (!root.pathname.endsWith('/')) root.pathname += '/';
      target = new URL('search', root);
    } catch {
      // The internal search screen explains how to set up the instance.
      return compact;
    }
  } else {
    target = new URL(websites[engine] ?? websites.duckduckgo);
  }
  target.searchParams.set(engine === 'yahoo' ? 'p' : 'q', query);
  return target.href;
}

export function parseNavigationInput(input: string, settings?: SearchSettings): string {
  const raw = input.trim();
  if (!raw) return '';
  if (raw.startsWith('veil://') || raw.startsWith('search://')) return raw;
  const address = raw.replace(/^["']+|["']+$/g, '').trim();
  const hasScheme = /^https?:\/\//i.test(address);
  const isHost = /^(?:localhost|(?:[\p{L}\p{N}-]+\.)+[\p{L}]{2,}|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:]+\])(?::\d+)?(?:[/?#][^\s]*)?$/iu.test(address);
  if (hasScheme || isHost) {
    try {
      const url = new URL(hasScheme ? address : 'https://' + address);
      if (url.username || url.password) return '';
      return url.href;
    } catch { return ''; }
  }
  if (/^(?:javascript:|data:|file:|[a-z]+:\/\/|[a-z]:[\\/]|\\\\)/i.test(address)) return '';
  return searchFor(raw, settings);
}

// Only an exact search endpoint can offer to re-run the query. Never take
// the query or the destination for this action from untrusted page messages.
export function searchAlternative(address: string) {
  let url: URL;
  try { url = new URL(address); } catch { return null; }
  if (url.username || url.password) return null;
  const provider = (Object.keys(websites) as (keyof typeof websites)[])
    .find(key => websites[key] === url.origin + url.pathname);
  if (!provider) return null;
  const query = url.searchParams.get(provider === 'yahoo' ? 'p' : 'q');
  if (!query?.trim()) return null;
  const engine = provider === 'bing' ? 'duckduckgo' : 'bing';
  const target = new URL(websites[engine]);
  target.searchParams.set('q', query);
  return { provider, engine, url: target.href } as const;
}
