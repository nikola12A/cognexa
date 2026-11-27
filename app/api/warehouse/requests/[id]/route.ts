import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { currentRole } from '@/lib/auth/session';
import { decideRequest, editPendingRequest, withdrawPendingRequest } from '@/lib/warehouse/server/repo';
import { RequestDecisionBody, RequestEditBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/** PATCH — an admin orders, rejects, or marks a request received. */
export const runtime = 'nodejs';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // The middleware already closes this to guests; checked again here so the rule does
  // not depend on one file alone.
  if ((await currentRole()) !== 'admin') return NextResponse.json({ error: 'Само администратор може да обработва заявки.' }, { status: 403 });
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  const body = await parseJson(req, RequestDecisionBody);
  if (body instanceof NextResponse) return body;
  try {
    await decideRequest(id, body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * PUT — correct a request still waiting for a decision (quantity, warehouse, note).
 * DELETE — withdraw it. Both open to staff too (they send requests), only while the
 * request is Чакаща, and never for an automatic one (it is rejected instead).
 */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  const body = await parseJson(req, RequestEditBody);
  if (body instanceof NextResponse) return body;
  try {
    await editPendingRequest(id, body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  try {
    await withdrawPendingRequest(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
