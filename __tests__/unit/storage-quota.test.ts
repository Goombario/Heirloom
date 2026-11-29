import { describe, expect, it } from 'vitest';
import { DEFAULT_PERSON_QUOTA_BYTES, getStartingMediaQuotaBytes } from '@/lib/media/storage-quota';
import { effectiveMediaLimit } from '@/lib/services/media-quota';

describe('getStartingMediaQuotaBytes (#292)', () => {
  it('starts each person at 500 MB', () => {
    expect(getStartingMediaQuotaBytes({})).toBe(DEFAULT_PERSON_QUOTA_BYTES);
    expect(DEFAULT_PERSON_QUOTA_BYTES).toBe(500 * 1024 * 1024);
  });

  it('takes MEDIA_TREE_QUOTA_BYTES as the starting per-person default', () => {
    expect(getStartingMediaQuotaBytes({ MEDIA_TREE_QUOTA_BYTES: '8192' })).toBe(8192);
  });

  it.each(['0', '-1', 'abc', 'Infinity'])('ignores an invalid value (%s)', (value) => {
    expect(getStartingMediaQuotaBytes({ MEDIA_TREE_QUOTA_BYTES: value })).toBe(DEFAULT_PERSON_QUOTA_BYTES);
  });

  it('has no quota in desktop mode', () => {
    expect(getStartingMediaQuotaBytes({ DESKTOP_MODE: 'true', MEDIA_TREE_QUOTA_BYTES: '8192' })).toBeNull();
  });
});

describe('effectiveMediaLimit (#292)', () => {
  it('uses their own limit, else none, else the default', () => {
    expect(effectiveMediaLimit({ ownLimitBytes: 1000, unlimited: false }, 500)).toBe(1000);
    expect(effectiveMediaLimit({ ownLimitBytes: null, unlimited: true }, 500)).toBeNull();
    expect(effectiveMediaLimit({ ownLimitBytes: null, unlimited: false }, 500)).toBe(500);
  });
});
