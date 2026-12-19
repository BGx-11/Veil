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
