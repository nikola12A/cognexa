import { WarehouseStoreProvider } from '@/components/warehouse/WarehouseStore';
import SectionTabs from '@/components/warehouse/SectionTabs';
import PrototypeBanner from '@/components/warehouse/PrototypeBanner';

/**
 * Warehouse module — PROTOTYPE shell. Admin-only through the middleware's guest
 * allowlist (closed by default). Runs on demo data in the browser; nothing here
 * reads or writes the database until the module is approved.
 */
export default function WarehouseLayout({ children }: { children: React.ReactNode }) {
  return (
    <WarehouseStoreProvider>
      <div className="h-full overflow-y-auto">
        <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
          <PrototypeBanner />
          <SectionTabs />
          {children}
        </div>
      </div>
    </WarehouseStoreProvider>
  );
}
