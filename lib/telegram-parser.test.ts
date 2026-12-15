import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanFileNameToTitle,
  formatDuration,
  formatFileSize,
  groupVideosIntoSwimlanes,
  isValidSafeMediaUrl,
  normalizeChannelInput,
  parsePublicChannelHtml,
  parseTelegramCaption,
} from './telegram-parser';

test('parseTelegramCaption extracts title, season/episode, quality, year, and cleans hashtags', () => {
  const caption = `Neon Monsoon S01E02 (2026) 1080p
A lone courier uncovers encrypted city archives across rain-soaked rooftops.
#SciFi #Thriller #4K`;

  const parsed = parseTelegramCaption(caption, 'neon_monsoon_s01e02.mp4');
  assert.equal(parsed.title, 'Neon Monsoon S01E02 (2026) 1080p');
  assert.equal(parsed.season, 1);
  assert.equal(parsed.episode, 2);
  assert.equal(parsed.year, 2026);
  assert.equal(parsed.quality, '1080P');
  assert.equal(parsed.category, 'Movies & Cinema');
  assert.deepEqual(parsed.tags, ['SciFi', 'Thriller', '4K']);
  assert.equal(
    parsed.synopsis,
    'A lone courier uncovers encrypted city archives across rain-soaked rooftops.'
  );
});

test('parseTelegramCaption falls back gracefully to cleaned filename when caption is empty', () => {
  const parsed = parseTelegramCaption('', 'Alpine_Expedition_Ep03_1080p_x264.mp4');
  assert.equal(parsed.title, 'Alpine Expedition Ep03');
  assert.equal(parsed.season, 1);
  assert.equal(parsed.episode, 3);
  assert.equal(parsed.quality, '1080P');
  assert.equal(parsed.category, 'Documentaries');
});

test('cleanFileNameToTitle removes codec clutter', () => {
  assert.equal(cleanFileNameToTitle('Midnight.Broth.2025.4K.HEVC.mkv'), 'Midnight Broth 2025');
});

test('normalizeChannelInput accepts @username, t.me URLs, and numeric channel IDs while rejecting invalid inputs', () => {
  const atUser = normalizeChannelInput('@cinema_vault');
  assert.equal(atUser.valid, true);
  if (atUser.valid) {
    assert.equal(atUser.handle, '@cinema_vault');
    assert.equal(atUser.publicUrl, 'https://t.me/s/cinema_vault');
  }

  const urlUser = normalizeChannelInput('https://t.me/s/cinema_vault/42');
  assert.equal(urlUser.valid, true);
  if (urlUser.valid) {
    assert.equal(urlUser.handle, '@cinema_vault');
  }

  const numericId = normalizeChannelInput('-1001987654321');
  assert.equal(numericId.valid, true);
  if (numericId.valid) {
    assert.equal(numericId.isNumericId, true);
  }

  const empty = normalizeChannelInput('   ');
  assert.equal(empty.valid, false);

  const bad = normalizeChannelInput('http://127.0.0.1/admin');
  assert.equal(bad.valid, false);
});

test('isValidSafeMediaUrl blocks javascript, data, and private network URLs', () => {
  assert.equal(isValidSafeMediaUrl('/videos/neon-monsoon.mp4'), true);
  assert.equal(isValidSafeMediaUrl('https://cdn4.cdn-telegram.org/file/abc.mp4'), true);
  assert.equal(isValidSafeMediaUrl('javascript:alert(1)'), false);
  assert.equal(isValidSafeMediaUrl('data:text/html,<script>'), false);
  assert.equal(isValidSafeMediaUrl('http://127.0.0.1:8080/secret'), false);
  assert.equal(isValidSafeMediaUrl('http://169.254.169.254/latest/meta-data'), false);
});

test('parsePublicChannelHtml extracts channel metadata and video posts', () => {
  const sampleHtml = `
    <div class="tgme_channel_info_header_title"><span>Midnight Cinema Hub</span></div>
    <div class="tgme_channel_info_description">Curated indie films &amp; reels</div>
    <div class="tgme_channel_info_counter"><span class="counter_value">18.4K</span><span class="counter_type">subscribers</span></div>
    <div class="tgme_widget_message_wrap js-widget_message_wrap">
      <div class="tgme_widget_message" data-post="midnightcinema/12">
        <a class="tgme_widget_message_video_player" href="https://t.me/midnightcinema/12">
          <div class="tgme_widget_message_video_wrap">
            <i class="tgme_widget_message_video_thumb" style="background-image:url('https://cdn4.telesco.pe/file/thumb12.jpg')"></i>
            <video src="https://cdn4.telesco.pe/file/vid12.mp4"></video>
            <time class="message_video_duration">03:45</time>
          </div>
        </a>
        <div class="tgme_widget_message_text">Aurora Station Ep 01<br/>First orbital sunrise captured in 4K.<br/>#Documentary #Space</div>
        <time datetime="2026-12-10T18:30:00+00:00"></time>
      </div>
    </div>
  `;

  const result = parsePublicChannelHtml(sampleHtml, 'midnightcinema');
  assert.equal(result.channelTitle, 'Midnight Cinema Hub');
  assert.equal(result.channelDescription, 'Curated indie films & reels');
  assert.equal(result.subscriberLabel, '18.4K subscribers');
  assert.equal(result.videos.length, 1);
  assert.equal(result.videos[0].title, 'Aurora Station Ep 01');
  assert.equal(result.videos[0].durationSeconds, 225);
  assert.equal(result.videos[0].durationLabel, '3:45');
  assert.equal(result.videos[0].category, 'Documentaries');
  assert.equal(result.videos[0].videoUrl, 'https://cdn4.telesco.pe/file/vid12.mp4');
});

test('groupVideosIntoSwimlanes builds Continue Watching, Latest, My List, and Category rows', () => {
  const videos = [
    {
      id: 'v1',
      title: 'Film One',
      synopsis: 'Desc 1',
      rawCaption: 'Film One',
      category: 'Movies & Cinema',
      tags: [],
      durationSeconds: 120,
      durationLabel: '2:00',
      thumbnailUrl: '/posters/neon-monsoon.jpg',
      videoUrl: '/videos/neon-monsoon.mp4',
      sourceType: 'demo' as const,
      publishedAt: '2026-12-12T10:00:00Z',
      channelName: 'TeleFlix',
    },
    {
      id: 'v2',
      title: 'Doc Two',
      synopsis: 'Desc 2',
      rawCaption: 'Doc Two',
      category: 'Documentaries',
      tags: [],
      durationSeconds: 180,
      durationLabel: '3:00',
      thumbnailUrl: '/posters/alpine-expedition.jpg',
      videoUrl: '/videos/alpine-expedition.mp4',
      sourceType: 'demo' as const,
      publishedAt: '2026-12-14T10:00:00Z',
      channelName: 'TeleFlix',
    },
  ];

  const lanes = groupVideosIntoSwimlanes(
    videos,
    {
      v1: { videoId: 'v1', currentTime: 45, duration: 120, percent: 37.5, updatedAt: '2026-12-15T00:00:00Z' },
    },
    ['v2'],
    'TeleFlix Channel'
  );

  assert.equal(lanes[0].id, 'continue-watching');
  assert.equal(lanes[0].videos[0].id, 'v1');
  assert.equal(lanes[1].id, 'latest-uploads');
  assert.equal(lanes[1].videos[0].id, 'v2'); // newer publishedAt first
  assert.equal(lanes[2].id, 'my-list');
  assert.equal(lanes[2].videos[0].id, 'v2');
});

test('formatDuration and formatFileSize format cleanly', () => {
  assert.equal(formatDuration(65), '1:05');
  assert.equal(formatDuration(3661), '1:01:01');
  assert.equal(formatFileSize(15 * 1024 * 1024), '15 MB');
});
