import type { BrowserSettings, ShortcutItem } from './store';

const engines = ['duckduckgo', 'google', 'bing', 'brave', 'yahoo', 'searxng'] as const;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function text(v: unknown, max = 512) {
  if (typeof v !== 'string' || v.length > max) throw new Error('Invalid text');
  return v;
}

export function website(value: string) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Expected a web address');
  }
  return url.href;
}

function list<T>(value: unknown, parse: (item: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(value) || value.length > 50000) throw new Error('Invalid list');
  const ids = new Set<string>();
  return value.map(item => {
    if (!isRecord(item)) throw new Error('Invalid item');
    if (item.id !== undefined) {
      const id = text(item.id);
      if (!id || ids.has(id)) throw new Error('Invalid ID');
      ids.add(id);
    }
    return parse(item);
  });
}

function shortcuts(input: unknown, sidebar: boolean) {
  return list<ShortcutItem>(input, item => {
    const url = text(item.url, 8192);
    const internal = sidebar && /^veil:\/\/(slm|passwords|inspector|notes)$/.test(url);
    return {
      id: text(item.id),
      name: text(item.name),
      url: internal ? url : website(url),
      icon: typeof item.icon === 'string' && /^[a-z0-9]{1,64}$/i.test(item.icon) ? item.icon : 'Globe',
      color: typeof item.color === 'string' && /^#?[a-z0-9-]{1,24}$/i.test(item.color) ? item.color : undefined,
    };
  });
}

// Both directions use the same allowlist. Device state, permissions, network
// overrides and credentials stay out of exports, even for older backups.
export function portableSettings(input: unknown): Partial<BrowserSettings> {
  if (!isRecord(input)) throw new Error('Invalid backup');
  const result: Partial<BrowserSettings> = {};
  for (const key of ['darkMode', 'useVerticalTabs', 'compactSearch'] as const) {
    const value = input[key];
    if (value !== undefined) {
      if (typeof value !== 'boolean') throw new Error('Invalid preference');
      result[key] = value;
    }
  }
  if (input.defaultZoom !== undefined) {
    if (typeof input.defaultZoom !== 'number' || ![80, 90, 100, 110, 125, 150].includes(input.defaultZoom)) {
      throw new Error('Invalid zoom level');
    }
    result.defaultZoom = input.defaultZoom;
  }
  if (input.searchEngine !== undefined) {
    const engine = engines.find(name => name === input.searchEngine);
    if (!engine) throw new Error('Invalid search engine');
    if (engine !== 'searxng') result.searchEngine = engine;
  }
  if (input.bookmarks !== undefined) {
    result.bookmarks = list(input.bookmarks, item => ({
      url: website(text(item.url, 8192)),
      title: text(item.title, 8192),
      category: item.category === undefined ? undefined : text(item.category),
    }));
  }
  if (input.sidebarApps !== undefined) result.sidebarApps = shortcuts(input.sidebarApps, true);
  if (input.newTabShortcuts !== undefined) result.newTabShortcuts = shortcuts(input.newTabShortcuts, false);
  if (input.notes !== undefined) {
    result.notes = list(input.notes, item => {
      if (typeof item.updatedAt !== 'number' || !Number.isSafeInteger(item.updatedAt)) throw new Error('Invalid date');
      return { id: text(item.id), title: text(item.title, 8192), content: text(item.content, 5_000_000), updatedAt: item.updatedAt };
    });
  }
  if (!Object.keys(result).length) throw new Error('Empty backup');
  return result;
}
