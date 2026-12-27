import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Fan Chat | LiveCricket',
};

export default function ChatLayout({ children }: { children: React.ReactNode }) {
  return children;
}
