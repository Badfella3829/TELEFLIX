import { NextRequest, NextResponse } from 'next/server';
import {
  ActivityCategory,
  clearActivityLogs,
  getActivityLogs,
  recordActivityLog,
} from '@/lib/activity-log';
import { requireAdminRequest } from '@/lib/admin-auth';
import { verifySameOriginRequest } from '@/lib/security';

const VALID_CATEGORIES = new Set<ActivityCategory>([
  'stream',
  'sync',
  'webhook',
  'auth',
  'catalog',
]);

export async function GET(req: NextRequest) {
  const auth = await requireAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rawCategory = req.nextUrl.searchParams.get('category')?.trim() || '';
  const category = VALID_CATEGORIES.has(rawCategory as ActivityCategory)
    ? (rawCategory as ActivityCategory)
    : undefined;
  const limitRaw = Number.parseInt(req.nextUrl.searchParams.get('limit') || '120', 10);
  const limit = Number.isFinite(limitRaw) ? limitRaw : 120;

  const logs = await getActivityLogs({ category, limit });
  return NextResponse.json({ logs, total: logs.length });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!verifySameOriginRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  await clearActivityLogs();
  await recordActivityLog({
    category: 'auth',
    status: 'warn',
    action: 'Logs Cleared',
    detail: `${auth.label} cleared historical streaming and sync logs.`,
  });

  return NextResponse.json({ ok: true });
}
