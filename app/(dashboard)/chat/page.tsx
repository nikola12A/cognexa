import { listClients, listDocuments } from '@/lib/rag';
import ChatPanel from '@/components/chat/ChatPanel';
import ChatSections from '@/components/chat/ChatSections';
import { currentRole } from '@/lib/auth/session';

// Both lists must reflect a document uploaded or a client created seconds ago.
export const dynamic = 'force-dynamic';

export const metadata = { title: 'Чат · Cognexa' };

/**
 * CHAT-01 — the product's primary screen: ask a question, get a cited answer
 * drawn only from the uploaded documents, or an honest refusal.
 *
 * A server component, exactly like the retrieval page beside it: both lists are
 * read on the server and handed down as plain data, so the client bundle carries
 * no database access at all.
 *
 * SCOPE-08: the CLIENT list is read here rather than fetched from `/api/clients`
 * by the picker itself. The route exists and is what /documents uses, but this
 * screen is already a dynamic server component, so a client-side fetch would buy
 * a loading state, a flash of a picker with only the default row in it, and a
 * second round trip — in exchange for nothing. The label on the firm-wide row
 * still comes from the sentinel client's own `name` in the data, which is the
 * property SCOPE-03 actually requires; only the transport differs.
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
  const [documents, clients, role] = await Promise.all([listDocuments(), listClients(), currentRole()]);
  const panel = (
    <ChatPanel
      canUpload={role === 'admin'}
      documents={documents.map((d) => ({ id: d.id, title: d.title, status: d.status }))}
      // Narrowed on purpose. `ClientSummary` also carries a document count and
      // timestamps; the picker needs none of them, and an explicit projection is
      // what stops a future column flowing into a client bundle unnoticed.
      clients={clients.map((c) => ({
        id: c.id,
        name: c.name,
        isShared: c.isShared,
        archivedAt: c.archivedAt,
      }))}
    />
  );
  if (role !== 'admin') return panel;
  // Admins get the „Входяща кутия" section switch above the chat. The panel keeps its
  // full-height column: it fills an absolutely positioned box below the switch.
  return (
    <div className="flex h-full flex-col">
      <ChatSections />
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0">{panel}</div>
      </div>
    </div>
  );
}
