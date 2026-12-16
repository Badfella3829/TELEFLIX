import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { recordActivityLog } from '@/lib/activity-log';
import { requireAdminRequest } from '@/lib/admin-auth';
import {
  getAdminPanelSettings,
  updateAdminPanelSettings,
} from '@/lib/channel-store';
import { verifySameOriginRequest } from '@/lib/security';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAdminRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const settings = await getAdminPanelSettings();
  return NextResponse.json({ settings });
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAdminRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    if (!verifySameOriginRequest(req)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const body = (await req.json()) as {
      autoSyncInterval?: 'manual' | '15m' | '1h' | '6h';
      publicCatalogEnabled?: boolean;
      autoWarmStreams?: boolean;
    };

    const settings = await updateAdminPanelSettings(body);
    try {
      revalidatePath('/');
    } catch {
      // Ignore
    }
    void recordActivityLog({
      category: 'sync',
      status: 'ok',
      action: 'Settings Updated',
      detail: `Schedule: ${settings.autoSyncInterval} · Public storefront: ${
        settings.publicCatalogEnabled ? 'Visible' : 'Paused'
      } · Auto-warm: ${settings.autoWarmStreams ? 'On' : 'Off'}.`,
    });

    return NextResponse.json({ ok: true, settings });
  } catch {
    return NextResponse.json(
      { error: 'Unable to update admin settings.' },
      { status: 400 }
    );
  }
}
