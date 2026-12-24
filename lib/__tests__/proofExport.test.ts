import { describe, it, expect } from 'vitest';
import {
  baseName,
  buildPhotobookExport,
  exportContentType,
  exportExtension,
  formatExport,
  scopedExportAssets,
} from '../proofExport';
import type { ProofSession } from '../proofSessions';
import type { ServerProofCluster } from '../proofClustering';

const picks = [
  { position: 3, fileName: 'IMG_0412.JPG', takenAt: '2026-05-01T10:00:00' },
  { position: 7, fileName: 'IMG_0412.CR3' },
  { position: 9, fileName: 'wedding "first", look.jpg' },
];

describe('baseName', () => {
  it('drops only the last extension', () => {
    expect(baseName('IMG_0412.JPG')).toBe('IMG_0412');
    expect(baseName('a.b.tif')).toBe('a.b');
    expect(baseName('.hidden')).toBe('.hidden');
    expect(baseName('noext')).toBe('noext');
  });
});

describe('formatExport', () => {
  it('lists de-duplicated base names for a Lightroom filter', () => {
    expect(formatExport(picks, 'lightroom')).toBe('IMG_0412, wedding "first", look');
  });

  it('lists full names one per line', () => {
    expect(formatExport(picks, 'txt')).toBe(
      'IMG_0412.JPG\nIMG_0412.CR3\nwedding "first", look.jpg\n',
    );
    expect(formatExport([], 'txt')).toBe('');
  });

  it('writes RFC 4180 CSV', () => {
    expect(formatExport(picks, 'csv').split('\r\n')).toEqual([
      'position,file_name,taken_at',
      '3,IMG_0412.JPG,2026-05-01T10:00:00',
      '7,IMG_0412.CR3,',
      '9,"wedding ""first"", look.jpg",',
      '',
    ]);
  });

  it('never lets a file name become a spreadsheet formula', () => {
    const csv = formatExport([{ position: 1, fileName: '=HYPERLINK("x")' }], 'csv');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });

  it('also neutralises names starting with a tab or carriage return', () => {
    for (const name of ['\t=1+1', '\r=1+1']) {
      const row = formatExport([{ position: 1, fileName: name }], 'csv').split('\r\n')[1];
      expect(row).toMatch(/^1,"?'/);
    }
  });
});

describe('photobook JSON & scoped needs-editing exports', () => {
  const session: ProofSession = {
    id: 's1',
    token: 't'.repeat(32),
    clientName: 'Anna & Ben',
    albumId: '11111111-1111-1111-1111-111111111111',
    createdAt: '2026-10-01T10:00:00.000Z',
    download: 'none',
    downloadsUsed: 0,
    reviewers: ['Anna', 'Ben'],
    selection: ['id-1', 'id-2'],
    bookVotes: {
      'id-1': ['Anna', 'Ben'],
      'id-2': ['Anna'],
    },
    needsEdit: ['id-2', 'id-3'],
    comments: {
      'id-2': [
        {
          id: 'c1',
          author: 'Ben',
          text: 'Straighten horizon',
          createdAt: '2026-10-02T12:00:00.000Z',
        },
      ],
    },
  };

  const album = {
    id: session.albumId,
    albumName: 'Japan Trip',
    assets: [
      {
        id: 'id-1',
        type: 'IMAGE' as const,
        originalFileName: 'DSC_0001.JPG',
        fileCreatedAt: '2026-10-01T10:00:00Z',
      },
      {
        id: 'id-2',
        type: 'IMAGE' as const,
        originalFileName: 'DSC_0002.ARW',
        fileCreatedAt: '2026-10-02T11:00:00Z',
      },
      {
        id: 'id-3',
        type: 'IMAGE' as const,
        originalFileName: 'DSC_0003.JPG',
        fileCreatedAt: '2026-10-03T12:00:00Z',
      },
    ],
  };

  const clusters: ServerProofCluster[] = [
    {
      id: 'stage-1',
      kind: 'stage',
      label: 'Tokyo',
      country: 'Japan',
      startDate: '2026-10-01',
      endDate: '2026-10-03',
      lat: 35.65,
      lng: 139.7,
      coverAssetId: 'id-1',
      assetIds: ['id-1', 'id-2', 'id-3'],
      subGroups: [],
    },
  ];

  it('builds structured photobook JSON with votes, consensus, edit flags, comments & clusters', () => {
    const payload = buildPhotobookExport(session, album as never, clusters, 'selection');
    expect(payload.schemaVersion).toBe(1);
    expect(payload.summary).toEqual({
      selectedCount: 2,
      agreedCount: 1,
      needsEditCount: 2,
      commentedCount: 1,
      exportedCount: 2,
    });
    expect(payload.clusters[0].label).toBe('Tokyo');
    expect(payload.assets.map((a) => a.assetId)).toEqual(['id-1', 'id-2']);
    expect(payload.assets[0]).toMatchObject({
      assetId: 'id-1',
      baseName: 'DSC_0001',
      agreed: true,
      needsEdit: false,
      clusterId: 'stage-1',
      clusterLabel: 'Tokyo',
    });
    expect(payload.assets[1].comments[0].text).toBe('Straighten horizon');
    expect(exportContentType('json')).toBe('application/json; charset=utf-8');
    expect(exportExtension('json')).toBe('json');
  });

  it('filters needs-edit assets for Lightroom handoff', () => {
    const editAssets = scopedExportAssets(session, album as never, 'needs-edit');
    expect(formatExport(editAssets, 'lightroom')).toBe('DSC_0002, DSC_0003');

    const agreedAssets = scopedExportAssets(session, album as never, 'agreed');
    expect(formatExport(agreedAssets, 'lightroom')).toBe('DSC_0001');
  });
});
