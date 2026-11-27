import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Next 16 bundles route-handler dependencies with Turbopack by default. Neither
  // package is on Next's built-in auto-externalise list, and mammoth has a
  // documented Turbopack failure ("Bug: uncompressed data size mismatch",
  // vercel/next.js#72863) when its jszip inflate path is bundled. Symptom of
  // removing this line: DOCX parses under `node --test` and fails only in the app.
  serverExternalPackages: ['unpdf', 'mammoth'],

  /**
   * The addresses were Bulgarian transliterations until 2026-11-28 (/sklad/fakturi,
   * /registracia…). Links already handed out — the registration link above all — keep
   * working: each old address answers with a permanent redirect to its English one.
   * These run before the middleware, so a public old address stays public.
   */
  async redirects() {
    const pairs: [string, string][] = [
      ['/sklad/nalichnosti/izpisvane', '/warehouse/stock/issue'],
      ['/sklad/fakturi/nova', '/warehouse/invoices/new'],
      ['/sklad/fakturi/:id', '/warehouse/invoices/:id'],
      ['/sklad/fakturi', '/warehouse/invoices'],
      ['/sklad/firmi/nova', '/warehouse/suppliers/new'],
      ['/sklad/firmi/:id', '/warehouse/suppliers/:id'],
      ['/sklad/firmi', '/warehouse/suppliers'],
      ['/sklad/dostavki/:id', '/warehouse/deliveries/:id'],
      ['/sklad/dostavki', '/warehouse/deliveries'],
      ['/sklad/dostavchici', '/warehouse/suppliers'],
      ['/sklad/skladove', '/warehouse/locations'],
      ['/sklad/artikuli', '/warehouse/products'],
      ['/sklad/nalichnosti', '/warehouse/stock'],
      ['/sklad/partidi', '/warehouse/batches'],
      ['/sklad/zayavki', '/warehouse/requests'],
      ['/sklad', '/warehouse'],
      ['/ekip', '/team'],
      ['/platforma', '/platform'],
      ['/abonament', '/billing'],
      ['/registracia', '/register'],
    ];
    return pairs.map(([source, destination]) => ({ source, destination, permanent: true }));
  },
};

export default nextConfig;
