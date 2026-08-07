export const SESSION_COOKIE = 'cognexa_session';

/** Derives the opaque cookie value from the shared password. */
export async function sessionToken(password: string): Promise<string> {
  const data = new TextEncoder().encode(`cognexa-v1:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Length-independent, value-constant-time string compare. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
