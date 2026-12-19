// Default shortcuts use bundled Simple Icons v14.15.0, so opening a tab
// doesn't depend on the proxy or tell those sites about the visit.
export function bundledSiteIcon(pageUrl: string): string | undefined {
  try {
    const url = new URL(pageUrl);
    if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)) return;
    switch (url.host.replace(/^www\./, '')) {
      case 'github.com': return '/icons/github.svg';
      case 'twitter.com':
      case 'x.com': return '/icons/x.svg';
      case 'veil.iambgx.in':
      case 'iambgx.in': return '/mark.svg';
    }
  } catch { /* Internal tabs and incomplete addresses have no site icon. */ }
}

export function faviconCandidates(pageUrl: string, declaredIcon?: string): string[] {
  try {
    const page = new URL(pageUrl);
    if (!['http:', 'https:'].includes(page.protocol) || page.username || page.password) return [];
    const rootIcon = new URL('/favicon.ico', page.origin).href;
    if (!declaredIcon) return [rootIcon];
    const icon = new URL(declaredIcon, page);
    // Avoid sending visits to a third-party icon provider.
    if (icon.origin !== page.origin || icon.username || icon.password) return [rootIcon];
    return icon.href === rootIcon ? [rootIcon] : [icon.href, rootIcon];
  } catch { return []; }
}
