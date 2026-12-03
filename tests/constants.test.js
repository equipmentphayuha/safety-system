import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_OPTIONS,
  DATA_SCHEMA_VERSION,
  floorConfigs,
  buildingMetadata,
  getCleanName,
  cleanAssetType,
  getAssetDirectUrl,
  extractAssetIdFromScan,
  isAssetActive,
  normalizeAssetRecord,
  migrateBackupPayload
} from '../js/constants.js';

describe('constants.js - Configs & Metadata', () => {
  it('should define all 9 hospital buildings in floorConfigs and buildingMetadata', () => {
    const keys = Object.keys(floorConfigs);
    assert.equal(keys.length, 9);
    for (const key of keys) {
      assert.ok(floorConfigs[key].name, `Missing name for ${key}`);
      assert.ok(floorConfigs[key].imageUrl, `Missing imageUrl for ${key}`);
      assert.ok(Array.isArray(floorConfigs[key].bounds), `Missing bounds for ${key}`);
      assert.ok(buildingMetadata[key], `Missing buildingMetadata for ${key}`);
    }
  });

  it('should define 9 buildings in BUILDING_OPTIONS matching floorConfigs', () => {
    assert.equal(BUILDING_OPTIONS.length, 9);
    for (const opt of BUILDING_OPTIONS) {
      assert.ok(opt.value, 'Missing value in BUILDING_OPTIONS');
      assert.ok(opt.label, 'Missing label in BUILDING_OPTIONS');
      assert.ok(opt.emoji, 'Missing emoji in BUILDING_OPTIONS');
      assert.ok(floorConfigs[opt.value], `Option ${opt.value} not found in floorConfigs`);
    }
  });
});

describe('constants.js - getCleanName', () => {
  it('removes parentheses, HTML tags, and extra whitespace', () => {
    assert.equal(getCleanName('อาคารผู้ป่วยใน (IPD)'), 'อาคารผู้ป่วยใน');
    assert.equal(getCleanName('<b>ตึกอุบัติเหตุ</b>  (ER 1)'), 'ตึกอุบัติเหตุ');
    assert.equal(getCleanName('   '), '');
    assert.equal(getCleanName(null), '');
  });
});

describe('constants.js - cleanAssetType', () => {
  it('categorizes green extinguishers (CO2 / Clean Agent)', () => {
    assert.equal(cleanAssetType('ถังดับเพลิง CO2'), 'ถังดับเพลิงสีเขียว');
    assert.equal(cleanAssetType('Clean Agent (สารสะอาด)'), 'ถังดับเพลิงสีเขียว');
    assert.equal(cleanAssetType('ถังดับเพลิงสีเขียว'), 'ถังดับเพลิงสีเขียว');
  });

  it('categorizes emergency lights', () => {
    assert.equal(cleanAssetType('ไฟฉุกเฉิน'), 'ไฟฉุกเฉิน');
    assert.equal(cleanAssetType('Emergency Light'), 'ไฟฉุกเฉิน');
    assert.equal(cleanAssetType('โคมไฟฉุกเฉิน'), 'ไฟฉุกเฉิน');
  });

  it('categorizes red extinguishers (Dry Chemical / fallback)', () => {
    assert.equal(cleanAssetType('ถังดับเพลิง ผงเคมีแห้ง (Dry Chemical)'), 'ถังดับเพลิงสีแดง');
    assert.equal(cleanAssetType(''), 'ถังดับเพลิงสีแดง');
    assert.equal(cleanAssetType(undefined), 'ถังดับเพลิงสีแดง');
  });
});

describe('constants.js - getAssetDirectUrl & extractAssetIdFromScan', () => {
  it('builds a valid scan URL in non-browser environments', () => {
    const url = getAssetDirectUrl('PYH-FE-ER1-01');
    assert.ok(url.includes('?scan=PYH-FE-ER1-01'));
    assert.equal(getAssetDirectUrl(''), '');
  });

  it('extracts asset ID from raw ID or scan URL', () => {
    assert.equal(extractAssetIdFromScan('PYH-FE-ER1-01'), 'PYH-FE-ER1-01');
    assert.equal(
      extractAssetIdFromScan('https://equipmentphayuha.github.io/safety-system/?scan=PYH-EM-IPD-02'),
      'PYH-EM-IPD-02'
    );
    assert.equal(extractAssetIdFromScan(''), '');
  });
});

describe('constants.js - Schema Versioning & Soft Delete', () => {
  it('distinguishes active vs soft-deleted (decommissioned) assets', () => {
    assert.equal(isAssetActive({ assetId: 'PYH-FE-ER1-01', status: 'READY' }), true);
    assert.equal(isAssetActive({ assetId: 'PYH-FE-ER1-01', status: 'ISSUE', isDeleted: false }), true);
    assert.equal(isAssetActive({ assetId: 'PYH-FE-ER1-01', status: 'DECOMMISSIONED' }), false);
    assert.equal(isAssetActive({ assetId: 'PYH-FE-ER1-01', status: 'READY', isDeleted: true }), false);
    assert.equal(isAssetActive(null), false);
  });

  it('normalizes legacy asset records without undefined fields', () => {
    const legacy = { assetId: 'PYH-FE-HPC-01', type: 'CO2' };
    const norm = normalizeAssetRecord(legacy);
    assert.equal(norm.assetId, 'PYH-FE-HPC-01');
    assert.equal(norm.type, 'ถังดับเพลิงสีเขียว');
    assert.equal(norm.floor, 1);
    assert.equal(norm.location, '-');
    assert.equal(norm.status, 'READY');
    assert.equal(norm.isDeleted, false);
    assert.equal(norm.deletedAt, null);
    assert.equal(norm.lastChecked, null);
  });

  it('migrates v1.0 unversioned backup JSON to current DATA_SCHEMA_VERSION', () => {
    const oldBackup = {
      hospital: 'โรงพยาบาลพยุหะคีรี',
      assets: [
        { assetId: 'PYH-FE-ER1-01', type: 'ถังแดง' },
        { assetId: 'PYH-EM-ER1-02', type: 'Emergency Light', isDeleted: true, deletedAt: '2026-10-01T00:00:00Z' }
      ],
      inspection_logs: [
        { assetId: 'PYH-FE-ER1-01', status: 'READY' }
      ]
    };

    const migrated = migrateBackupPayload(oldBackup);
    assert.equal(migrated.schemaVersion, DATA_SCHEMA_VERSION);
    assert.equal(migrated.migratedFrom, '1.0');
    assert.equal(migrated.assets.length, 2);
    assert.equal(isAssetActive(migrated.assets[0]), true);
    assert.equal(isAssetActive(migrated.assets[1]), false);
    assert.equal(migrated.assets[1].status, 'DECOMMISSIONED');
    assert.equal(migrated.inspection_logs.length, 1);
    assert.ok(migrated.inspection_logs[0].id);
    assert.equal(migrated.inspection_logs[0].notes, '-');
  });
});
