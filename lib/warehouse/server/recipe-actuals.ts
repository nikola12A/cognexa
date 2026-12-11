import 'server-only';
import { getTenantId } from '@/lib/rag/tenant';
import { db, fail } from './repo';
import type { IssueRow } from '../recipes';

/**
 * READ-ONLY. This is the only Module-2 file that reads stock issues; it never writes them (LD-4).
 *
 * „Нормативно срещу действително“ compares a structure's normative consumption with
 * what was actually issued from stock for the same articles in a period. Service role,
 * server only, so the query filters tenant_id explicitly.
 */

const PAGE = 1000;

/** Issues of the given articles between from and to (YYYY-MM-DD, both inclusive). */
export async function loadIssuesFor(articleIds: string[], from: string, to: string): Promise<IssueRow[]> {
  const ids = [...new Set(articleIds)];
  if (ids.length === 0) return [];
  const t = await getTenantId();
  const c = db();
  const out: IssueRow[] = [];
  for (let a = 0; ; a += PAGE) {
    const { data, error } = await c.from('wh_stock_issues').select('article_id, issue_date, quantity, reason').eq('tenant_id', t).in('article_id', ids).gte('issue_date', from).lte('issue_date', to).order('id').range(a, a + PAGE - 1);
    if (error) fail('load stock issues for planned vs actual', error);
    for (const r of data ?? []) {
      out.push({ articleId: r.article_id, issueDate: r.issue_date, quantity: Number(r.quantity), reason: r.reason });
    }
    if (!data || data.length < PAGE) return out;
  }
}
