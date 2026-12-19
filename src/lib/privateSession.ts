// Each webview window gets its own in-memory proxy session identifier.
let sessionId: string | undefined;
export function privateProxyQuery(isPrivate: boolean): string {
  if (!isPrivate || typeof window === 'undefined') return '';
  if (!sessionId) {
    sessionId = crypto.randomUUID();
    import('@tauri-apps/api/core').then(({ invoke }) => invoke('register_private_session', { session: sessionId })).catch(() => {});
  }
  return `&incognito=true&session=${encodeURIComponent(sessionId)}`;
}
