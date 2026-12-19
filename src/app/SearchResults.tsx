'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, BookOpen, ExternalLink, Sparkles, Image as ImageIcon, ShoppingBag, Newspaper, Video, Search, AlertTriangle, RefreshCw } from 'lucide-react';
import { getSLMPipeline, removeSLMProgressCallback } from '@/lib/slm';
import { privateProxyQuery } from '@/lib/privateSession';
import { useBrowserStore, type BrowserSettings } from '@/lib/store';
import SiteIcon from '@/app/browser/components/SiteIcon';

interface SearchResult {
  title: string;
  description: string;
  url: string;
  displayUrl: string;
  isImage?: boolean;
  isVideo?: boolean;
  videoId?: string;
  isShopping?: boolean;
  isNews?: boolean;
}

interface KnowledgePanelData {
  title: string;
  extract: string;
  thumbnail?: { source: string };
  content_urls: { desktop: { page: string } };
}

const searchCache = new Map<string, {
  results: SearchResult[];
  page?: number;
  usedEngine: string;
  usedFallback: boolean;
  knowledgePanel?: KnowledgePanelData;
  slmSummary?: string;
}>();

function getCacheKey(query: string, engine: string) {
  const { settings, isIncognito } = useBrowserStore.getState();
  if (isIncognito) return null;
  return JSON.stringify([engine, settings.searxngUrl, settings.torMode,
    settings.searchFallback, settings.slmConsent, query]);
}

function decodeQuery(query: string) {
  try { return decodeURIComponent(query); } catch { return query; }
}

const TABS = [
  { id: 'All', icon: Search },
  { id: 'Images', icon: ImageIcon },
  { id: 'Shopping', icon: ShoppingBag },
  { id: 'News', icon: Newspaper },
  { id: 'Videos', icon: Video },
];

// ─── Parsing Helpers ─────────────────────────────────────────────

/**
 * Extracts the real destination URL from a DuckDuckGo redirect wrapper.
 * DDG wraps results in links like: //duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com&rut=...
 */
function decodeDDGRedirect(rawUrl: string): string {
  if (!rawUrl) return rawUrl;
  try {
    // Handle protocol-relative URLs
    let normalized = rawUrl;
    if (normalized.startsWith('//')) normalized = 'https:' + normalized;

    // Check if this is a DDG redirect link
    if (normalized.includes('duckduckgo.com/l/?') || normalized.includes('duckduckgo.com/y.js?')) {
      const parsed = new URL(normalized);
      const realUrl = parsed.searchParams.get('uddg') || parsed.searchParams.get('u');
      if (realUrl) return realUrl;
    }

    return normalized;
  } catch {
    return rawUrl;
  }
}

/**
 * Resolves a possibly-relative URL against a base, stripping common redirect wrappers.
 */
function resolveUrl(rawUrl: string, engine: string): string {
  if (!rawUrl) return '';
  let url = rawUrl.trim();

  // Strip leading/trailing whitespace from href
  if (url.startsWith('//')) url = 'https:' + url;

  if (engine === 'duckduckgo') {
    url = decodeDDGRedirect(url);
  } else if (engine === 'google') {
    // Google wraps in /url?q=...
    if (url.startsWith('/url?') || url.includes('google.com/url?')) {
      try {
        const parsed = new URL(url, 'https://www.google.com');
        const real = parsed.searchParams.get('q') || parsed.searchParams.get('url');
        if (real) url = real;
      } catch { /* keep original */ }
    }
  }

  // Final validation
  try {
    new URL(url);
    return url;
  } catch {
    // If not a valid absolute URL, try prepending https
    if (url && !url.startsWith('http')) {
      return 'https://' + url;
    }
    return url;
  }
}

// ─── Engine-specific Parsers ─────────────────────────────────────

function parseDuckDuckGo(doc: Document): SearchResult[] {
  const results: SearchResult[] = [];

  // DDG HTML Lite uses .result containers
  const resultNodes = doc.querySelectorAll('.result');
  resultNodes.forEach((node) => {
    // The actual link is on the title anchor
    const titleAnchor = node.querySelector('.result__title a, .result__a') as HTMLAnchorElement | null;
    const snippetEl = node.querySelector('.result__snippet');

    // Also try .result__url for display text
    const displayUrlEl = node.querySelector('.result__url');

    if (titleAnchor) {
      const rawHref = titleAnchor.getAttribute('href') || '';
      const actualUrl = resolveUrl(rawHref, 'duckduckgo');

      // Skip if the URL is empty or just a DDG internal link
      if (!actualUrl || actualUrl.includes('duckduckgo.com/l/?') || actualUrl === 'https://') return;

      const title = titleAnchor.textContent?.trim() || '';
      const description = snippetEl?.textContent?.trim() || '';
      const displayUrl = displayUrlEl?.textContent?.trim() || actualUrl;

      if (title) {
        results.push({ title, description, url: actualUrl, displayUrl });
      }
    }
  });

  // Also try the non-lite DDG format (div.result__body, etc.)
  if (results.length === 0) {
    const altNodes = doc.querySelectorAll('[data-result], .nrn-react-div');
    altNodes.forEach((node) => {
      const linkEl = node.querySelector('a[href]') as HTMLAnchorElement | null;
      const titleEl = node.querySelector('h2, .result__title');
      const snippetEl = node.querySelector('.result__snippet, [data-result] span');
      if (linkEl && titleEl) {
        const actualUrl = resolveUrl(linkEl.getAttribute('href') || '', 'duckduckgo');
        if (actualUrl && !actualUrl.includes('duckduckgo.com')) {
          results.push({
            title: titleEl.textContent?.trim() || '',
            description: snippetEl?.textContent?.trim() || '',
            url: actualUrl,
            displayUrl: actualUrl,
          });
        }
      }
    });
  }

  return results;
}

function parseGoogle(doc: Document): SearchResult[] {
  const results: SearchResult[] = [];

  // Primary selector
  const resultNodes = doc.querySelectorAll('div.g, div.MjjYud div.g');
  resultNodes.forEach((node) => {
    const linkEl = node.querySelector('a[href^="http"], a[href^="/url"]') as HTMLAnchorElement | null;
    const titleEl = node.querySelector('h3');
    // Google uses various classes for snippets
    const snippetEl = node.querySelector(
      'div[data-sncf], div.VwiC3b, span.aCOpRe, div[style="-webkit-line-clamp:2"], div.IsZvec'
    );

    if (linkEl && titleEl) {
      const actualUrl = resolveUrl(linkEl.getAttribute('href') || '', 'google');
      if (actualUrl) {
        results.push({
          title: titleEl.textContent?.trim() || '',
          description: snippetEl?.textContent?.trim() || '',
          url: actualUrl,
          displayUrl: actualUrl,
        });
      }
    }
  });

  // Fallback: broader selector
  if (results.length === 0) {
    const altNodes = doc.querySelectorAll('div[data-sokoban-container], div.g');
    altNodes.forEach((node) => {
      const linkEl = node.querySelector('a') as HTMLAnchorElement | null;
      const titleEl = node.querySelector('h3, [role="heading"]');
      if (linkEl && titleEl) {
        const actualUrl = resolveUrl(linkEl.getAttribute('href') || '', 'google');
        if (actualUrl && !actualUrl.includes('google.com/search')) {
          results.push({
            title: titleEl.textContent?.trim() || '',
            description: '',
            url: actualUrl,
            displayUrl: actualUrl,
          });
        }
      }
    });
  }

  return results;
}

function parseBrave(doc: Document): SearchResult[] {
  const results: SearchResult[] = [];

  // Brave uses .snippet elements
  const selectors = [
    '.snippet[data-type="web"]',
    '.snippet',
    'div.fdb',
    'div[data-pos]',
  ];

  for (const selector of selectors) {
    const nodes = doc.querySelectorAll(selector);
    nodes.forEach((node) => {
      const linkEl = node.querySelector('a[href^="http"]') as HTMLAnchorElement | null;
      const titleEl = node.querySelector(
        '.title, .snippet-title, .heading, h2, h3'
      );
      const snippetEl = node.querySelector(
        '.snippet-description, .snippet-content, .description, p'
      );

      if (linkEl && titleEl) {
        const actualUrl = linkEl.getAttribute('href') || '';
        if (actualUrl && !actualUrl.includes('search.brave.com')) {
          results.push({
            title: titleEl.textContent?.trim() || '',
            description: snippetEl?.textContent?.trim() || '',
            url: actualUrl,
            displayUrl: actualUrl,
          });
        }
      }
    });
    if (results.length > 0) break;
  }

  return results;
}

function parseBing(doc: Document): SearchResult[] {
  const results: SearchResult[] = [];

  const resultNodes = doc.querySelectorAll('.b_algo, li.b_algo');
  resultNodes.forEach((node) => {
    const linkEl = node.querySelector('h2 a, h2 > a') as HTMLAnchorElement | null;
    const snippetEl = node.querySelector('.b_caption p, .b_algoSlug, .b_paractl, .b_dList');

    if (linkEl) {
      let actualUrl = linkEl.getAttribute('href') || '';
      if (actualUrl.startsWith('//')) actualUrl = 'https:' + actualUrl;

      if (actualUrl) {
        results.push({
          title: linkEl.textContent?.trim() || '',
          description: snippetEl?.textContent?.trim() || '',
          url: actualUrl,
          displayUrl: actualUrl,
        });
      }
    }
  });

  return results;
}

function parseYahoo(doc: Document): SearchResult[] {
  const results: SearchResult[] = [];

  const resultNodes = doc.querySelectorAll('.compTitle, .algo');
  resultNodes.forEach((node) => {
    const linkEl = (node.querySelector('a') || (node.tagName.toLowerCase() === 'a' ? node : null)) as HTMLAnchorElement | null;
    const titleEl = node.querySelector('h3, .title');
    let snippetEl = node.querySelector('.compText, p');
    
    if (!snippetEl && node.nextElementSibling && (node.nextElementSibling.classList.contains('compText') || node.nextElementSibling.querySelector('.compText'))) {
      snippetEl = node.nextElementSibling;
    }

    if (linkEl && titleEl) {
      let actualUrl = linkEl.getAttribute('href') || '';
      if (actualUrl.includes('/RU=')) {
        try {
          const match = actualUrl.match(/\/RU=([^\/]+)/);
          if (match) actualUrl = decodeURIComponent(match[1]);
        } catch {}
      }

      if (actualUrl && actualUrl.startsWith('http') && !actualUrl.includes('search.yahoo.com')) {
        results.push({
          title: titleEl.textContent?.trim() || '',
          description: snippetEl?.textContent?.trim() || '',
          url: actualUrl,
          displayUrl: actualUrl,
        });
      }
    }
  });

  return results;
}

// ─── Main Component ──────────────────────────────────────────────

export default function SearchResults({ query, onNavigate }: { query: string; onNavigate: (url: string) => void }) {
  const [results, setResults] = useState<SearchResult[]>([]);
  const [knowledgePanel, setKnowledgePanel] = useState<KnowledgePanelData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [slmSummary, setSlmSummary] = useState<string | null>(null);
  const [slmGenerating, setSlmGenerating] = useState(false);
  const [slmProgress, setSlmProgress] = useState('Analyzing results...');
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [activeTab, setActiveTab] = useState('All');
  const [visibleCount, setVisibleCount] = useState(30);
  const preferred = useBrowserStore(state => state.settings.searchEngine);
  const [oneTimeEngine, setOneTimeEngine] = useState<BrowserSettings['searchEngine'] | null>(null);
  const engine = oneTimeEngine ?? preferred;
  const [usedEngine, setUsedEngine] = useState<string | null>(null);
  const [usedFallback, setUsedFallback] = useState(false);
  const [captchaEngine, setCaptchaEngine] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [retryKey, setRetryKey] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);

  const [moreStatus, setMoreStatus] = useState('');

  const buildSearchUrl = useCallback((engine: string, q: string, pageNum: number = 0) => {
    switch (engine) {
      case 'yahoo':
        return `https://search.yahoo.com/search?p=${encodeURIComponent(q)}${pageNum > 0 ? `&b=${pageNum * 10 + 1}` : ''}`;
      case 'duckduckgo':
        return `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`; // DDG HTML pagination is complex
      case 'google':
        return `https://www.google.com/search?q=${encodeURIComponent(q)}${pageNum > 0 ? `&start=${pageNum * 10}` : ''}`;
      case 'brave':
        return `https://search.brave.com/search?q=${encodeURIComponent(q)}${pageNum > 0 ? `&offset=${pageNum}` : ''}`;
      default: // bing
        return `https://www.bing.com/search?q=${encodeURIComponent(q)}${pageNum > 0 ? `&first=${pageNum * 10 + 1}` : ''}`;
    }
  }, []);

  const parseResults = useCallback((doc: Document, engine: string): SearchResult[] => {
    switch (engine) {
      case 'yahoo':      return parseYahoo(doc);
      case 'duckduckgo': return parseDuckDuckGo(doc);
      case 'google':     return parseGoogle(doc);
      case 'brave':      return parseBrave(doc);
      default:           return parseBing(doc);
    }
  }, []);

  const fetchAndParse = useCallback(async (engine: string, q: string, pageNum: number = 0): Promise<{ results: SearchResult[]; isCaptcha: boolean }> => {
    if (engine === 'searxng') {
      let target: URL;
      try {
        const base = new URL(useBrowserStore.getState().settings.searxngUrl);
        if (base.protocol !== 'https:' || base.username || base.password) throw new Error();
        target = new URL('search', base.href.endsWith('/') ? base.href : `${base.href}/`);
      } catch { throw new Error('Enter a valid HTTPS SearXNG instance URL in Settings.'); }
      target.searchParams.set('q', q);
      target.searchParams.set('format', 'json');
      target.searchParams.set('pageno', String(pageNum + 1));
      const response = await fetch(`http://127.0.0.1:8181/proxy?url=${encodeURIComponent(target.href)}&raw=true${privateProxyQuery(useBrowserStore.getState().isIncognito)}`);
      if (!response.ok) throw new Error(`SearXNG returned ${response.status}. Check that its JSON API is enabled.`);
      const data = await response.json();
      if (!Array.isArray(data.results)) throw new Error('The SearXNG response did not contain search results.');
      const results: SearchResult[] = data.results.flatMap((item: unknown) => {
        if (!item || typeof item !== 'object') return [];
        const row = item as Record<string, unknown>;
        if (typeof row.url !== 'string' || typeof row.title !== 'string') return [];
        try {
          const url = new URL(row.url);
          if (url.protocol !== 'http:' && url.protocol !== 'https:') return [];
          return [{ title: row.title, url: url.href, displayUrl: url.hostname, description: typeof row.content === 'string' ? row.content : '' }];
        } catch { return []; }
      });
      return { results, isCaptcha: false };
    }
    const targetUrl = buildSearchUrl(engine, q, pageNum);
    const searchUrl = `http://127.0.0.1:8181/proxy?url=${encodeURIComponent(targetUrl)}&raw=true${privateProxyQuery(useBrowserStore.getState().isIncognito)}`;

    const response = await fetch(searchUrl, { signal: AbortSignal.timeout(28000) });
    if (!response.ok) throw new Error(`Search request failed (HTTP ${response.status})`);
    if (response.headers.get('X-Veil-Blocked')) throw new Error('A filter blocked the search request.');
    const html = await response.text();

    // Detect CAPTCHA / bot-block pages
    const isCaptcha =
      html.includes('anomaly-modal') ||
      html.includes('unusual traffic') ||
      html.includes('are not a robot') ||
      html.includes('g-recaptcha') ||
      (html.includes('challenge') && html.includes('confirm') && html.includes('human'));

    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const parsed = parseResults(doc, engine);

    return { results: parsed, isCaptcha };
  }, [buildSearchUrl, parseResults]);

  // ── Main search effect ──
  useEffect(() => {
    let alive = true;
    let progressCb: ((data: import('@/lib/slm').ModelProgress) => void) | undefined;
    
    const timer = window.setTimeout(async () => {
      const cleanQuery = decodeQuery(query);
      const cacheKey = getCacheKey(cleanQuery, engine);

      setSlmGenerating(false);
      setMoreStatus('');
      setPage(0);
      setVisibleCount(30);
      setCaptchaEngine(null);
      setKnowledgePanel(null);
      // Skip fetch if we have a valid cache entry
      if (cacheKey && searchCache.has(cacheKey) && !window.location.hash.includes('retry')) {
        const cached = searchCache.get(cacheKey);
        if (cached && cached.results) {
          setPage(cached.page ?? 0);
          setResults(cached.results);
          setUsedEngine(cached.usedEngine);
          setUsedFallback(cached.usedFallback);
          setKnowledgePanel(cached.knowledgePanel || null);
          setSlmSummary(cached.slmSummary || null);
          setLoading(false);
          setError(null);
          return;
        }
      }

      setLoading(true);
      setError(null);
      setErrorDetail(null);
      setSlmSummary(null);
      setResults([]);
      setUsedFallback(false);


      try {

          let parsed: SearchResult[] = [];
          let finalEngine = engine;
          let wasCaptcha = false;
          let primaryError = '';

          // ── Try the primary search engine ──
          try {
            const result = await fetchAndParse(engine, cleanQuery);
            parsed = result.results;
            wasCaptcha = result.isCaptcha;
            if (!parsed.length && wasCaptcha && alive) setCaptchaEngine(engine);
          } catch (err) {
            if (engine === 'searxng') throw err;
            primaryError = err instanceof Error ? err.message : 'Search unavailable';
          }

          // Fallback sends the query to another provider, so require explicit opt-in.
          if (!alive) return;
          const allowFallback = !oneTimeEngine && useBrowserStore.getState().settings.searchFallback && !useBrowserStore.getState().isIncognito;
          if (allowFallback && parsed.length === 0 && engine !== 'yahoo' && engine !== 'searxng') {
            console.log(`Primary engine "${engine}" returned 0 results${wasCaptcha ? ' (CAPTCHA detected)' : ''}, falling back to Yahoo...`);
            try {
              const fallbackResult = await fetchAndParse('yahoo', cleanQuery);
              if (fallbackResult.results.length > 0) {
                parsed = fallbackResult.results;
                finalEngine = 'yahoo';
                if (alive) {
                  setUsedFallback(true);
                }
              }
            } catch (err) {
              console.warn('Yahoo fallback also failed:', err instanceof Error ? err.message : String(err));
            }
          }

          // ── Second fallback to Bing if Yahoo failed ──
          if (allowFallback && parsed.length === 0 && engine !== 'bing' && engine !== 'searxng') {
            try {
              const fallbackResult = await fetchAndParse('bing', cleanQuery);
              if (fallbackResult.results.length > 0) {
                parsed = fallbackResult.results;
                finalEngine = 'bing';
                if (alive) {
                  setUsedFallback(true);
                }
              }
            } catch { /* all fallbacks exhausted */ }
          }

          if (!alive) return;
          setUsedEngine(finalEngine);

          if (parsed.length > 0) {
            // Deduplicate by URL
            const seen = new Set<string>();
            const deduped = parsed.filter(r => {
              const key = r.url.replace(/\/$/, '').toLowerCase();
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
            });

            setResults(deduped);


            // Initialize cache entry
            const currentCache = { results: deduped, usedEngine: finalEngine, usedFallback: engine !== finalEngine };
            if (cacheKey) {
              if (searchCache.size >= 40) {
                const oldest = searchCache.keys().next().value;
                if (oldest) searchCache.delete(oldest);
              }
              searchCache.set(cacheKey, currentCache);
            }

            // ── SLM AI Summary ──
            if (useBrowserStore.getState().settings.slmConsent) {
              setSlmGenerating(true);
            (async () => {
              try {
                progressCb = (data) => {
                  if (data.status === 'downloading' && alive) {
                    setSlmProgress('Downloading Veil Neural Engine...');
                    setDownloadProgress((data.loaded / data.total) * 100);
                  } else if (data.status === 'init' && alive) {
                    setSlmProgress('Initializing AI Engine...');
                    setDownloadProgress(0);
                  } else if (data.status === 'ready' && alive) {
                    setSlmProgress('Summarizing results...');
                  }
                };
                const engine = await getSLMPipeline(progressCb);
                if (!alive) return;
                const contextText = deduped.slice(0, 3).map((r) => r.title + ': ' + r.description).join('\n');
                const messagesArray: { role: 'system' | 'user'; content: string }[] = [
                  { role: 'system', content: 'You are Veil AI, a highly intelligent browser assistant. Your task is to read the provided search results and synthesize a precise, exceptionally well-reasoned, and accurate summary paragraph that directly answers the user\'s query. Ensure it is factually correct and concise.' },
                  { role: 'user', content: `Query: ${cleanQuery}\n\nResults:\n${contextText}` }
                ];

                const chunks = await engine.chat.completions.create({
                  messages: messagesArray,
                  temperature: 0.1,
                  top_p: 0.9,
                  stream: true,
                });

                let fullText = "";
                for await (const chunk of chunks) {
                  if (!alive) {
                    engine.interruptGenerate();
                    break;
                  }
                  const text = chunk.choices[0]?.delta?.content || "";
                  fullText += text;
                  setSlmSummary(fullText);
                }

                if (alive) {
                  const cc = cacheKey && searchCache.get(cacheKey);
                  if (cc) cc.slmSummary = fullText;
                }
              } catch (e) {
                if (alive) { setSlmProgress(`AI Error: ${e instanceof Error ? e.message : String(e)}`); setSlmGenerating(false); }
              } finally {
                if (alive) setSlmGenerating(false);
              }
            })();
            } else {
              setSlmGenerating(false);
            }
          } else {
            if (primaryError) {
              setError(primaryError);
              setErrorDetail('Could not get results from ' + engine + '. Try again or choose a different provider for this search.');
            } else if (wasCaptcha) {
              setError('Search engine returned a CAPTCHA challenge');
              setErrorDetail(`${engine} detected automated access. Try switching to a different search engine in Settings, or try again later.`);
            } else {
              setError('No results to display');
              setErrorDetail('Try different words, or open the results page on ' + engine + '.');
            }
          }

          if (!parsed.length) return;
          setLoading(false);
          // Wikipedia is fetched directly by the webview, so skip it when Tor is requested.
          try {
            if (useBrowserStore.getState().settings.torMode || useBrowserStore.getState().isIncognito || engine === 'searxng') throw new Error('Wikipedia lookup disabled for this search');
            const cleanQ = decodeQuery(query).trim();
            let wikiRes = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(cleanQ)}`);
            let data = await wikiRes.json();
            if (data.type === 'disambiguation' || data.title === 'Not found.') {
              const searchRes = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleanQ)}&utf8=&format=json&origin=*`);
              const searchData = await searchRes.json();
              if (searchData?.query?.search?.length > 0) {
                wikiRes = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(searchData.query.search[0].title)}`);
                data = await wikiRes.json();
              }
            }
            if (data.type !== 'disambiguation' && data.title !== 'Not found.' && data.extract && alive) {
              setKnowledgePanel(data);
              const cc = cacheKey && searchCache.get(cacheKey);
              if (cc) cc.knowledgePanel = data;
            } else if (alive) {
              setKnowledgePanel(null);
            }
          } catch {
            if (alive) setKnowledgePanel(null);
          }
        } catch (err) {
          if (alive) {
            setError(err instanceof Error ? err.message : String(err));
            setErrorDetail(engine === 'searxng' ? 'Check the instance URL and ensure its JSON search API is enabled.' : 'The local proxy may be unavailable, or the search service may be blocking requests.');
          }
        } finally {
          if (alive) setLoading(false);
        }
    }, 0);

    return () => { window.clearTimeout(timer); alive = false; if (progressCb) removeSLMProgressCallback(progressCb); };
  }, [query, fetchAndParse, retryKey, engine, oneTimeEngine]);

  const decoded = decodeQuery(query);
  const getDomain = (url: string) => { try { return new URL(url).hostname; } catch { return url; } };

  const handleRetry = () => {
    const cleanQuery = decodeQuery(query);
    const cacheKey = getCacheKey(cleanQuery, engine);
    if (cacheKey) searchCache.delete(cacheKey);

    setResults([]);
    setError(null);
    setErrorDetail(null);
    setLoading(true);
    setPage(0);
    setMoreStatus('');
    setRetryKey(value => value + 1);
  };

  const handleLoadMore = async () => {
    if (loadingMore || !usedEngine) return;
    if (visibleCount < results.length) {
      setVisibleCount(count => count + 30);
      return;
    }
    setLoadingMore(true);
    setMoreStatus('');
    const nextPage = page + 1;
    const cleanQuery = decodeQuery(query);
    const key = getCacheKey(cleanQuery, engine);
    const cached = key && searchCache.get(key);
    try {
      const response = await fetchAndParse(usedEngine, cleanQuery, nextPage);
      const seen = new Set(results.map(result => result.url));
      const added = response.results.filter(result => {
        if (seen.has(result.url)) return false;
        seen.add(result.url);
        return true;
      });
      if (!added.length) {
        setMoreStatus(response.isCaptcha ? 'The search provider requested verification.' : 'No more results');
        return;
      }
      const combined = [...results, ...added];
      setResults(combined);
      if (cached) {
        cached.results = combined;
        cached.page = nextPage;
      }
      setPage(nextPage);
      setVisibleCount(count => count + 30);
    } catch {
      setMoreStatus('Could not load more results. Try again.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="w-full h-full overflow-y-auto" style={{ background: 'transparent' }}>
      <div className="max-w-6xl mx-auto px-6 py-8 flex flex-col gap-6">

        {/* Header & Tabs */}
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
              Results for <span style={{ color: 'var(--accent)' }}>{decoded}</span>
            </h1>
            {usedFallback && usedEngine && (
              <span
                className="text-xs font-medium px-2.5 py-1 rounded-full"
                style={{ background: 'var(--warning-surface, rgba(245, 158, 11, 0.1))', color: 'var(--warning, #f59e0b)', border: '1px solid rgba(245, 158, 11, 0.2)' }}
              >
                via {usedEngine}
              </span>
            )}
          </div>
          <div className="flex gap-2 border-b" style={{ borderColor: 'var(--glass-border)' }}>
            {TABS.map(tab => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id} 
                  onClick={() => { 
                    if (tab.id === 'All') {
                      setActiveTab(tab.id); setVisibleCount(30); 
                    } else {
                      // Navigate to native search engines
                      const q = encodeURIComponent(decodeQuery(query));
                      const endpoints: Record<string, Record<string, string>> = {
                        google: { Images: 'https://www.google.com/search?tbm=isch&q=', Videos: 'https://www.google.com/search?tbm=vid&q=', News: 'https://www.google.com/search?tbm=nws&q=', Shopping: 'https://www.google.com/search?tbm=shop&q=' },
                        bing: { Images: 'https://www.bing.com/images/search?q=', Videos: 'https://www.bing.com/videos/search?q=', News: 'https://www.bing.com/news/search?q=', Shopping: 'https://www.bing.com/shop?q=' },
                        duckduckgo: { Images: 'https://duckduckgo.com/?iax=images&ia=images&q=', Videos: 'https://duckduckgo.com/?iax=videos&ia=videos&q=', News: 'https://duckduckgo.com/?iar=news&ia=news&q=', Shopping: 'https://duckduckgo.com/?ia=shopping&q=' },
                        brave: { Images: 'https://search.brave.com/images?q=', Videos: 'https://search.brave.com/videos?q=', News: 'https://search.brave.com/news?q=', Shopping: 'https://search.brave.com/search?q=' },
                        yahoo: { Images: 'https://images.search.yahoo.com/search/images?p=', Videos: 'https://video.search.yahoo.com/search/video?p=', News: 'https://news.search.yahoo.com/search?p=', Shopping: 'https://search.yahoo.com/search?p=' },
                      };
                      if (engine === 'searxng') {
                        try {
                          const base = new URL(useBrowserStore.getState().settings.searxngUrl);
                          if (base.protocol !== 'https:') throw new Error();
                          const target = new URL('search', base.href.endsWith('/') ? base.href : `${base.href}/`);
                          target.searchParams.set('q', decodeQuery(query));
                          target.searchParams.set('categories', ({ Images: 'images', Videos: 'videos', News: 'news', Shopping: 'general' } as Record<string, string>)[tab.id]);
                          onNavigate(target.href);
                        } catch { useBrowserStore.getState().addToast('Set a valid SearXNG instance in Settings.', 'warning'); }
                      } else {
                        onNavigate(`${endpoints[engine]?.[tab.id] || endpoints.bing[tab.id]}${q}`);
                      }
                    }
                  }}
                  className="flex items-center gap-2 px-4 py-2.5 text-sm font-semibold transition-colors relative"
                  style={{ color: isActive ? 'var(--accent)' : 'var(--text-tertiary)' }}
                >
                  <Icon size={16} /> {tab.id}
                  {isActive && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-full" style={{ background: 'var(--accent)', boxShadow: 'var(--shadow-glow-accent)' }} />
                  )}
                </button>
              );
            })}
          </div>
          {captchaEngine && usedFallback && (
            <div className="flex items-center justify-between p-4 rounded-xl mt-2" style={{ background: 'var(--warning-surface, rgba(245, 158, 11, 0.1))', border: '1px solid var(--warning, #f59e0b)' }}>
              <div className="flex items-center gap-3">
                <AlertTriangle size={20} style={{ color: 'var(--warning, #f59e0b)' }} />
                <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                  <strong>{captchaEngine}</strong> requested a CAPTCHA. This search used {usedEngine}. Your default search engine was not changed.
                </span>
              </div>
              <button 
                onClick={() => onNavigate(buildSearchUrl(captchaEngine, decodeQuery(query)))}
                className="px-4 py-2 rounded-lg text-sm font-bold shadow-md transition-transform active:scale-95 whitespace-nowrap"
                style={{ background: 'var(--warning, #f59e0b)', color: 'white' }}
              >
                Solve CAPTCHA
              </button>
            </div>
          )}
        </div>

        <div className="flex gap-8 items-start">
          {/* Main Results */}
          <div className="flex-1 flex flex-col gap-4 min-w-0">
            {oneTimeEngine && <p className="text-sm text-[var(--text-secondary)]">Using {oneTimeEngine} for this search. Your default is still {preferred}.</p>}
            {loading && (
              <div className="flex flex-col gap-4 animate-fade-in">
                <div className="flex items-center gap-2 text-sm font-medium" style={{ color: 'var(--text-tertiary)' }}>
                  <Loader2 size={16} className="animate-spin" /> Searching…
                </div>
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="p-4 rounded-xl" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
                    <div className="w-1/3 h-3 rounded-full mb-3 animate-pulse" style={{ background: 'var(--glass-bg-active)' }} />
                    <div className="w-3/4 h-5 rounded-full mb-3 animate-pulse" style={{ background: 'var(--glass-bg-active)' }} />
                    <div className="w-full h-3 rounded-full mb-2 animate-pulse" style={{ background: 'var(--glass-bg-active)' }} />
                    <div className="w-2/3 h-3 rounded-full animate-pulse" style={{ background: 'var(--glass-bg-active)' }} />
                  </div>
                ))}
              </div>
            )}

            {error && !loading && (
              <div className="p-6 rounded-xl text-center" style={{ background: 'var(--danger-surface, rgba(239, 68, 68, 0.05))', border: '1px solid rgba(239, 68, 68, 0.2)' }}>
                <div className="flex items-center justify-center gap-2 mb-2">
                  <AlertTriangle size={18} style={{ color: 'var(--danger, #ef4444)' }} />
                  <span className="font-semibold" style={{ color: 'var(--danger, #ef4444)' }}>{error}</span>
                </div>
                {errorDetail && (
                  <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>{errorDetail}</p>
                )}
                <div className="flex flex-wrap justify-center gap-2">
                <button
                  onClick={handleRetry}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium transition-all"
                  style={{ background: 'var(--glass-bg-active)', color: 'var(--text-primary)', border: '1px solid var(--glass-border)' }}
                >
                  <RefreshCw size={14} /> Try Again
                </button>
                {engine !== 'searxng' && (
                  <button type="button" className="glass-btn rounded-full px-4 py-2 text-sm"
                    onClick={() => onNavigate(buildSearchUrl(engine, decoded))}>Open {engine} results</button>
                )}
                <button type="button" className="glass-btn-accent rounded-full px-4 py-2 text-sm"
                  onClick={() => setOneTimeEngine(engine === 'bing' ? 'duckduckgo' : 'bing')}>
                  {engine === 'bing' ? 'Try DuckDuckGo once' : 'Try Bing once'}
                </button>
                </div>
              </div>
            )}

            {!loading && !error && results.length === 0 && (
              <div className="p-6 rounded-xl text-center font-medium" style={{ background: 'var(--glass-bg)', color: 'var(--text-tertiary)' }}>
                No results found.
              </div>
            )}

            {!loading && !error && results.length > 0 && (() => {
              // We only render "All" (Web) results natively in Veil Browser.
              // Other tabs redirect to the search engine's native experience.
              if (activeTab !== 'All') {
                return (
                  <div className="p-6 rounded-xl text-center font-medium" style={{ background: 'var(--glass-bg)', color: 'var(--text-tertiary)' }}>
                    Redirecting to native {activeTab.toLowerCase()} search...
                  </div>
                );
              }

              if (results.length === 0) {
                return (
                  <div className="p-6 rounded-xl text-center font-medium" style={{ background: 'var(--glass-bg)', color: 'var(--text-tertiary)' }}>
                    No {activeTab.toLowerCase()} results found.
                  </div>
                );
              }

              return (
                <div className="flex flex-col gap-4">
                  {results.slice(0, visibleCount).map((r, i) => {
                    const domain = getDomain(r.url);
                    return (
                      <div
                        key={`${r.url}-${i}`}
                        role="link" tabIndex={0}
                        onKeyDown={event => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            if (event.ctrlKey || event.metaKey) useBrowserStore.getState().addTab(r.url);
                            else onNavigate(r.url);
                          }
                        }}
                        className="group flex flex-col p-4 rounded-xl cursor-pointer transition-all duration-200"
                        style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}
                        onClick={(e) => {
                          if (e.ctrlKey || e.metaKey) {
                            useBrowserStore.getState().addTab(r.url);
                          } else {
                            onNavigate(r.url);
                          }
                        }}
                        onAuxClick={(e) => {
                          if (e.button === 1) { // Middle click
                            useBrowserStore.getState().addTab(r.url);
                          }
                        }}
                        onMouseEnter={e => { e.currentTarget.style.background = 'var(--glass-bg-hover)'; e.currentTarget.style.borderColor = 'var(--glass-border-hover)'; }}
                        onMouseLeave={e => { e.currentTarget.style.background = 'var(--glass-bg)'; e.currentTarget.style.borderColor = 'var(--glass-border)'; }}
                      >
                      <div className="flex items-center gap-2 mb-2">
                        <SiteIcon url={r.url} size={16} />
                        <span className="text-xs font-medium truncate" style={{ color: 'var(--text-tertiary)' }}>{domain}</span>
                      </div>
                      <h3 className="text-base font-semibold mb-1.5 group-hover:underline decoration-2 underline-offset-2" style={{ color: 'var(--accent)', textDecorationColor: 'var(--accent-glow)' }}>
                        {r.title}
                      </h3>
                        {r.description && (
                          <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{r.description}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            {!loading && !error && activeTab === 'All' && results.length > 0 && (
              <div className="flex flex-col items-center gap-3 mt-4 pb-8">
                {moreStatus && <p role="status" className="text-sm text-[var(--text-secondary)]">{moreStatus}</p>}
                <button
                  onClick={handleLoadMore}
                  disabled={loadingMore || moreStatus === 'No more results'}
                  className="px-6 py-2.5 rounded-full text-sm font-semibold transition-all duration-200 disabled:opacity-50 flex items-center gap-2"
                  style={{ background: 'var(--glass-bg-active)', color: 'var(--text-primary)', border: '1px solid var(--glass-border)' }}
                  onMouseEnter={e => { if (!loadingMore) e.currentTarget.style.background = 'var(--glass-bg-hover)'; }}
                  onMouseLeave={e => { if (!loadingMore) e.currentTarget.style.background = 'var(--glass-bg-active)'; }}
                >
                  {loadingMore ? (
                    <><Loader2 size={16} className="animate-spin" /> Loading...</>
                  ) : (
                    'Load More Results'
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Sidebar Panels (AI & Wiki) */}
          {(knowledgePanel || slmSummary || slmGenerating) && activeTab === 'All' && (
            <div className="hidden lg:flex flex-col gap-4 w-[340px] flex-shrink-0">
              {/* Veil AI Summary */}
              <div className="rounded-xl overflow-hidden" style={{ background: 'var(--glass-bg)', border: '1px solid var(--violet-glow)', boxShadow: 'var(--shadow-glow-violet)' }}>
                <div className="px-4 py-3 border-b flex items-center gap-2" style={{ borderColor: 'var(--glass-border)', background: 'var(--violet-glow)' }}>
                  <Sparkles size={16} style={{ color: 'var(--violet)' }} />
                  <h3 className="text-sm font-bold tracking-wide" style={{ color: 'var(--violet)' }}>Veil AI</h3>
                </div>
                <div className="p-4">
                  {slmGenerating && !slmSummary && (
                    <div className="flex flex-col gap-3">
                      <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--text-tertiary)' }}>
                        <Loader2 size={14} className="animate-spin" /> {slmProgress}
                      </div>
                      {downloadProgress > 0 && (
                        <div className="w-full h-1 rounded-full overflow-hidden" style={{ background: 'var(--glass-bg-active)' }}>
                          <div className="h-full rounded-full transition-all duration-300" style={{ width: `${downloadProgress}%`, background: 'var(--violet)' }} />
                        </div>
                      )}
                    </div>
                  )}
                  {slmSummary && (
                    <p className="text-sm leading-relaxed" style={{ color: 'var(--text-primary)' }}>{slmSummary}</p>
                  )}
                </div>
              </div>

              {/* Wikipedia Panel */}
              {knowledgePanel && (
                <div className="rounded-xl overflow-hidden" style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
                  {knowledgePanel.thumbnail && (
                    <div className="w-full h-32 bg-cover bg-center" style={{ backgroundImage: `url(${knowledgePanel.thumbnail.source})` }} />
                  )}
                  <div className="p-4 flex flex-col gap-3">
                    <h3 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>{knowledgePanel.title}</h3>
                    <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{knowledgePanel.extract}</p>
                    <div className="h-px w-full" style={{ background: 'var(--glass-border)' }} />
                    <button
                      className="flex items-center gap-2 text-xs font-semibold w-max transition-colors"
                      style={{ color: 'var(--text-tertiary)' }}
                      onClick={() => onNavigate(knowledgePanel.content_urls.desktop.page)}
                      onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-primary)'; }}
                      onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-tertiary)'; }}
                    >
                      <BookOpen size={14} /> Wikipedia <ExternalLink size={12} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
