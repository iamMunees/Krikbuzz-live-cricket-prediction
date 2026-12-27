'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MessageCircle } from 'lucide-react';

const HIDDEN_ROUTES = new Set(['/chat', '/login', '/signup']);

/**
 * Floating bottom-right chat launcher shown on mobile viewports for quick access to live fan chat.
 */
export function MobileChatFab() {
  const pathname = usePathname();

  if (pathname && HIDDEN_ROUTES.has(pathname)) {
    return null;
  }

  return (
    <Link
      href="/chat"
      className="mobile-chat-fab"
      aria-label="Open live chat"
      title="Open live chat"
    >
      <MessageCircle size={24} strokeWidth={2.2} aria-hidden="true" />
    </Link>
  );
}
