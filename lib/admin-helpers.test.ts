import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAdminMetrics,
  filterAdminCatalogVideos,
  validateCatalogPatch,
} from './admin-helpers';
import { issueAdminToken, verifyAdminToken } from './admin-auth';
import type { ChannelConfig, VideoItem } from './telegram-parser';

const SAMPLE_CHANNEL: ChannelConfig = {
  channelHandle: '@cinema_vault_demo',
  channelTitle: 'Cinema Vault',
  channelDescription: 'Test channel',
  syncMode: 'mtproto',
  lastSyncedAt: '2026-12-15T10:00:00Z',
};

const SAMPLE_VIDEOS: VideoItem[] = [
  {
    id: 'v1',
    telegramMessageId: 101,
    title: 'Neon Monsoon',
    synopsis: 'Sci-fi thriller',
    rawCaption: 'Neon Monsoon',
    category: 'Movies & Cinema',
    tags: ['SciFi', '1080p'],
    year: 2026,
    quality: '1080P',
    durationSeconds: 300,
    durationLabel: '5:00',
    fileSizeBytes: 5_000_000,
    thumbnailUrl: '/posters/neon-monsoon.jpg',
    videoUrl: '/videos/neon-monsoon.mp4',
    sourceType: 'telegram-mtproto',
    publishedAt: '2026-12-15T09:00:00Z',
    channelName: 'Cinema Vault',
  },
  {
    id: 'v2',
    telegramMessageId: 102,
    title: 'Aurora Station',
    synopsis: 'Orbital series',
    rawCaption: 'Aurora Station S01E02',
    category: 'Series & Episodes',
    tags: ['Space'],
    season: 1,
    episode: 2,
    year: 2026,
    quality: '4K',
    durationSeconds: 180,
    durationLabel: '3:00',
    fileSizeBytes: 10_000_000,
    thumbnailUrl: '/posters/aurora-station.jpg',
    videoUrl: '/videos/aurora-station.mp4',
    sourceType: 'telegram-public',
    publishedAt: '2026-12-14T09:00:00Z',
    channelName: 'Cinema Vault',
  },
];

test('validateCatalogPatch accepts valid metadata updates and rejects bad input', () => {
  const valid = validateCatalogPatch({
    title: '  Updated Title  ',
    category: 'Documentaries',
    quality: '4k',
    year: '2025',
    season: '2',
    episode: '4',
    tags: 'Drama, Mystery, 4K',
  });

  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.patch.title, 'Updated Title');
    assert.equal(valid.patch.quality, '4K');
    assert.equal(valid.patch.year, 2025);
    assert.equal(valid.patch.season, 2);
    assert.equal(valid.patch.episode, 4);
    assert.deepEqual(valid.patch.tags, ['Drama', 'Mystery', '4K']);
  }

  const emptyTitle = validateCatalogPatch({ title: '   ' });
  assert.equal(emptyTitle.ok, false);

  const badYear = validateCatalogPatch({ year: 1800 });
  assert.equal(badYear.ok, false);
});

test('filterAdminCatalogVideos filters by search query, tags, message ID, and category', () => {
  assert.equal(filterAdminCatalogVideos(SAMPLE_VIDEOS, '', 'all').length, 2);
  assert.equal(filterAdminCatalogVideos(SAMPLE_VIDEOS, 'aurora', 'all').length, 1);
  assert.equal(filterAdminCatalogVideos(SAMPLE_VIDEOS, '101', 'all')[0].id, 'v1');
  assert.equal(filterAdminCatalogVideos(SAMPLE_VIDEOS, '', 'Series & Episodes').length, 1);
  assert.equal(filterAdminCatalogVideos(SAMPLE_VIDEOS, 'aurora', 'Movies & Cinema').length, 0);
});

test('computeAdminMetrics aggregates counts, byte totals, and stream modes accurately', () => {
  const metrics = computeAdminMetrics(SAMPLE_CHANNEL, SAMPLE_VIDEOS);
  assert.equal(metrics.totalTitles, 2);
  assert.equal(metrics.movieCount, 1);
  assert.equal(metrics.seriesCount, 1);
  assert.equal(metrics.totalBytes, 15_000_000);
  assert.equal(metrics.totalDurationSeconds, 480);
  assert.equal(metrics.mtprotoStreamCount, 1);
  assert.equal(metrics.publicStreamCount, 1);
  assert.equal(metrics.botStreamCount, 0);
  assert.equal(metrics.syncModeLabel, '2GB+ MTProto');
});

test('issueAdminToken and verifyAdminToken stay consistent across simulated workers without ADMIN_SESSION_SECRET', async () => {
  const prevPasscode = process.env.ADMIN_PASSCODE;
  const prevSessionSecret = process.env.ADMIN_SESSION_SECRET;
  try {
    delete process.env.ADMIN_SESSION_SECRET;
    process.env.ADMIN_PASSCODE = 'test-passcode-stability-2026';

    const token = await issueAdminToken({ role: 'admin', label: 'QA Admin' });

    // Simulate another container/worker clearing in-memory signing secret cache
    delete (globalThis as Record<string, unknown>).__teleflixAdminSigningSecret;

    const verified = await verifyAdminToken(token);
    assert.equal(verified.valid, true);
    assert.equal(verified.role, 'admin');
    assert.equal(verified.label, 'QA Admin');
  } finally {
    if (prevPasscode === undefined) delete process.env.ADMIN_PASSCODE;
    else process.env.ADMIN_PASSCODE = prevPasscode;
    if (prevSessionSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
    else process.env.ADMIN_SESSION_SECRET = prevSessionSecret;
  }
});
