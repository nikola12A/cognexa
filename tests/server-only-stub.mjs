// Stands in for the `server-only` marker package when application source is imported
// by `node --test` or by a script. The real package is `throw new Error(...)` under
// the default export condition; Next.js resolves it to an empty module in a Server
// Component and to the throwing one in a Client Component. Node has neither
// condition, so without this stub no script can import lib/rag/store/*.
export {};
