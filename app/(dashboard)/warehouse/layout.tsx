import { WarehouseStoreProvider } from '@/components/warehouse/WarehouseStore';
import { currentRole } from '@/lib/auth/session';
import SectionTabs from '@/components/warehouse/SectionTabs';
import PrototypeBanner from '@/components/warehouse/PrototypeBanner';

/**
 * Warehouse module shell. Data comes from the database through /api/warehouse/*.
 * Admins read and write; guests read only — the middleware closes the editing
 * screens and every write API to them, and `readOnly` hides the buttons.
 */
export default async function WarehouseLayout({ children }: { children: React.ReactNode }) {
  const readOnly = (await currentRole()) !== 'admin';
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <SectionTabs role={readOnly ? 'guest' : 'admin'} />
        <WarehouseStoreProvider readOnly={readOnly}>
          <div className="space-y-6">
            <PrototypeBanner />
            {children}
          </div>
        </WarehouseStoreProvider>
      </div>
    </div>
  );
}
