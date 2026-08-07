# Deferred Items — Phase 01

Discoveries logged during execution that are out of scope for the plan that found them.

## From 01-01

- **`middleware.ts` is a deprecated file convention in Next.js 16.3.0.** The build emits
  `⚠ The "middleware" file convention is deprecated. Please use "proxy" instead.` and offers
  `npx @next/codemod@canary middleware-to-proxy .`. The gate works correctly as `middleware.ts`
  (build reports `ƒ Proxy (Middleware)`; 401/307 behaviour verified live), and plan 01-01's
  `must_haves.artifacts` and acceptance criteria name `middleware.ts` explicitly, so it was left
  as-is. Rename to `proxy.ts` in a later plan or at the Milestone 2 auth rewrite, when the gate
  file is being touched anyway.
