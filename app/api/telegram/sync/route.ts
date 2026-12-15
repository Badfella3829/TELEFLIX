import { NextRequest, NextResponse } from 'next/server';
import { syncChannelFromTelegram } from '@/lib/channel-store';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      channelInput?: string;
      botToken?: string;
      syncMode?: 'public' | 'bot';
    };

    const result = await syncChannelFromTelegram({
      channelInput: body.channelInput,
      botToken: body.botToken,
      syncMode: body.syncMode,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      channel: result.channel,
      videos: result.videos,
      syncNote: result.syncNote,
      hasBotToken: result.hasBotToken,
    });
  } catch (error) {
    console.error('Telegram sync route error:', error);
    return NextResponse.json(
      { error: 'Unable to parse sync request.' },
      { status: 400 }
    );
  }
}
