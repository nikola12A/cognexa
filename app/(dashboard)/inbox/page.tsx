'use client';

import { useState } from 'react';
import InboxComposer from '@/components/inbox/InboxComposer';
import InboxList from '@/components/inbox/InboxList';
import { PageHeader } from '@/components/warehouse/ui';
import ChatSections from '@/components/chat/ChatSections';

/**
 * „Входяща кутия“ — one entry door for photos, PDFs, files and free text. Admin only: the middleware
 * closes /inbox and every /api/warehouse/inbox* route to staff (not in any guest allow-list).
 * Stage 1: invoices go all the way (to the existing confirmation screen). Stage 2: sales go to
 * /inbox/<id>/sales. Stage 3 prepares purchase requests at /inbox/<id>/event.
 */
export default function InboxPage() {
  const [refreshKey, setRefreshKey] = useState(0);
  return (
    <div className="h-full overflow-y-auto">
      <ChatSections />
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <PageHeader
          eyebrow="Една врата за всичко: снимка, PDF, файл или текст"
          title="Входяща кутия"
          description="Качете фактура, отчет за продажби или меню за събитие. Проверете разчетеното и потвърдете доставката, изписването или заявките за нужните продукти."
        />
        <InboxComposer onCreated={() => setRefreshKey((k) => k + 1)} />
        <InboxList refreshKey={refreshKey} />
      </div>
    </div>
  );
}
