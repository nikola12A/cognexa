/**
 * Plans and what each allows. Pure: shared by the server (enforcement), the pages
 * (display) and the tests. Prices are what the pages show; payment is wired later.
 *
 * What is metered is what costs money: AI chat answers that reach the model, and
 * invoice readings. Counted per firm per calendar month.
 */

export type PlanId = 'trial' | 'start' | 'pro' | 'max' | 'internal';

export type Plan = {
  id: PlanId;
  label: string;
  /** EUR per month, without VAT; null = not sold. */
  priceEur: number | null;
  /** Per calendar month; null = unlimited. */
  chat: number | null;
  extract: number | null;
  /** Active people in the firm; null = unlimited. */
  users: number | null;
};

export const PLANS: Record<PlanId, Plan> = {
  trial: { id: 'trial', label: 'Пробен период', priceEur: null, chat: 200, extract: 20, users: 5 },
  start: { id: 'start', label: 'Старт', priceEur: 9, chat: 500, extract: 50, users: 5 },
  pro: { id: 'pro', label: 'Про', priceEur: 19, chat: 3000, extract: 300, users: 25 },
  // For larger firms. Limits chosen to stay profitable even if an answer costs more
  // than estimated — to be re-checked against measured cost per answer.
  max: { id: 'max', label: 'Макс', priceEur: 79, chat: 6000, extract: 1000, users: 100 },
  internal: { id: 'internal', label: 'Вътрешен', priceEur: null, chat: null, extract: null, users: null },
};

export const TRIAL_DAYS = 14;
/** A paid plan keeps working this long after paid_until, so a late payment does not cut a business off mid-day. */
export const GRACE_DAYS = 3;

export type FirmPlanRow = { plan: PlanId; trialEndsAt: string; paidUntil: string | null };

export type PlanStatus = {
  plan: Plan;
  /** May the firm use AI right now? Data stays readable either way. */
  active: boolean;
  /** Why not, in words for the firm's admin. */
  reason: string | null;
  /** Days left in the trial or the paid period (rounded up); null when not applicable. */
  daysLeft: number | null;
};

const DAY = 86_400_000;

export function planStatus(row: FirmPlanRow, now: Date = new Date()): PlanStatus {
  const plan = PLANS[row.plan] ?? PLANS.trial;
  if (plan.id === 'internal') return { plan, active: true, reason: null, daysLeft: null };
  if (plan.id === 'trial') {
    const left = new Date(row.trialEndsAt).getTime() - now.getTime();
    return left > 0
      ? { plan, active: true, reason: null, daysLeft: Math.ceil(left / DAY) }
      : { plan, active: false, reason: 'Пробният период изтече. Изберете абонамент, за да продължите да ползвате AI.', daysLeft: 0 };
  }
  const until = row.paidUntil ? new Date(row.paidUntil).getTime() : 0;
  const left = until - now.getTime();
  if (left > -GRACE_DAYS * DAY) return { plan, active: true, reason: null, daysLeft: Math.max(0, Math.ceil(left / DAY)) };
  return { plan, active: false, reason: 'Абонаментът не е платен. Подновете го, за да продължите да ползвате AI.', daysLeft: 0 };
}

export const currentPeriod = (now: Date = new Date()) => now.toISOString().slice(0, 7);

export type AiKind = 'chat' | 'extract';
export const limitFor = (plan: Plan, kind: AiKind) => (kind === 'chat' ? plan.chat : plan.extract);

export const LIMIT_MESSAGES: Record<AiKind, string> = {
  chat: 'Месечният лимит на AI въпроси за вашия план е изчерпан. Преминете към по-голям план или изчакайте началото на следващия месец.',
  extract: 'Месечният лимит за разчитане на фактури за вашия план е изчерпан. Фактурата може да се въведе ръчно.',
};
