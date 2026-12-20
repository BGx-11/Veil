import type { Metadata } from 'next'
import './globals.css'
import { Inter } from "next/font/google";
import { site } from './metadata';
import { cn } from "@/lib/utils";

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL(site),
  applicationName: 'Veil',
  authors: [{ name: 'BGx', url: 'https://iambgx.in/' }],
  icons: { icon: '/logo.png', apple: '/logo.png' },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning className={cn("font-sans", inter.variable)}>
      <body suppressHydrationWarning>
        {children}
      </body>
    </html>
  )
}
