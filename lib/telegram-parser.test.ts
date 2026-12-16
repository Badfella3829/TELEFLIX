import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeChannelInput,
  parsePublicChannelHtml,
  parseTelegramCaption,
  sanitizeVideoForPublic,
  isValidSafeMediaUrl,
} from './telegram-parser';
import { redactSensitiveTokens } from './security';

test('normalizeChannelInput handles usernames, URLs, and numeric IDs', () => {
  assert.deepEqual(normalizeChannelInput('@my_cinema'), {
    valid: true,
    handle: '@my_cinema',
    isNumericId: false,
    publicUrl: 'https://t.me/s/my_cinema',
  });

  assert.deepEqual(normalizeChannelInput('https://t.me/s/NEWVSDGHGHS'), {
    valid: true,
    handle: '@NEWVSDGHGHS',
    isNumericId: false,
    publicUrl: 'https://t.me/s/NEWVSDGHGHS',
  });

  assert.deepEqual(normalizeChannelInput('-1001987654321'), {
    valid: true,
    handle: '-1001987654321',
    isNumericId: true,
  });

  assert.deepEqual(normalizeChannelInput('1005995382685'), {
    valid: true,
    handle: '-1005995382685',
    isNumericId: true,
  });

  assert.deepEqual(normalizeChannelInput('5995382685'), {
    valid: true,
    handle: '-1005995382685',
    isNumericId: true,
  });

  assert.deepEqual(normalizeChannelInput('https://t.me/c/5995382685/42'), {
    valid: true,
    handle: '-1005995382685',
    isNumericId: true,
  });

  assert.equal(normalizeChannelInput('').valid, false);
  assert.equal(normalizeChannelInput('ab').valid, false);
});

test('parseTelegramCaption extracts title, season, episode, year, quality, tags, and category', () => {
  const parsed = parseTelegramCaption(
    'Neon Monsoon S02E05 (2026) 4K\nA gripping cyberpunk thriller across flooded rooftops.\n#Movies #SciFi',
    'Neon_Monsoon.mp4'
  );
  assert.equal(parsed.title, 'Neon Monsoon S02E05 (2026) 4K');
  assert.equal(parsed.season, 2);
  assert.equal(parsed.episode, 5);
  assert.equal(parsed.year, 2026);
  assert.equal(parsed.quality, '4K');
  assert.deepEqual(parsed.tags, ['Movies', 'SciFi']);
  assert.equal(parsed.category, 'Movies & Cinema');
});

test('sanitizeVideoForPublic removes internal Telegram metadata and rewrites CDN links', () => {
  const clean = sanitizeVideoForPublic({
    id: 'tg-demo-1',
    telegramMessageId: 42,
    title: 'Orbit Zero',
    synopsis: 'Watch this Telegram upload in 1080p',
    rawCaption: 'raw secret',
    category: 'Channel Uploads',
    tags: ['SciFi'],
    durationSeconds: 120,
    durationLabel: '2:00',
    thumbnailUrl: 'https://cdn4.cdn-telegram.org/file/thumb.jpg',
    videoUrl: 'https://cdn4.cdn-telegram.org/file/video.mp4',
    sourceType: 'telegram-public',
    telegramLink: 'https://t.me/my_cinema/42',
    telegramFileId: 'SECRET_FILE_ID',
    channelName: '@my_cinema',
    publishedAt: '2026-12-10T10:00:00Z',
  });

  assert.equal(clean.category, 'Featured');
  assert.equal(clean.synopsis, 'Stream in widescreen cinema quality.');
  assert.ok(clean.videoUrl.startsWith('/api/telegram/public-media?'));
  assert.ok(clean.thumbnailUrl.startsWith('/api/telegram/public-media?'));
  assert.equal('telegramFileId' in clean, false);
  assert.equal('telegramMessageId' in clean, false);
  assert.equal('rawCaption' in clean, false);
});

test('isValidSafeMediaUrl rejects private/loopback URLs and allows safe endpoints', () => {
  assert.equal(isValidSafeMediaUrl('/videos/neon-monsoon.mp4'), true);
  assert.equal(isValidSafeMediaUrl('/api/telegram/mtproto/stream?channel=%40test&msgId=1'), true);
  assert.equal(isValidSafeMediaUrl('http://127.0.0.1:8080/evil.mp4'), false);
  assert.equal(isValidSafeMediaUrl('http://169.254.169.254/latest'), false);
  assert.equal(isValidSafeMediaUrl('javascript:alert(1)'), false);
});

test('parsePublicChannelHtml extracts channel header and video posts', () => {
  const html = `
    <div class="tgme_channel_info_header_title">Cinema Test</div>
    <div class="tgme_channel_info_description">HD films</div>
    <div class="tgme_channel_info_counter"><span class="counter_value">12.4K</span> <span class="counter_type">subscribers</span></div>
    <div class="tgme_widget_message_wrap" data-post="cinematest/77">
      <div class="tgme_widget_message_video_wrap">
        <i class="tgme_widget_message_video_thumb" style="background-image:url('https://cdn4.cdn-telegram.org/file/t.jpg')"></i>
        <video src="https://cdn4.cdn-telegram.org/file/v.mp4"></video>
        <time class="message_video_duration">1:45</time>
      </div>
      <div class="tgme_widget_message_text">Test Film (2026) 1080p<br/>Opening night screening.<br/>#Movies</div>
      <time datetime="2026-12-01T12:00:00+00:00"></time>
    </div>
  `;
  const parsed = parsePublicChannelHtml(html, '@cinematest');
  assert.equal(parsed.channelTitle, 'Cinema Test');
  assert.equal(parsed.subscriberLabel, '12.4K subscribers');
  assert.equal(parsed.videos.length, 1);
  assert.equal(parsed.videos[0].title, 'Test Film (2026) 1080p');
  assert.equal(parsed.videos[0].durationSeconds, 105);
});

test('redactSensitiveTokens masks bot tokens and 32-char API hashes', () => {
  const raw = 'Error calling https://api.telegram.org/bot123456789:AAHfakeTokenValueHere_12345/getChat with hash 0123456789abcdef0123456789abcdef';
  const redacted = redactSensitiveTokens(raw);
  assert.ok(!redacted.includes('123456789:AAHfakeTokenValueHere_12345'));
  assert.ok(!redacted.includes('0123456789abcdef0123456789abcdef'));
  assert.ok(redacted.includes('[REDACTED_BOT_TOKEN]'));
  assert.ok(redacted.includes('[REDACTED_HASH]'));
});
