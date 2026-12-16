import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { recordActivityLog } from '@/lib/activity-log';
import { requireAdminRequest } from '@/lib/admin-auth';
import {
  ensureAutoSyncScheduler,
  getAutoSyncStatusSnapshot,
  runAutoSyncCheck,
} from '@/lib/auto-sync';
import {
  AutoSyncInterval,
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

  ensureAutoSyncScheduler();
  const [settings, autoSync] = await Promise.all([
    getAdminPanelSettings(),
    getAutoSyncStatusSnapshot(),
  ]);
  return NextResponse.json({ settings, autoSync });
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
      autoSyncInterval?: AutoSyncInterval;
      publicCatalogEnabled?: boolean;
      autoWarmStreams?: boolean;
      runNow?: boolean;
    };

    const settings = await updateAdminPanelSettings(body);
    ensureAutoSyncScheduler();
    if (body.runNow) {
      await runAutoSyncCheck({ force: true, revalidate: true });
    } else if (settings.autoSyncInterval !== 'manual') {
      void runAutoSyncCheck({ force: false, revalidate: true });
    }
    try {
      revalidatePath('/');
    } catch {
      // Ignore
    }
    void recordActivityLog({
      category: 'sync',
      status: 'ok',
      action: 'Settings Updated',
      detail: `Auto Sync: ${settings.autoSyncInterval} · Public storefront: ${
        settings.publicCatalogEnabled ? 'Visible' : 'Paused'
      } · Auto-warm: ${settings.autoWarmStreams ? 'On' : 'Off'}.`,
    });

    const autoSync = await getAutoSyncStatusSnapshot();
    return NextResponse.json({ ok: true, settings, autoSync });
  } catch {
    return NextResponse.json(
      { error: 'Unable to update admin settings.' },
      { status: 400 }
    );
  }
}
