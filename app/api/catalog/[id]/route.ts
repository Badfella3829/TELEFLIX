import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdminRequest } from '@/lib/admin-auth';
import { validateCatalogPatch } from '@/lib/admin-helpers';
import {
  deleteCatalogVideo,
  hasActiveBotToken,
  updateCatalogVideo,
} from '@/lib/channel-store';
import { getMtprotoStatus } from '@/lib/mtproto-client';
import { verifySameOriginRequest } from '@/lib/security';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdminRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    if (!verifySameOriginRequest(req)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const { id } = await context.params;
    if (!id || id.length > 160) {
      return NextResponse.json({ error: 'Invalid catalog ID.' }, { status: 400 });
    }

    const body = await req.json();
    const validation = validateCatalogPatch(body);
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const updated = await updateCatalogVideo(id, validation.patch);
    if (!updated) {
      return NextResponse.json({ error: 'Title not found in catalog.' }, { status: 404 });
    }
    try {
      revalidatePath('/');
    } catch {
      // Ignore
    }

    return NextResponse.json({
      ok: true,
      channel: updated.channel,
      videos: updated.videos,
      hasBotToken: hasActiveBotToken(),
      mtproto: getMtprotoStatus(),
    });
  } catch (error) {
    console.error('Failed to update catalog video:', error);
    return NextResponse.json(
      { error: 'Unable to update catalog item.' },
      { status: 400 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdminRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    if (!verifySameOriginRequest(req)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }

    const { id } = await context.params;
    if (!id || id.length > 160) {
      return NextResponse.json({ error: 'Invalid catalog ID.' }, { status: 400 });
    }

    const updated = await deleteCatalogVideo(id);
    if (!updated) {
      return NextResponse.json({ error: 'Title not found in catalog.' }, { status: 404 });
    }
    try {
      revalidatePath('/');
    } catch {
      // Ignore
    }

    return NextResponse.json({
      ok: true,
      channel: updated.channel,
      videos: updated.videos,
      hasBotToken: hasActiveBotToken(),
      mtproto: getMtprotoStatus(),
    });
  } catch (error) {
    console.error('Failed to delete catalog video:', error);
    return NextResponse.json(
      { error: 'Unable to delete catalog item.' },
      { status: 400 }
    );
  }
}
