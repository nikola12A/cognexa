import type { Metadata } from 'next';
import '@fontsource-variable/manrope';
import '@fontsource-variable/unbounded';
import '@fontsource-variable/jetbrains-mono';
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
      <body className="min-h-screen font-sans text-neutral-900">{children}</body>
    </html>
  );
}
