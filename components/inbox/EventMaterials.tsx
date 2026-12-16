import type { EventMaterial } from '@/lib/warehouse/events';
import { Badge } from '@/components/warehouse/ui';
import { formatQty } from '@/lib/warehouse/supplies';

const columns = [
  ['required', 'Потребност'], ['minimum', 'Минимум'], ['available', 'Налично'],
  ['requested', 'Заявено'], ['missing', 'Липсва'], ['proposed', 'За заявка'],
] as const;

export default function EventMaterials({ rows, reserve, confirmed = false }: {
  rows: EventMaterial[]; reserve: number; confirmed?: boolean;
}) {
  const count = rows.filter(m => m.missing > 0).length;
  return (
    <section className="surface overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
        <h2 className="text-lg font-bold">{confirmed ? 'Сметка при потвърждението' : 'Необходими продукти'}</h2>
        <Badge tone={count ? 'amber' : 'green'}>{count ? `Недостиг при ${count} от ${rows.length}` : 'Няма недостиг'}</Badge>
      </div>
      <table className="block w-full text-sm lg:table">
        <thead className="hidden bg-white/[0.04] text-right text-xs text-neutral-500 lg:table-header-group">
          <tr><th className="px-5 py-3 text-left">Артикул</th>
            {columns.map(([key,label]) => <th className="px-3 py-3 last:pr-6" key={key}>{label}</th>)}
          </tr>
        </thead>
        <tbody className="block lg:table-row-group">
          {rows.map(m => (
            <tr key={m.article_id} className="grid grid-cols-2 gap-3 border-t border-white/10 p-4 sm:grid-cols-3 lg:table-row">
              <th scope="row" className="col-span-full text-left font-semibold lg:max-w-64 lg:px-5 lg:py-4">
                <span className="break-words">{m.name}</span>
                <span className="ml-1 text-xs font-normal text-neutral-500">· {m.unit}</span>
                {m.expired > 0 && <span className="mt-1 block text-xs font-normal text-amber-800">Изключени по срок · {formatQty(m.expired)} {m.unit}</span>}
                {m.late > 0 && <span className="mt-1 block text-xs font-normal text-amber-800">След събитието · {formatQty(m.late)} {m.unit}</span>}
              </th>
              {columns.map(([key,label]) => (
                <td key={key} className="min-w-0 break-words tabular-nums lg:px-3 lg:py-4 lg:text-right lg:last:pr-6">
                  <span className="mb-1 block text-xs text-neutral-500 lg:hidden">{label}</span>
                  <span className={key === 'proposed' ? 'font-bold text-accent' : key === 'missing' && m.missing > 0 ? 'font-bold text-red-700' : ''}>
                    {formatQty(m[key])}
                  </span>
                  {key === 'proposed' && m.beforeRounding != null && (
                    <span className="mt-1 block text-xs text-neutral-500">
                      Закръглено от {formatQty(m.beforeRounding)}
                    </span>
                  )}
                  {key === 'requested' && m.requested > 0 && (
                    <span className="mt-1 block text-xs text-neutral-500">
                      Чакащи {formatQty(m.pending)}<br />Поръчани {formatQty(m.ordered)}
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="space-y-1 border-t border-white/10 p-5 text-xs leading-relaxed text-neutral-600">
        <p>Потребността включва фирите и вложените рецепти. Към нея добавяме минималния запас за всички складове.</p>
        <p>Приспадаме годните към датата количества, чакащите заявки и поръчките без дата или с доставка до събитието.</p>
        <p>Резервът от {formatQty(reserve)}% се прилага само върху недостига.</p>
        {rows.some(m => m.requested > 0) && <p className="text-amber-800">Проверете дали вече заявените количества ще пристигнат навреме и са свободни за това събитие.</p>}
      </div>
    </section>
  );
}
