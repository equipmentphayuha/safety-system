import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  getPendingQueue,
  savePendingQueue,
  enqueueOfflineInspection
} from '../js/offline-sync.js';

describe('offline-sync.js - Offline Queue', () => {
  beforeEach(async () => {
    await savePendingQueue([]);
  });

  it('enqueues and retrieves offline inspection items with photo payloads', () => {
    assert.equal(getPendingQueue().length, 0);

    enqueueOfflineInspection({
      id: 'log_1',
      assetId: 'PYH-FE-ER1-01',
      status: 'READY',
      pendingPhotoBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
    });

    const queue = getPendingQueue();
    assert.equal(queue.length, 1);
    assert.equal(queue[0].assetId, 'PYH-FE-ER1-01');
    assert.ok(queue[0].enqueuedAt);
    assert.ok(queue[0].pendingPhotoBase64.startsWith('data:image/jpeg;base64,'));
  });
});
