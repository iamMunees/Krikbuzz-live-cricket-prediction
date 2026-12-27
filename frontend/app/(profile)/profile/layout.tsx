import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Fan Profile & Achievements | LiveCricket',
};

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return children;
}
