'use client';

import { useRef, useState, type DragEvent } from 'react';
import { INPUT } from '@/components/warehouse/ui';
import { shrinkImage } from '@/lib/warehouse/image';
import { classifyInputKind, TEXT_MAX } from '@/lib/warehouse/inbox';
import { ItemActions, KindBadge, StatusBadge, type InboxItemView } from './InboxList';

type Phase = { status: 'idle' } | { status: 'uploading' } | { status: 'reading' } | { status: 'error'; message: string };

async function postItem(body: object): Promise<InboxItemView> {
  const res = await fetch('/api/warehouse/inbox', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as { item?: InboxItemView; error?: string } | null;
  if (!res.ok || !data?.item) throw new Error(data?.error ?? 'Неуспешно изпращане.');
  return data.item;
}

/**
 * One door: a photo, a PDF, a .txt / .csv or typed text. Files go browser → Supabase Storage via a
 * signed upload URL (never through a route body); text files are read here and sent as text.
 * The AI only proposes — nothing reaches stock without „Запази“ on the confirmation screen, and (stage 2)
 * nothing leaves it without „Потвърди и изпиши“ on /inbox/<id>/sales.
 */
export default function InboxComposer({ onCreated }: { onCreated: () => void }) {
  const [text, setText] = useState('');
  const [phase, setPhase] = useState<Phase>({ status: 'idle' });
  const [result, setResult] = useState<InboxItemView | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = phase.status === 'uploading' || phase.status === 'reading';

  function done(item: InboxItemView) {
    setResult(item);
    setPhase({ status: 'idle' });
    onCreated();
  }

  async function sendFile(original: File) {
    if (busy) return;
    setResult(null);
    const check = classifyInputKind(original.type, original.name, original.size);
    if (!check.ok) return setPhase({ status: 'error', message: check.message });
    try {
      if (check.kind === 'text-file') {
        setPhase({ status: 'reading' });
        const content = (await original.text()).trim();
        if (!content) return setPhase({ status: 'error', message: 'Файлът е празен.' });
        return done(await postItem({ text: content, fileName: original.name }));
      }
      setPhase({ status: 'uploading' });
      const file = original.type.startsWith('image/') ? await shrinkImage(original) : original;
      const mimeType = file.type || check.mediaType;
      const urlRes = await fetch('/api/warehouse/inbox/upload-url', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name || original.name, mimeType, byteSize: file.size }),
      });
      const signed = (await urlRes.json().catch(() => null)) as { path?: string; signedUrl?: string; error?: string } | null;
      if (!urlRes.ok || !signed?.signedUrl || !signed.path) {
        return setPhase({ status: 'error', message: signed?.error ?? 'Качването беше отказано.' });
      }
      // The bytes go straight to Supabase Storage, never through our server.
      const put = await fetch(signed.signedUrl, { method: 'PUT', headers: { 'content-type': mimeType, 'x-upsert': 'false' }, body: file });
      if (!put.ok) return setPhase({ status: 'error', message: `Качването към хранилището се провали (HTTP ${put.status}).` });
      setPhase({ status: 'reading' });
      done(await postItem({ file: { path: signed.path, mimeType, filename: file.name || original.name, byteSize: file.size } }));
    } catch (err) {
      setPhase({ status: 'error', message: (err as Error).message || 'Няма връзка със сървъра.' });
    }
  }

  async function sendText() {
    const t = text.trim();
    if (busy || !t) return;
    if (t.length > TEXT_MAX) return setPhase({ status: 'error', message: `Текстът е твърде дълъг (до ${TEXT_MAX.toLocaleString('bg-BG')} знака).` });
    setResult(null);
    setPhase({ status: 'reading' });
    try {
      done(await postItem({ text: t }));
      setText('');
    } catch (err) {
      setPhase({ status: 'error', message: (err as Error).message });
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void sendFile(f);
  }

  return (
    <section className="surface space-y-4 p-5 sm:p-6">
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void sendFile(f); }} />
      <input ref={fileRef} type="file" accept="image/*,application/pdf,.txt,.csv,text/plain,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void sendFile(f); }} />

      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={`rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors ${dragOver ? 'border-accent bg-indigo-50' : 'border-indigo-200'}`}
      >
        <p className="text-sm text-neutral-600">Пуснете тук снимка, PDF, .txt или .csv</p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <button type="button" disabled={busy} onClick={() => cameraRef.current?.click()} className="btn-primary px-5 py-2 text-sm disabled:opacity-50">Снимай</button>
          <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="rounded-full px-5 py-2 text-sm font-semibold text-accent ring-1 ring-accent/40 hover:bg-accent/10 disabled:opacity-50">Качи файл</button>
        </div>
      </div>

      <div className="space-y-2">
        <label htmlFor="inbox-text" className="sr-only">Текст</label>
        <textarea
          id="inbox-text"
          rows={3}
          className={INPUT}
          value={text}
          maxLength={TEXT_MAX}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          placeholder="…или напишете, напр. „от Балкан Фреш 60 кисели млека по 0,95“ или „днес продадохме 40 таратора и 25 обяда“"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-neutral-500">AI само предлага — нищо не влиза в склада и не излиза от него без потвърждение.</p>
          <button type="button" disabled={busy || !text.trim()} onClick={() => void sendText()} className="btn-primary px-6 py-2 text-sm disabled:opacity-50">Изпрати</button>
        </div>
      </div>

      {phase.status === 'uploading' || phase.status === 'reading' ? (
        <p className="flex items-center gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-sm text-neutral-800 ring-1 ring-indigo-100" aria-live="polite">
          <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
          {phase.status === 'uploading' ? 'Качвам…' : 'Разпознавам… (10–30 секунди)'}
        </p>
      ) : null}
      {phase.status === 'error' ? (
        <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{phase.message}</p>
      ) : null}

      {result ? (
        <div className="space-y-3 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/[0.08]" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            <KindBadge kind={result.kind} />
            <StatusBadge status={result.status} />
          </div>
          <p className="font-semibold break-words text-neutral-900">{result.title || '—'}</p>
          {result.aiReason ? <p className="text-sm text-neutral-500">{result.aiReason}</p> : null}
          {[...result.warnings, ...(result.extracted?.warnings ?? [])].length ? (
            <ul className="space-y-0.5 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-800/30">
              {[...result.warnings, ...(result.extracted?.warnings ?? [])].map((w) => <li key={w}>• {w}</li>)}
            </ul>
          ) : null}
          <ItemActions item={result} onChange={(i) => { setResult(i); onCreated(); }} />
        </div>
      ) : null}
    </section>
  );
}
