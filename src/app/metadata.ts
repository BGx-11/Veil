import type { Metadata } from 'next';

export const site = 'https://veil.iambgx.in';
export const description = 'Download Veil, an open-source Windows browser by BGx. Try Reader Mode, split tabs and notes in the interactive preview before installing.';

export function pageMetadata(path: string, title: string, description: string): Metadata {
  const image = { url: '/veil-browser.jpg', width: 1200, height: 630, alt: 'Veil for Windows with a preview of its reading tools' };
  const url = site + path;
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: { type: 'website', siteName: 'Veil', title, description, url, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  };
}
