import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Admin Console | LiveCricket',
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
