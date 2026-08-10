import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Next 16 bundles route-handler dependencies with Turbopack by default. Neither
  // package is on Next's built-in auto-externalise list, and mammoth has a
  // documented Turbopack failure ("Bug: uncompressed data size mismatch",
  // vercel/next.js#72863) when its jszip inflate path is bundled. Symptom of
  // removing this line: DOCX parses under `node --test` and fails only in the app.
  serverExternalPackages: ['unpdf', 'mammoth'],
};

export default nextConfig;
