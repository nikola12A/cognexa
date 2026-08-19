/**
 * Extensionless-`.ts` resolver for `node --experimental-strip-types`.
 *
 * Node can strip types from a `.ts` file, but its ESM resolver does no extension
 * guessing: `import { X } from '../config'` inside a `.ts` file throws
 * ERR_MODULE_NOT_FOUND. The application source uses bundler-style extensionless
 * imports everywhere (Next.js resolves them), so rather than contort the source
 * for the test runner, the test runner is taught to resolve the way the bundler
 * does.
 *
 * Loaded via `node --import ./tests/ts-resolve.mjs`. Test-only — never bundled.
 */
import { registerHooks } from 'node:module';

const CANDIDATE_SUFFIXES = ['.ts', '.tsx', '/index.ts'];
const RETRYABLE = new Set(['ERR_MODULE_NOT_FOUND', 'ERR_UNSUPPORTED_DIR_IMPORT']);

/**
 * `node_modules/server-only/index.js` is literally `throw new Error(...)`, and the
 * package's `exports` map only routes to the empty build under the `react-server`
 * condition. Node has no such condition, so plain Node crashes the moment it imports
 * anything reaching `lib/rag/store/*`. Redirecting the bare specifier here fixes it
 * once, in the loader, instead of duplicating store logic in every script.
 */
const SERVER_ONLY_STUB = new URL('./server-only-stub.mjs', import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'server-only') {
      return { url: SERVER_ONLY_STUB, format: 'module', shortCircuit: true };
    }
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      // Two distinct failures land here and BOTH are fixed by the same suffix walk:
      //   ERR_MODULE_NOT_FOUND     `./config`  -> ./config.ts
      //   ERR_UNSUPPORTED_DIR_IMPORT `./extract` -> ./extract/index.ts
      // Only the first was handled originally, so importing any module that reaches
      // a directory-style import (lib/rag/process.ts -> './extract', './chunk')
      // crashed the loader instead of resolving.
      if (!RETRYABLE.has(err?.code) || !specifier.startsWith('.')) throw err;
      for (const suffix of CANDIDATE_SUFFIXES) {
        try {
          return nextResolve(specifier + suffix, context);
        } catch {
          // try the next candidate
        }
      }
      throw err;
    }
  },
});
