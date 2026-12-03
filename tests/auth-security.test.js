import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSessionToken,
  setSession,
  getSession,
  clearSession,
  getVerifiedRole
} from '../js/auth.js';
import { storageService } from '../js/storage-service.js';
import { DEFAULT_SYSTEM_USERS, sanitizeEmailToDocId } from '../js/user-controller.js';

describe('auth.js & user-controller.js - RBAC & Session Integrity', () => {
  beforeEach(() => {
    storageService.clearMemory();
    clearSession();
  });

  it('defaults to guest role when no active session exists', () => {
    assert.equal(getSession(), null);
    assert.equal(getVerifiedRole(), 'guest');
  });

  it('creates a signed session token and returns verified role', () => {
    setSession('ผู้ดูแลระบบไอที', 'admin');
    const session = getSession();
    assert.ok(session);
    assert.ok(session.token);
    assert.equal(session.token, computeSessionToken(session.officer, 'admin', session.loginAt));
    assert.equal(getVerifiedRole(), 'admin');
  });

  it('rejects tampered role escalation in storage and reverts to guest', () => {
    setSession('ช่างทั่วไป', 'inspector');
    assert.equal(getVerifiedRole(), 'inspector');

    // Simulate attacker modifying role to 'admin' in DevTools / Storage without valid token
    const raw = storageService.get('pyh_active_session');
    storageService.set('pyh_active_session', {
      ...raw,
      role: 'admin'
    });

    assert.equal(getSession(), null);
    assert.equal(getVerifiedRole(), 'guest');
  });

  it('normalizes email to lowercase Firestore document ID matching firestore.rules', () => {
    assert.equal(sanitizeEmailToDocId('Admin@PyuhaHospital.go.th'), 'admin_pyuhahospital_go_th');
    assert.equal(sanitizeEmailToDocId('  suwit.tech@hosp.th '), 'suwit_tech_hosp_th');
    assert.equal(DEFAULT_SYSTEM_USERS.length, 4);
  });
});
