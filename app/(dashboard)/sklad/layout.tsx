import { WarehouseStoreProvider } from '@/components/warehouse/WarehouseStore';
import SectionTabs from '@/components/warehouse/SectionTabs';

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
          <div className="flex items-start gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-800/30">
            <span aria-hidden="true" className="font-mono font-bold">!</span>
            <p>
              <strong className="font-semibold">Прототип с демо данни.</strong> Всички фирми, хора и
              суми са измислени. Промените не се записват и изчезват при презареждане.
            </p>
          </div>
          <SectionTabs />
          {children}
        </div>
      </div>
    </WarehouseStoreProvider>
  );
}
