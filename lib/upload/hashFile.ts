/**
 * Browser-side sha256 of the raw file bytes (DOC-05).
 *
 * Deliberately Web Crypto and not Node's crypto module: this runs in the browser, on the bytes
 * still sitting on the user's machine, so a byte-identical re-upload is caught
 * by `POST /api/documents/upload-url` before a single byte leaves the device.
 *
 * `crypto.subtle` requires a secure context — it is available on `localhost`
 * and on any `https://` origin (which every Vercel URL is). Over plain `http://`
 * on a LAN address it is `undefined`, which is why the guard below exists: a
 * readable error beats `Cannot read properties of undefined`.
 *
 * The server re-validates the shape (`/^[0-9a-f]{64}$/`), so the lowercase-hex
 * formatting here is part of the contract, not cosmetic.
 */
export async function hashFile(file: File): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error(
      'Браузърът не позволява изчисляване на контролна сума (нужен е https или localhost).',
    );
  }

  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);

  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
