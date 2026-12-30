import { describe, it, expect } from 'vitest';
import {
  buildKioskCleanAlbumUrl,
  formatPlacardMeta,
  parseKioskQuery,
  stripKioskQuery,
} from '@/lib/kiosk';

describe('parseKioskQuery', () => {
  it('returns calm defaults when no kiosk parameters are present', () => {
    expect(parseKioskQuery('')).toEqual({
      enabled: false,
      interval: 5,
      shuffle: false,
      placard: false,
      qr: false,
      kenBurns: false,
    });
  });

  it('applies exhibition defaults for ?kiosk=1', () => {
    expect(parseKioskQuery('?kiosk=1')).toEqual({
      enabled: true,
      interval: 10,
      shuffle: false,
      placard: true,
      qr: false,
      kenBurns: false,
    });
  });

  it('parses explicit overrides and ignores invalid intervals', () => {
    expect(
      parseKioskQuery('?kiosk=true&interval=30&shuffle=1&placard=0&qr=yes&kenburns=1'),
    ).toEqual({
      enabled: true,
      interval: 30,
      shuffle: true,
      placard: false,
      qr: true,
      kenBurns: true,
    });

    expect(parseKioskQuery('?kiosk=1&interval=99')).toMatchObject({
      enabled: true,
      interval: 10,
    });

    expect(parseKioskQuery('?kiosk=1&interval=3')).toMatchObject({
      enabled: true,
      interval: 3,
    });
  });
});

describe('stripKioskQuery & buildKioskCleanAlbumUrl', () => {
  it('removes all kiosk parameters while preserving unrelated params', () => {
    expect(
      stripKioskQuery('?kiosk=1&interval=10&shuffle=1&placard=0&qr=1&kenburns=1&lang=de&photo=abc'),
    ).toBe('?lang=de&photo=abc');
    expect(stripKioskQuery('?kiosk=1&qr=1')).toBe('');
  });

  it('builds a clean visitor album URL without any query parameters', () => {
    expect(
      buildKioskCleanAlbumUrl({
        origin: 'https://folio.example.com',
        pathname: '/albums/exhibition',
        search: '?kiosk=1&interval=30&qr=1&photo=asset-42&view=grid&proof=secret-token',
      }),
    ).toBe('https://folio.example.com/albums/exhibition');

    expect(
      buildKioskCleanAlbumUrl({
        origin: 'https://folio.example.com',
        pathname: '//albums/exhibition',
        search: '?kiosk=1&photo=asset-42',
      }),
    ).toBe('https://folio.example.com/albums/exhibition');
  });

  it('prefers configured http/https siteUrl and rejects unsafe origins', () => {
    expect(
      buildKioskCleanAlbumUrl(
        {
          origin: 'http://localhost:3000',
          pathname: '/deutschland/kloster-chorin',
          search: '?kiosk=1&interval=10&qr=1&photo=asset-1',
        },
        'https://portfolio.example.com/',
      ),
    ).toBe('https://portfolio.example.com/deutschland/kloster-chorin');

    expect(
      buildKioskCleanAlbumUrl(
        {
          origin: 'http://192.168.2.183:7211',
          pathname: 'deutschland/ostsee',
          search: '?kiosk=1',
        },
        '   ',
      ),
    ).toBe('http://192.168.2.183:7211/deutschland/ostsee');

    expect(
      buildKioskCleanAlbumUrl(
        {
          origin: 'https://folio.example.com',
          pathname: '/albums/show',
          search: '?kiosk=1&qr=1',
        },
        'javascript:alert(1)',
      ),
    ).toBe('https://folio.example.com/albums/show');

    expect(
      buildKioskCleanAlbumUrl(
        {
          origin: 'javascript:alert(1)',
          pathname: '/albums/show',
          search: '?kiosk=1&qr=1',
        },
        null,
      ),
    ).toBe('/albums/show');
  });
});

describe('formatPlacardMeta', () => {
  it('formats full EXIF details without duplicating camera model in the lens name', () => {
    const meta = formatPlacardMeta(
      {
        description: 'North Sea Dusk',
        make: 'LEICA CAMERA AG',
        model: 'LEICA Q3',
        lensModel: 'LEICA Q3 Summilux 28mm',
        focalLength: 28,
        fNumber: 2,
        exposureTime: '1/250',
        iso: 400,
        city: 'Hamburg',
        country: 'Germany',
      },
      { caption: 'Fallback caption' },
    );

    expect(meta).toEqual({
      title: 'North Sea Dusk',
      gear: 'LEICA Q3 · Summilux 28mm',
      exposure: '28mm · ƒ/2 · 1/250s · ISO 400',
      location: 'Hamburg, Germany',
      hasContent: true,
    });
  });

  it('falls back to PhotoItem summary fields while EXIF is loading', () => {
    const meta = formatPlacardMeta(null, {
      caption: 'Elbe Bridge',
      camera: 'Nikon Z6 III',
      lens: '50mm f/1.8',
      focalLength: '50mm',
    });

    expect(meta).toEqual({
      title: 'Elbe Bridge',
      gear: 'Nikon Z6 III · 50mm f/1.8',
      exposure: '50mm',
      location: '',
      hasContent: true,
    });
  });

  it('avoids doubling mm when fallback focal length is bare digits', () => {
    const meta = formatPlacardMeta(null, { focalLength: '35' });
    expect(meta.exposure).toBe('35mm');
  });

  it('marks placard empty when no metadata exists', () => {
    expect(formatPlacardMeta(null, {})).toEqual({
      title: '',
      gear: '',
      exposure: '',
      location: '',
      hasContent: false,
    });
  });
});
