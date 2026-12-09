import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { reportBuildingMetadata } from '../js/report-constants.js';
import { getChecklistTemplateForAsset } from '../js/checklist-config.js';

describe('report-constants.js - reportBuildingMetadata', () => {
  it('defines metadata for all 9 hospital buildings', () => {
    const keys = Object.keys(reportBuildingMetadata);
    assert.equal(keys.length, 9);
    for (const key of keys) {
      assert.ok(reportBuildingMetadata[key].name, `Missing name for ${key}`);
    }
  });
});

describe('checklist-config.js - getChecklistTemplateForAsset', () => {
  it('returns emergency light checklist for emergency light assets', () => {
    const template = getChecklistTemplateForAsset({ type: 'ไฟฉุกเฉิน' });
    assert.ok(Array.isArray(template.items));
    assert.ok(template.items.length > 0);
  });

  it('returns extinguisher checklist for fire extinguisher assets', () => {
    const template = getChecklistTemplateForAsset({ type: 'ถังดับเพลิงเคมีแห้ง (แดง)' });
    assert.ok(Array.isArray(template.items));
    assert.ok(template.items.length > 0);
  });
});
