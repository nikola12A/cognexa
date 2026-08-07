import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Cognexa',
  description: 'AI knowledge base for your documents',
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="bg">
      <body className="min-h-screen bg-neutral-50 text-neutral-900">{children}</body>
    </html>
  );
}
