import { describe, expect, it } from 'vitest';
import { retypeAssets, summarizeAssetTypes } from './asset-types';

describe('summarizeAssetTypes', () => {
  it('合并类型库与实际使用，按表统计使用量并区分未分类', () => {
    const summary = summarizeAssetTypes(
      ['电子设备', '家用电器'],
      [
        {
          assets: [
            { assetType: '电子设备' },
            { assetType: '电子设备' },
            { assetType: '' },
          ],
        },
        {
          assets: [
            { assetType: '电子设备' },
            { assetType: '办公设备' },
            { assetType: '   ' },
          ],
        },
      ],
    );

    expect(summary.types).toEqual(['电子设备', '家用电器', '办公设备']);
    expect(summary.usage['电子设备']).toEqual({ assets: 3, tables: 2 });
    expect(summary.usage['办公设备']).toEqual({ assets: 1, tables: 1 });
    expect(summary.usage['家用电器']).toEqual({ assets: 0, tables: 0 });
    expect(summary.uncategorized).toEqual({ assets: 2, tables: 2 });
  });

  it('忽略大小写合并同名类型，保留类型库中的写法', () => {
    const summary = summarizeAssetTypes(
      ['IT'],
      [{ assets: [{ assetType: 'IT' }, { assetType: 'it' }] }],
    );

    expect(summary.types).toEqual(['IT']);
    expect(summary.usage['IT']).toEqual({ assets: 2, tables: 1 });
  });
});

describe('retypeAssets', () => {
  it('忽略大小写修改匹配的资产类型，不改动其他资产', () => {
    const assets = [
      { serial: 1, assetType: 'IT' },
      { serial: 2, assetType: '家用电器' },
    ];

    const result = retypeAssets(assets, 'it', '办公设备');

    expect(result.changed).toBe(1);
    expect(result.assets[0].assetType).toBe('办公设备');
    expect(result.assets[1].assetType).toBe('家用电器');
    expect(assets[0].assetType).toBe('IT');
  });

  it('from 为空时不做任何修改', () => {
    const assets = [{ assetType: '' }, { assetType: '电子设备' }];

    const result = retypeAssets(assets, '  ', '办公设备');

    expect(result.changed).toBe(0);
    expect(result.assets).toBe(assets);
  });
});
