import { listDocuments } from '@/lib/rag';
import ChatPanel from '@/components/chat/ChatPanel';

// The document filter's options must reflect uploads made seconds ago.
export const dynamic = 'force-dynamic';

export const metadata = { title: 'Чат · Cognexa' };

/**
 * CHAT-01 — the product's primary screen: ask a question, get a cited answer
 * drawn only from the uploaded documents, or an honest refusal.
 *
 * A server component, exactly like the retrieval page beside it: the document
 * list is read on the server and handed down as plain data, so the client bundle
 * carries no database access at all.
 *
 * NO WRAPPER ELEMENT HERE, and that is deliberate rather than an omission. The
 * panel is a full-height flex column and the dashboard shell's <main> is an
 * unpadded, width-unconstrained flex child. Reintroducing the centred, padded
 * column the other three screens carry would re-break the shell and push the
 * bottom-pinned composer off screen. The panel owns its own reading column, which
 * is narrower than theirs on purpose.
 *
 * middleware.ts already gates this path — its matcher covers everything.
 */
export default async function ChatPage() {
  const documents = await listDocuments();
  return (
    <ChatPanel
      documents={documents.map((d) => ({ id: d.id, title: d.title, status: d.status }))}
    />
  );
}
