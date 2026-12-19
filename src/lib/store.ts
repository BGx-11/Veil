import { toast } from 'sonner';
import { create } from 'zustand';

export interface Tab {
  id: string;
  title: string;
  url: string;
  history: string[];
  historyIndex: number;
  loading: boolean;
  error?: string;
  mediaPlaying?: boolean;
  cameraUsing?: boolean;
  micUsing?: boolean;
  muted?: boolean;
  blockedTrackers?: number;
  redirectChain?: string[];
  favicon?: string;
  pinned?: boolean;
  loadProgress?: number;
  reloadKey?: number;
  searchCheck?: boolean;
  readerMode?: boolean;
  zoomLevel?: number; // percentage, default 100
  groupId?: string;
  workspaceId?: string;
}

export interface Workspace {
  id: string;
  name: string;
  icon: string;
  color?: string;
  ephemeral?: boolean;
}

export interface TabGroup {
  id: string;
  name: string;
  color: string; // tailwind color name like 'red', 'blue', 'green', etc.
  collapsed?: boolean;
}

export interface DownloadItem {
  id: string;
  filename: string;
  url: string;
  totalBytes: number;
  receivedBytes: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted';
  updatedAt?: number;
  startTime?: number;
  isPaused?: boolean;
}

export interface ShortcutItem {
  id: string;
  name: string;
  url: string;
  icon: string; // Lucide icon name or URL
  color?: string; // hex color or tailwind class
}

export interface Note {
  id: string;
  title: string;
  content: string;
  updatedAt: number;
}

export interface PasswordEntry {
  id: string;
  domain: string;
  username: string;
  password: string;
  updatedAt: number;
}

export interface BrowserSettings {
  adBlocker: boolean;
  stripReferer: boolean;
  blockCookies: boolean;
  canvasNoise: boolean;
  dnsOverHttps: boolean;
  blockWebRTC: boolean;
  torMode: boolean;
  torStatus?: 'disconnected' | 'connecting' | 'connected';
  httpsOnly: boolean;
  darkMode: boolean;
  normalMode: boolean;
  slmConsent?: boolean;
  torWarningDismissed?: boolean;
  bookmarks: {url: string, title: string, category?: string}[];
  blocklist: string[];
  searchEngine: 'duckduckgo' | 'google' | 'bing' | 'brave' | 'yahoo' | 'searxng';
  searxngUrl: string;
  searchFallback: boolean;
  compactSearch: boolean;
  sidebarApps: ShortcutItem[];
  newTabShortcuts: ShortcutItem[];
  notes: Note[];
  passwords: PasswordEntry[];
  defaultZoom: number; // default zoom percentage for new tabs
  hasCompletedSetup?: boolean;
  useVerticalTabs?: boolean;
}

export const NEWTAB = 'veil://newtab';
export const SETTINGS = 'veil://settings';
export const HISTORY = 'veil://history';

export function isInternal(url: string) {
  return url.startsWith('veil://') || url.startsWith('search://');
}

export function unwrapProxyUrl(url: string): string {
  if (!url) return '';
  try {
    const u = new URL(url);
    if (u.pathname === '/proxy' && u.searchParams.has('url')) {
      return u.searchParams.get('url') || url;
    }
  } catch {}
  return url;
}

export function getInternalTitle(url: string): string {
  if (url === 'veil://settings') return 'Settings';
  if (url === 'veil://downloads') return 'Downloads';
  if (url === 'veil://notes') return 'Notes';
  if (url === 'veil://passwords') return 'Password Manager';
  if (url === 'veil://inspector') return 'Site Inspector';
  if (url === 'veil://history') return 'History';
  if (url === 'veil://bookmarks') return 'Bookmarks';
  if (url === NEWTAB) return 'New Tab';
  if (url.startsWith('search://')) {
    try { return 'Search: ' + decodeURIComponent(url.slice(9)); }
    catch { return 'Search: ' + url.slice(9); }
  }
  return url;
}

function blankTab(workspaceId: string, zoomLevel: number): Tab {
  return {
    id: crypto.randomUUID(), workspaceId, zoomLevel, title: 'New Tab',
    url: NEWTAB, history: [NEWTAB], historyIndex: 0, loading: false,
  };
}

interface BrowserStore {
  tabs: Tab[];
  activeId: string;
  recentlyClosed: Tab[];
  sidebarOpen: boolean;
  sidebarWidth: number;
  splitTabId: string | null;
  findBarOpen: boolean;
  slmOpen: boolean;
  tabSearchOpen: boolean;
  fullscreen: boolean;
  tabGroups: TabGroup[];
  settings: BrowserSettings;
  torLogs: string[];
  downloads: DownloadItem[];
  workspaces: Workspace[];
  activeWorkspaceId: string;
  activeWebPanelUrl: string | null;
  isIncognito: boolean;

  // Actions
  setIsIncognito: (val: boolean) => void;
  setTabs: (tabs: Tab[] | ((prev: Tab[]) => Tab[])) => void;
  setActiveId: (id: string) => void;
  addTab: (url?: string) => void;
  closeTab: (id: string) => void;
  updateTab: (id: string, updates: Partial<Tab>) => void;
  reopenClosedTab: () => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarWidth: (width: number) => void;
  setSplitTabId: (id: string | null) => void;
  setFindBarOpen: (open: boolean) => void;
  setSlmOpen: (open: boolean) => void;
  setTabSearchOpen: (open: boolean) => void;
  setFullscreen: (fs: boolean) => void;
  setWorkspaces: (workspaces: Workspace[]) => void;
  setActiveWorkspaceId: (id: string) => void;
  addWorkspace: (workspace: Workspace) => void;
  removeWorkspace: (id: string) => void;
  setActiveWebPanelUrl: (url: string | null) => void;
  updateSettings: (updates: Partial<BrowserSettings>) => void;
  addToast: (message: string, type?: 'success' | 'info' | 'warning') => void;
  addTorLog: (log: string) => void;

  // Zoom
  zoomIn: (tabId?: string) => void;
  zoomOut: (tabId?: string) => void;
  resetZoom: (tabId?: string) => void;

  // Tab Groups
  addTabGroup: (name: string, color: string) => void;
  removeTabGroup: (id: string) => void;
  toggleGroupCollapse: (id: string) => void;
  moveTabToGroup: (tabId: string, groupId: string | undefined) => void;

  // Downloads
  addOrUpdateDownload: (dl: DownloadItem | (Pick<DownloadItem, "id"> & Partial<DownloadItem>)) => void;
  removeDownload: (id: string) => void;
  clearCompletedDownloads: () => void;
}

export const useBrowserStore = create<BrowserStore>((set, get) => ({
  tabs: [{ id: '1', title: 'New Tab', url: NEWTAB, history: [NEWTAB], historyIndex: 0, loading: false, zoomLevel: 100, workspaceId: 'default' }],
  activeId: '1',
  recentlyClosed: [],
  sidebarOpen: true,
  sidebarWidth: 280,
  splitTabId: null,
  findBarOpen: false,
  slmOpen: false,
  tabSearchOpen: false,
  fullscreen: false,
  tabGroups: [],
  settings: {
    adBlocker: true,
    stripReferer: true,
    blockCookies: true,
    canvasNoise: true,
    dnsOverHttps: true,
    blockWebRTC: true,
    torMode: false,
    torStatus: 'disconnected',
    httpsOnly: false,
    darkMode: false,
    normalMode: false,
    slmConsent: false,
    torWarningDismissed: false,
    bookmarks: [],
    blocklist: [],
    searchEngine: 'duckduckgo',
    compactSearch: false,
    searxngUrl: '',
    searchFallback: false,
    defaultZoom: 100,
    hasCompletedSetup: false,
    useVerticalTabs: true,
    sidebarApps: [
      { id: '1', name: 'Veil AI', url: 'veil://slm', icon: 'Sparkles', color: 'orange-400' },
      { id: '2', name: 'Passwords', url: 'veil://passwords', icon: 'Key', color: 'indigo-500' },
      { id: '3', name: 'Inspector', url: 'veil://inspector', icon: 'Code', color: 'indigo-400' },
      { id: '4', name: 'Notes', url: 'veil://notes', icon: 'FileText', color: 'purple-400' }
    ],
    newTabShortcuts: [
      { id: '1', name: 'GitHub', url: 'https://github.com', icon: 'Github', color: 'slate-800' },
      { id: '2', name: 'X', url: 'https://x.com', icon: 'Twitter', color: 'sky-500' }
    ],
    notes: [],
    passwords: []
  },
  torLogs: [],
  downloads: [],
  workspaces: [
    { id: 'default', name: 'Personal', icon: 'User', color: 'indigo-500' },
    { id: 'work', name: 'Work', icon: 'Briefcase', color: 'orange-500' }
  ],
  activeWorkspaceId: 'default',
  activeWebPanelUrl: null,
  isIncognito: false,

  setIsIncognito: (val) => set({ isIncognito: val }),

  setTabs: (tabsOrFn) => set((state) => ({ 
    tabs: typeof tabsOrFn === 'function' ? tabsOrFn(state.tabs) : tabsOrFn 
  })),

  setActiveId: (id) => set((state) => {
    const tab = state.tabs.find(item => item.id === id);
    if (!tab) return state;
    const workspace = tab.workspaceId ?? 'default';
    if (workspace !== state.activeWorkspaceId) {
      return { activeWorkspaceId: workspace, activeId: id, splitTabId: null, findBarOpen: false };
    }
    if (state.splitTabId === id) return { activeId: id, splitTabId: state.activeId };
    return { activeId: id };
  }),

  addTab: (url?: string) => {
    const id = Math.random().toString(36).slice(2, 11);
    const targetUrl = typeof url === 'string' ? url : NEWTAB;
    const title = getInternalTitle(targetUrl);
    const defaultZoom = get().settings.defaultZoom || 100;
    const currentWorkspaceId = get().activeWorkspaceId;
    set((state) => ({
      tabs: [...state.tabs, { id, title, url: targetUrl, history: [targetUrl], historyIndex: 0, loading: false, zoomLevel: defaultZoom, workspaceId: currentWorkspaceId }],
      activeId: id
    }));
  },

  closeTab: (id) => set(state => {
    const closed = state.tabs.find(tab => tab.id === id);
    if (!closed) return state;
    const tabs = state.tabs.filter(tab => tab.id !== id);
    let activeId = state.activeId;
    if (activeId === id) {
      const next = tabs.find(tab => tab.id === state.splitTabId)
        ?? tabs.filter(tab => (tab.workspaceId ?? 'default') === state.activeWorkspaceId).at(-1)
        ?? blankTab(state.activeWorkspaceId, state.settings.defaultZoom);
      if (!tabs.includes(next)) tabs.push(next);
      activeId = next.id;
    }
    const splitTabId = [id, activeId].includes(state.splitTabId ?? '') ? null : state.splitTabId;
    return { tabs, activeId, splitTabId, recentlyClosed: [closed, ...state.recentlyClosed].slice(0, 10) };
  }),

  updateTab: (id, updates) => {
    set((state) => ({
      tabs: state.tabs.map((t) => (t.id === id ? { ...t, ...updates } : t))
    }));
  },

  reopenClosedTab: () => {
    const { activeWorkspaceId, recentlyClosed } = get();
    const tab = recentlyClosed.find(item => (item.workspaceId ?? 'default') === activeWorkspaceId);
    if (!tab) return get().addToast('No closed tabs in this workspace', 'info');
    const restored = { ...tab, id: crypto.randomUUID(), loading: false, error: undefined };
    set(state => ({
      tabs: [...state.tabs, restored],
      activeId: restored.id,
      recentlyClosed: recentlyClosed.filter(item => item !== tab),
    }));
    get().addToast('Tab restored', 'info');
  },

  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  setSidebarWidth: (width) => set({ sidebarWidth: width }),
  setSplitTabId: (id) => set({ splitTabId: id }),
  setFindBarOpen: (open) => set({ findBarOpen: open }),
  setSlmOpen: (open) => set({ slmOpen: open }),
  setTabSearchOpen: (open) => set({ tabSearchOpen: open }),
  setFullscreen: (fs) => set({ fullscreen: fs }),
  setWorkspaces: (ws) => set({ workspaces: ws }),
  setActiveWorkspaceId: (id) => set(state => {
    if (id === state.activeWorkspaceId || !state.workspaces.some(workspace => workspace.id === id)) return state;
    const existing = state.tabs.find(tab => (tab.workspaceId ?? 'default') === id);
    const tab = existing ?? blankTab(id, state.settings.defaultZoom);
    return {
      activeWorkspaceId: id, activeId: tab.id, splitTabId: null, findBarOpen: false,
      activeWebPanelUrl: null, tabs: existing ? state.tabs : [...state.tabs, tab],
    };
  }),
  addWorkspace: (ws) => set((state) => ({ workspaces: [...state.workspaces, ws] })),
  removeWorkspace: (id) => {
    if (id === 'default') return;
    if (get().activeWorkspaceId === id) get().setActiveWorkspaceId('default');
    set(state => ({
      workspaces: state.workspaces.filter(workspace => workspace.id !== id),
      tabs: state.tabs.filter(tab => tab.workspaceId !== id),
      recentlyClosed: state.recentlyClosed.filter(tab => tab.workspaceId !== id),
    }));
  },
  setActiveWebPanelUrl: (url) => set({ activeWebPanelUrl: url }),
  
  updateSettings: (updates) => set((state) => {
    let nextTabs = state.tabs;
    if (updates.defaultZoom !== undefined) {
      nextTabs = state.tabs.map(t => ({ ...t, zoomLevel: updates.defaultZoom as number }));
    }
    return {
      settings: { ...state.settings, ...updates },
      tabs: nextTabs
    };
  }),

  addToast: (message, type = 'info') => {
    toast[type](message);
  },

  addTorLog: (log) => {
    set((state) => ({ torLogs: [...state.torLogs, log].slice(-20) }));
  },

  // Zoom
  zoomIn: (tabId?: string) => {
    const id = tabId || get().activeId;
    set((state) => ({
      tabs: state.tabs.map(t => t.id === id ? { ...t, zoomLevel: Math.min(300, (t.zoomLevel || 100) + 10) } : t)
    }));
  },
  zoomOut: (tabId?: string) => {
    const id = tabId || get().activeId;
    set((state) => ({
      tabs: state.tabs.map(t => t.id === id ? { ...t, zoomLevel: Math.max(30, (t.zoomLevel || 100) - 10) } : t)
    }));
  },
  resetZoom: (tabId?: string) => {
    const id = tabId || get().activeId;
    const defaultZoom = get().settings.defaultZoom || 100;
    set((state) => ({
      tabs: state.tabs.map(t => t.id === id ? { ...t, zoomLevel: defaultZoom } : t)
    }));
  },

  // Tab Groups
  addTabGroup: (name, color) => {
    const id = Math.random().toString(36).slice(2, 11);
    set((state) => ({ tabGroups: [...state.tabGroups, { id, name, color }] }));
  },
  removeTabGroup: (id) => {
    set((state) => ({
      tabGroups: state.tabGroups.filter(g => g.id !== id),
      tabs: state.tabs.map(t => t.groupId === id ? { ...t, groupId: undefined } : t)
    }));
  },
  toggleGroupCollapse: (id) => {
    set((state) => ({
      tabGroups: state.tabGroups.map(g => g.id === id ? { ...g, collapsed: !g.collapsed } : g)
    }));
  },
  moveTabToGroup: (tabId, groupId) => {
    set((state) => ({
      tabs: state.tabs.map(t => t.id === tabId ? { ...t, groupId } : t)
    }));
  },

  addOrUpdateDownload: (dl) => {
    set((state) => {
      const existing = state.downloads.find(d => d.id === dl.id);
      if (existing) {
        return { downloads: state.downloads.map(d => d.id === dl.id ? { ...d, ...dl } : d) };
      }
      if (!dl.filename || !dl.url || !dl.state || dl.receivedBytes === undefined || dl.totalBytes === undefined) return state;
      const item: DownloadItem = { ...dl, filename: dl.filename, url: dl.url, state: dl.state, totalBytes: dl.totalBytes, receivedBytes: dl.receivedBytes };
      return { downloads: [item, ...state.downloads] };
    });
  },

  removeDownload: (id) => {
    set((state) => ({ downloads: state.downloads.filter(d => d.id !== id) }));
  },

  clearCompletedDownloads: () => {
    set((state) => ({ downloads: state.downloads.filter(d => d.state === 'progressing') }));
  }
}));
