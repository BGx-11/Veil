'use client';

import Image from 'next/image';
import React, { useState } from 'react';
import { Globe } from 'lucide-react';
import { useBrowserStore } from '@/lib/store';
import { privateProxyQuery } from '@/lib/privateSession';
import { bundledSiteIcon, faviconCandidates } from '@/lib/favicon';

export default function SiteIcon({ url, iconUrl, size = 16 }: { url: string; iconUrl?: string; size?: number }) {
  const isIncognito = useBrowserStore(state => state.isIncognito);
  const local = bundledSiteIcon(url);
  const [failedUrl, setFailedUrl] = useState<Record<string, boolean>>({});
  if (url === 'veil://newtab') return <span aria-hidden="true" className="veil-mark" style={{ width: size + 3, height: size + 3 }} />;
  if (local) return <Image unoptimized src={local} width={size} height={size} alt="" aria-hidden="true" className={local === '/mark.svg' ? '' : 'bundled-icon'} />;
  const target = faviconCandidates(url, iconUrl).find(candidate => !failedUrl[candidate]);
  if (!target) return <Globe size={size} aria-hidden="true" className="opacity-70" />;
  const source = `http://127.0.0.1:8181/proxy?url=${encodeURIComponent(target)}&raw=true${privateProxyQuery(isIncognito)}`;
  return <Image unoptimized src={source} loading="lazy" width={size} height={size} alt="" aria-hidden="true" className="object-contain rounded-sm" onError={() => setFailedUrl(previous => ({ ...previous, [target]: true }))} />;
}
