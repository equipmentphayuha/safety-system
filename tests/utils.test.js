import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { formatThaiFullDate, deduplicateAssets } from '../js/utils.js';

describe('utils.js - formatThaiFullDate', () => {
  it('formats a Date into official Thai Buddhist Era format', () => {
    const date = new Date(2026, 11, 9); // 9 ธันวาคม 2569
    assert.equal(formatThaiFullDate(date), 'วันที่ 9 ธันวาคม พ.ศ. 2569');
  });
});

describe('utils.js - deduplicateAssets', () => {
  it('deduplicates assets by case-insensitive assetId and keeps the latest lastChecked', () => {
    const result = deduplicateAssets([
      { assetId: 'pyh-fe-01', building: 'ER', type: 'ถังดับเพลิง', lastChecked: '2026-01-01' },
      { assetId: 'PYH-FE-01', building: 'ER', type: 'ถังดับเพลิง', lastChecked: '2026-06-01' },
      { assetId: 'PYH-EL-02', building: 'IPD', type: 'ไฟฉุกเฉิน' },
      null
    ]);

    assert.equal(result.length, 2);
    const fe01 = result.find(a => a.assetId === 'PYH-FE-01');
    assert.equal(fe01.lastChecked, '2026-06-01');
  });

  it('returns empty array for non-array input', () => {
    assert.deepEqual(deduplicateAssets(null), []);
  });
});
