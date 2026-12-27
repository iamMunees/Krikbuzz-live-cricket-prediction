import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Leaderboard Standings | LiveCricket',
};

export default function LeaderboardLayout({ children }: { children: React.ReactNode }) {
  return children;
}
