/**
 * A `fetch`-shaped PUT that reports upload progress.
 *
 * Why not `fetch`: the Fetch API exposes *download* progress only. There is no
 * portable way to observe how many bytes of a request body have been sent
 * (`ReadableStream` request bodies need `duplex: 'half'`, HTTP/2, and are still
 * unsupported in Safari). `XMLHttpRequest.upload.onprogress` is the one API that
 * works everywhere, and PITFALLS lists "upload with no progress" as the pitfall
 * that kills the demo — a 20 MB PDF on a slow line is 30+ seconds of silence.
 *
 * The wire request is byte-for-byte what `fetch(url, { method: 'PUT', headers,
 * body: file })` would send: same method, same headers, same raw binary body,
 * same CORS preflight. Nothing here touches a Next.js route — the bytes go
 * straight to Supabase Storage (DOC-01).
 */

export type PutWithProgressInit = {
  /** Always 'PUT' — Supabase's signed upload URL accepts nothing else. */
  method: 'PUT';
  headers?: Record<string, string>;
  body: Blob;
  /** Called with 0-100. Fires only while the length is computable. */
  onProgress?: (percent: number) => void;
};

export type PutWithProgressResult = {
  status: number;
  ok: boolean;
  /** The raw response text. Supabase returns JSON on both success and failure. */
  text: string;
};

export function putWithProgress(
  url: string,
  init: PutWithProgressInit,
): Promise<PutWithProgressResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(init.method, url, true);

    for (const [name, value] of Object.entries(init.headers ?? {})) {
      xhr.setRequestHeader(name, value);
    }

    if (init.onProgress) {
      const onProgress = init.onProgress;
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
        }
      };
    }

    xhr.onload = () =>
      resolve({
        status: xhr.status,
        ok: xhr.status >= 200 && xhr.status < 300,
        text: xhr.responseText,
      });

    // A CORS rejection and a dropped connection are indistinguishable here by
    // design (the browser withholds the detail); the caller reports both as a
    // transport failure rather than inventing a cause.
    xhr.onerror = () => reject(new Error('Мрежова грешка при качването.'));
    xhr.onabort = () => reject(new Error('Качването беше прекъснато.'));
    xhr.ontimeout = () => reject(new Error('Качването отне твърде дълго.'));

    xhr.send(init.body);
  });
}
