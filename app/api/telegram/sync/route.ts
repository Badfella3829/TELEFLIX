import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdminRequest } from '@/lib/admin-auth';
import { ensureAutoSyncScheduler, getAutoSyncStatusSnapshot } from '@/lib/auto-sync';
import { syncChannelFromTelegram } from '@/lib/channel-store';
import { getMtprotoStatus } from '@/lib/mtproto-client';
import { checkRateLimit, getClientIp, verifySameOriginRequest } from '@/lib/security';

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    if (!verifySameOriginRequest(req)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const clientIp = getClientIp(req);
    const rl = checkRateLimit(`sync:${clientIp}`, 25, 5 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many sync requests. Try again in ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const body = (await req.json()) as {
      channelInput?: string;
      botToken?: string;
      syncMode?: 'public' | 'bot' | 'mtproto';
    };

    const result = await syncChannelFromTelegram({
      channelInput: body.channelInput,
      botToken: body.botToken,
      syncMode: body.syncMode,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    ensureAutoSyncScheduler();
    try {
      revalidatePath('/');
    } catch {
      // Ignore
    }

    const autoSync = await getAutoSyncStatusSnapshot();
    return NextResponse.json({
      channel: result.channel,
      videos: result.videos,
      syncNote: result.syncNote,
      hasBotToken: result.hasBotToken,
      mtproto: getMtprotoStatus(),
      autoSync,
    });
  } catch (error) {
    console.error('Telegram sync route error:', error);
    return NextResponse.json(
      { error: 'Unable to parse sync request.' },
      { status: 400 }
    );
  }
}
