import 'server-only';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { getTenantId } from '@/lib/rag/tenant';
import { LIMIT_MESSAGES, PLANS, currentPeriod, limitFor, planStatus, type AiKind, type FirmPlanRow, type PlanId, type PlanStatus } from './plans';

/**
 * Enforcement of plans and AI limits, per firm. Server only; the firm always comes
 * from the signed-in session (getTenantId), never from a caller.
 */

export class BillingError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new BillingError(500, 'Supabase environment variables are not set');
  return createClient<Database>(url, key, { auth: { persistSession: false } });
}

export async function firmPlan(tenantId: string): Promise<FirmPlanRow> {
  const { data, error } = await db().from('tenants').select('plan, trial_ends_at, paid_until').eq('id', tenantId).maybeSingle();
  if (error || !data) throw new BillingError(500, 'Грешка при проверка на плана.');
  return { plan: data.plan as PlanId, trialEndsAt: data.trial_ends_at, paidUntil: data.paid_until };
}

/**
 * Take one unit of AI work for the signed-in firm, or throw a BillingError with the
 * sentence to show. Call it immediately before the model is called, and only then —
 * a question refused before the model costs nothing and is not counted.
 */
export async function takeAi(kind: AiKind): Promise<void> {
  const tenantId = await getTenantId();
  const status = planStatus(await firmPlan(tenantId));
  if (!status.active) throw new BillingError(402, status.reason ?? 'Планът не е активен.');
  const limit = limitFor(status.plan, kind);
  const { data, error } = await db().rpc('ai_usage_take', { p_tenant_id: tenantId, p_period: currentPeriod(), p_kind: kind, p_limit: limit as number });
  if (error) {
    // Metering must not take the product down: log it and let the request through.
    console.error('[BILLING] usage take failed', error);
    return;
  }
  if (data === null) throw new BillingError(429, LIMIT_MESSAGES[kind]);
}

export type UsageSummary = { status: PlanStatus; period: string; chat: number; extract: number; users: number; trialEndsAt: string; paidUntil: string | null };

export async function usageSummary(tenantId: string): Promise<UsageSummary> {
  const row = await firmPlan(tenantId);
  const period = currentPeriod();
  const c = db();
  const [u, p] = await Promise.all([
    c.from('ai_usage').select('kind, used').eq('tenant_id', tenantId).eq('period', period),
    c.from('app_users').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('active', true),
  ]);
  const used = (k: AiKind) => (u.data ?? []).find((x) => x.kind === k)?.used ?? 0;
  return { status: planStatus(row), period, chat: used('chat'), extract: used('extract'), users: p.count ?? 0, trialEndsAt: row.trialEndsAt, paidUntil: row.paidUntil };
}

/** Before adding a person: the plan's people limit. */
export async function assertCanAddPerson(tenantId: string): Promise<void> {
  const s = await usageSummary(tenantId);
  const max = s.status.plan.users;
  if (max !== null && s.users >= max) {
    throw new BillingError(403, `Планът „${s.status.plan.label}“ позволява до ${max} души. Спрете достъпа на някого или преминете към по-голям план.`);
  }
}

/* ------------------------------------------------------------------ owner controls */

export async function setFirmPlan(tenantId: string, change: { plan?: PlanId; extendTrialDays?: number; paidMonths?: number }): Promise<void> {
  const row = await firmPlan(tenantId);
  const patch: Database['public']['Tables']['tenants']['Update'] = {};
  if (change.plan) {
    if (!(change.plan in PLANS)) throw new BillingError(400, 'Непознат план.');
    patch.plan = change.plan;
  }
  if (change.extendTrialDays) {
    const base = Math.max(Date.now(), new Date(row.trialEndsAt).getTime());
    patch.trial_ends_at = new Date(base + change.extendTrialDays * 86_400_000).toISOString();
  }
  if (change.paidMonths) {
    const base = new Date(Math.max(Date.now(), row.paidUntil ? new Date(row.paidUntil).getTime() : 0));
    base.setMonth(base.getMonth() + change.paidMonths);
    patch.paid_until = base.toISOString();
  }
  const { error } = await db().from('tenants').update(patch).eq('id', tenantId);
  if (error) throw new BillingError(500, 'Неуспешна промяна на плана.');
}
