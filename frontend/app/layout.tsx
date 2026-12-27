import type { Metadata, Viewport } from 'next';
import React from 'react';
import { AppHeader } from '@/components/AppHeader';
import { MobileChatFab } from '@/components/MobileChatFab';
import { AuthProvider } from '@/contexts/AuthContext';
import { MatchProvider } from '@/contexts/MatchContext';
import '@/styles/globals.css';

export const metadata: Metadata = {
  title: 'LiveCricket | Real-Time Match & Prediction Hub',
  description:
    'Watch live cricket deliveries, predict over run buckets, chat with fans, and ask AI about live stats.',
  manifest: '/manifest.webmanifest',
};

export const viewport: Viewport = {
  themeColor: '#10b981',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <MatchProvider>
            <AppHeader />
            <main id="main-content" tabIndex={-1} className="page-shell">
              {children}
            </main>
            <footer
              className="site-footer"
              style={{
                maxWidth: '1520px',
                margin: '1.5rem auto 0',
                padding: '1rem',
                borderTop: '1px solid var(--border-subtle)',
                color: 'var(--text-muted)',
                fontSize: '0.85rem',
              }}
            >
              LiveCricket Platform — Real-time match engine, predictions, AI commentary, and offline PWA support.
            </footer>
            <MobileChatFab />
          </MatchProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
