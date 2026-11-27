import 'server-only';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { codeHint, codeLookupHash, generateAccessCode } from './codes';
import type { AccountRole } from './roles';
import { MESSAGES } from '@/lib/rag/messages';

/**
 * People and firms — the only door to app_users / tenants. Service role, server only.
 * Every function that acts inside a firm takes the firm's id from the caller's verified
 * session and filters by it, so an admin can only ever touch their own firm's people.
 */

export class AccountError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new AccountError(500, 'Supabase environment variables are not set');
  return createClient<Database>(url, key, { auth: { persistSession: false } });
}

export function authSecret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new AccountError(500, 'Сървърът не е настроен (AUTH_SECRET).');
  return s;
}

export type Person = {
  id: string;
  tenantId: string;
  tenantName: string;
  name: string;
  role: AccountRole;
  active: boolean;
  sessionEpoch: number;
  codeHint: string;
  lastLoginAt: string | null;
  createdAt: string;
};

type Row = Database['public']['Tables']['app_users']['Row'] & { tenants?: { name: string } | null };
const toPerson = (r: Row): Person => ({
  id: r.id, tenantId: r.tenant_id, tenantName: r.tenants?.name ?? '', name: r.name, role: r.role as AccountRole,
  active: r.active, sessionEpoch: r.session_epoch, codeHint: r.code_hint, lastLoginAt: r.last_login_at, createdAt: r.created_at,
});
const SELECT = 'id, tenant_id, name, role, active, session_epoch, code_hint, last_login_at, created_at, code_hash, created_by, updated_at, tenants(name)';

/* ------------------------------------------------------------------ sign-in */

export async function findPersonByCode(code: string): Promise<Person | null> {
  const hash = await codeLookupHash(code, authSecret());
  const { data, error } = await db().from('app_users').select(SELECT).eq('code_hash', hash).maybeSingle();
  if (error) throw new AccountError(500, 'Грешка при входа. Опитайте отново.');
  return data ? toPerson(data as unknown as Row) : null;
}

export async function touchLogin(id: string): Promise<void> {
  await db().from('app_users').update({ last_login_at: new Date().toISOString() }).eq('id', id);
}

/** Failed sign-ins: at most this many per client per window. */
export const MAX_FAILURES = 10;
export const FAILURE_WINDOW_MINUTES = 15;

export async function recentFailures(keyHash: string): Promise<number> {
  const since = new Date(Date.now() - FAILURE_WINDOW_MINUTES * 60_000).toISOString();
  const { count } = await db().from('auth_failures').select('id', { count: 'exact', head: true }).eq('key_hash', keyHash).gte('created_at', since);
  return count ?? 0;
}

export async function recordFailure(keyHash: string): Promise<void> {
  const c = db();
  await c.from('auth_failures').insert({ key_hash: keyHash });
  // Housekeeping: anything older than a day is of no use to the throttle.
  await c.from('auth_failures').delete().lt('created_at', new Date(Date.now() - 86_400_000).toISOString());
}

/* ------------------------------------------------------------------ people (admin) */

export async function listPeople(tenantId: string): Promise<Person[]> {
  const { data, error } = await db().from('app_users').select(SELECT).eq('tenant_id', tenantId).order('created_at');
  if (error) throw new AccountError(500, 'Грешка при зареждане на хората.');
  return (data as unknown as Row[]).map(toPerson);
}

/** Inserts with a fresh code; a hash collision (astronomically unlikely) just retries. */
async function insertPerson(tenantId: string, name: string, role: AccountRole, createdBy: string | null): Promise<{ person: Person; code: string }> {
  const c = db();
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = generateAccessCode();
    const { data, error } = await c.from('app_users').insert({
      tenant_id: tenantId, name, role, code_hash: await codeLookupHash(code, authSecret()), code_hint: codeHint(code), created_by: createdBy,
    }).select(SELECT).single();
    if (!error) return { person: toPerson(data as unknown as Row), code };
    if (error.code !== '23505') {
      console.error('[AUTH] insert person', error);
      throw new AccountError(500, 'Неуспешно създаване. Опитайте отново.');
    }
  }
  throw new AccountError(500, 'Неуспешно създаване. Опитайте отново.');
}

export async function createPerson(tenantId: string, name: string, role: 'admin' | 'staff', createdBy: string) {
  return insertPerson(tenantId, name, role, createdBy);
}

async function personInTenant(id: string, tenantId: string): Promise<Person> {
  const { data, error } = await db().from('app_users').select(SELECT).eq('id', id).eq('tenant_id', tenantId).maybeSingle();
  if (error) throw new AccountError(500, 'Грешка при зареждане.');
  if (!data) throw new AccountError(404, 'Няма такъв човек във вашата фирма.');
  return toPerson(data as unknown as Row);
}

/** A new code for a person; the old one stops working and their sessions end. */
export async function resetCode(id: string, tenantId: string, actorId: string): Promise<string> {
  const p = await personInTenant(id, tenantId);
  if (p.role === 'owner' && actorId !== p.id) throw new AccountError(403, 'Кодът на собственика може да смени само той.');
  const c = db();
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = generateAccessCode();
    const { error } = await c.from('app_users').update({
      code_hash: await codeLookupHash(code, authSecret()), code_hint: codeHint(code), session_epoch: p.sessionEpoch + 1,
    }).eq('id', id).eq('tenant_id', tenantId);
    if (!error) return code;
    if (error.code !== '23505') throw new AccountError(500, 'Неуспешна смяна на кода.');
  }
  throw new AccountError(500, 'Неуспешна смяна на кода.');
}

export async function setActive(id: string, tenantId: string, active: boolean, actorId: string): Promise<void> {
  const p = await personInTenant(id, tenantId);
  if (p.id === actorId) throw new AccountError(400, 'Не можете да спрете собствения си достъп.');
  if (p.role === 'owner') throw new AccountError(403, 'Достъпът на собственика не може да се спира.');
  const { error } = await db().from('app_users').update({ active, session_epoch: p.sessionEpoch + 1 }).eq('id', id).eq('tenant_id', tenantId);
  if (error) throw new AccountError(500, 'Неуспешна промяна.');
}

/* ------------------------------------------------------------------ firms (owner) */

export type Firm = { id: string; name: string; createdAt: string; people: number; admins: string[] };

/** Firms that have people. Internal tenants (e.g. the evaluation one) have none and stay hidden. */
export async function listFirms(): Promise<Firm[]> {
  const c = db();
  const [t, u] = await Promise.all([
    c.from('tenants').select('id, name, created_at').order('created_at'),
    c.from('app_users').select('tenant_id, name, role'),
  ]);
  if (t.error || u.error) throw new AccountError(500, 'Грешка при зареждане на фирмите.');
  return (t.data ?? [])
    .map((f) => {
      const ppl = (u.data ?? []).filter((x) => x.tenant_id === f.id);
      return { id: f.id, name: f.name, createdAt: f.created_at, people: ppl.length, admins: ppl.filter((x) => x.role !== 'staff').map((x) => x.name) };
    })
    .filter((f) => f.people > 0);
}

/** A new firm, its firm-wide document tier, and its first admin. Returns the admin's code. */
export async function createFirm(firmName: string, adminName: string, createdBy: string): Promise<{ firm: Firm; code: string }> {
  const c = db();
  const { data: t, error } = await c.from('tenants').insert({ name: firmName }).select('id, name, created_at').single();
  if (error || !t) throw new AccountError(500, 'Неуспешно създаване на фирмата.');
  try {
    // The firm-wide document tier ("shared" client), keyed exactly as 0004 keys it.
    const { data: sharedId, error: e1 } = await c.rpc('shared_client_id', { p_tenant_id: t.id });
    if (e1) throw e1;
    const { error: e2 } = await c.from('clients').insert({ id: sharedId as string, tenant_id: t.id, name: MESSAGES.sharedClientName });
    if (e2) throw e2;
    const { code } = await insertPerson(t.id, adminName, 'admin', createdBy);
    return { firm: { id: t.id, name: t.name, createdAt: t.created_at, people: 1, admins: [adminName] }, code };
  } catch (err) {
    console.error('[AUTH] create firm', err);
    // Undo the half-made firm so it does not linger without an admin.
    await c.from('clients').delete().eq('tenant_id', t.id);
    await c.from('tenants').delete().eq('id', t.id);
    throw new AccountError(500, 'Неуспешно създаване на фирмата.');
  }
}
