'use client';

import React from 'react';

// Static ambient color keeps the browser calm and avoids a permanent animation loop.
export default function AuroraBackground({ isDark = true, isIncognito = false }: { isDark?: boolean; isIncognito?: boolean }) {
  const tint = isIncognito ? 'rgba(139, 92, 246, 0.08)' : isDark ? 'rgba(95, 110, 170, 0.06)' : 'rgba(100, 116, 139, 0.04)';
  return <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: `radial-gradient(ellipse at 50% 0%, ${tint}, transparent 60%)` }} />;
}
