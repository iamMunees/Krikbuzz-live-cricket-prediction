import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Over Predictions | LiveCricket',
};

export default function PredictionsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
