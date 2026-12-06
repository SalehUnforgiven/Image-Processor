import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { themeBootScript } from '../shared/theme';
import './globals.css';

export const metadata: Metadata = {
  title: 'Image Processor',
  description: 'Batch resize, crop, and convert images on this computer.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript() }} />
        {children}
      </body>
    </html>
  );
}
