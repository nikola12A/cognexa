import test from 'node:test';
import assert from 'node:assert/strict';
import { GRACE_DAYS, PLANS, currentPeriod, limitFor, planStatus } from '../lib/billing/plans.ts';

const NOW = new Date('2026-11-27T12:00:00Z');
const days = (n) => new Date(NOW.getTime() + n * 86_400_000).toISOString();

test('trial: active with days left until it ends, then AI stops with a reason', () => {
  const s = planStatus({ plan: 'trial', trialEndsAt: days(10.2), paidUntil: null }, NOW);
  assert.equal(s.active, true);
  assert.equal(s.daysLeft, 11);
  const e = planStatus({ plan: 'trial', trialEndsAt: days(-0.1), paidUntil: null }, NOW);
  assert.equal(e.active, false);
  assert.match(e.reason, /Пробният период изтече/);
});

test('paid plans: active until paid_until plus a grace period; never paid = inactive', () => {
  assert.equal(planStatus({ plan: 'start', trialEndsAt: days(-30), paidUntil: days(5) }, NOW).active, true);
  assert.equal(planStatus({ plan: 'start', trialEndsAt: days(-30), paidUntil: days(-(GRACE_DAYS - 1)) }, NOW).active, true);
  assert.equal(planStatus({ plan: 'pro', trialEndsAt: days(-30), paidUntil: days(-(GRACE_DAYS + 1)) }, NOW).active, false);
  assert.equal(planStatus({ plan: 'pro', trialEndsAt: days(-30), paidUntil: null }, NOW).active, false);
});

test('internal firms have no limits and never expire', () => {
  const s = planStatus({ plan: 'internal', trialEndsAt: days(-999), paidUntil: null }, NOW);
  assert.equal(s.active, true);
  assert.equal(limitFor(s.plan, 'chat'), null);
  assert.equal(limitFor(s.plan, 'extract'), null);
});

test('limits grow with the plan; the trial is the smallest', () => {
  assert.ok(PLANS.trial.chat < PLANS.start.chat && PLANS.start.chat < PLANS.pro.chat);
  assert.ok(PLANS.pro.chat < PLANS.max.chat && PLANS.pro.extract < PLANS.max.extract && PLANS.pro.users < PLANS.max.users);
  assert.ok(PLANS.start.priceEur < PLANS.pro.priceEur && PLANS.pro.priceEur < PLANS.max.priceEur);
  assert.equal(currentPeriod(NOW), '2026-11');
});
