import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Veil browser preview',
  robots: { index: false, follow: false },
};

export default function BrowserLayout({ children }: { children: ReactNode }) {
  return children;
}
