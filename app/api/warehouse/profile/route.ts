import { NextResponse, type NextRequest } from 'next/server';
import { currentRole } from '@/lib/auth/session';
import { loadFoodServiceProfile, setFoodServiceProfile } from '@/lib/warehouse/server/waste-norms';
import { ProfileBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/** GET / PUT the firm's industry profile „Обществено хранене“ (default off). Admin only. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const forbidden = () => NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });

export async function GET() {
  if ((await currentRole()) !== 'admin') return forbidden();
  try {
    return NextResponse.json({ foodService: await loadFoodServiceProfile() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PUT(req: NextRequest) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const body = await parseJson(req, ProfileBody);
  if (body instanceof NextResponse) return body;
  try {
    await setFoodServiceProfile(body.foodService);
    return NextResponse.json({ ok: true, foodService: body.foodService });
  } catch (err) {
    return errorResponse(err);
  }
}
