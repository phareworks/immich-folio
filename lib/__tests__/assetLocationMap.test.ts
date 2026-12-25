import { describe, it, expect, vi, beforeEach } from 'vitest';

const getAlbum = vi.fn();
let precisionConfig: Record<string, string> = {};

vi.mock('@/lib/config', () => ({
  getConfig: () => ({
    albumSettings: Object.fromEntries(
      Object.entries(precisionConfig).map(([id, locationPrecision]) => [id, { locationPrecision }]),
    ),
  }),
}));

vi.mock('@/lib/immich', () => ({
  immich: {
    get getAlbum() {
      return getAlbum;
    },
  },
}));

import { assetLocationPrecisionMap } from '@/lib/assetLocation';

describe('assetLocationPrecisionMap', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    precisionConfig = {};
  });

  it('fetches each restricted album only once across many assets', async () => {
    precisionConfig = {
      'alb-city': 'city',
      'alb-hidden': 'hidden',
      'alb-exact': 'exact',
    };
    getAlbum.mockImplementation(async (id: string) => {
      if (id === 'alb-city') return { assets: [{ id: 'a1' }, { id: 'a2' }] };
      if (id === 'alb-hidden') return { assets: [{ id: 'a2' }] };
      return null;
    });

    const map = await assetLocationPrecisionMap(['a1', 'a2', 'a3', 'a4']);
    expect(getAlbum).toHaveBeenCalledTimes(2); // alb-exact skipped
    expect(map.get('a1')).toBe('city');
    expect(map.get('a2')).toBe('hidden'); // strictest wins
    expect(map.has('a3')).toBe(false); // callers default to 'exact'
    expect(map.has('a4')).toBe(false);
  });

  it('fails closed to hidden when a restricted album cannot be read', async () => {
    precisionConfig = { 'alb-broken': 'city' };
    getAlbum.mockRejectedValue(new Error('immich down'));

    const map = await assetLocationPrecisionMap(['a1', 'a2']);
    expect(map.get('a1')).toBe('hidden');
    expect(map.get('a2')).toBe('hidden');
  });
});
