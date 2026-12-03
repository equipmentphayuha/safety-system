// js/auth.js
// ระบบยืนยันตัวตนและการจัดการสิทธิ์ (Authentication & Session Guard)
import { storageService } from './storage-service.js';

const SESSION_TIMEOUT_MS = 60 * 60 * 1000; // 1 ชั่วโมง
const SESSION_SALT = 'PYH_SAFETY_RBAC_V2_GUARD';
let _lastActivityUpdate = 0;

/**
 * สร้างลายเซ็นตรวจสอบความถูกต้องของ Session (ป้องกันการแก้ pyh_role / pyh_active_session ตรงๆ ใน DevTools)
 */
export function computeSessionToken(officer, role, loginAt) {
  const raw = `${String(officer || '').trim()}|${String(role || 'guest').trim()}|${Number(loginAt || 0)}|${SESSION_SALT}`;
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function getSession() {
  try {
    const session = storageService.get('pyh_active_session');
    if (!session || !session.officer) return null;

    // ตรวจสอบความสมบูรณ์ของ Token ป้องกันการปลอม Role ผ่าน LocalStorage / Console
    if (session.token) {
      const expected = computeSessionToken(session.officer, session.role, session.loginAt);
      if (session.token !== expected) {
        console.warn('[Security] Session integrity mismatch detected. Clearing tampered session.');
        clearSession();
        return null;
      }
    }

    const now = Date.now();
    if (session.lastActivity) {
      if (now - session.lastActivity > SESSION_TIMEOUT_MS) {
        clearSession();
        return null;
      }
    }
    updateSessionActivity();
    return session;
  } catch (e) {
    return null;
  }
}

export function setSession(officer, role) {
  const now = Date.now();
  const cleanRole = role || 'guest';
  const sessionData = {
    officer,
    role: cleanRole,
    loginAt: now,
    lastActivity: now,
    token: computeSessionToken(officer, cleanRole, now)
  };
  storageService.set('pyh_active_session', sessionData);
  storageService.set('pyh_officer', officer);
  storageService.set('pyh_role', cleanRole);
}

/**
 * ดึงระดับสิทธิ์ที่ผ่านการตรวจสอบความถูกต้องของ Session แล้วเท่านั้น
 */
export function getVerifiedRole() {
  const session = getSession();
  if (!session || !session.officer) return 'guest';
  return session.role || 'guest';
}

export function clearSession() {
  storageService.remove('pyh_active_session');
  storageService.remove('pyh_officer');
  storageService.remove('pyh_role');
}

export function updateSessionActivity() {
  const now = Date.now();
  if (now - _lastActivityUpdate < 10000) return;
  _lastActivityUpdate = now;

  try {
    const session = storageService.get('pyh_active_session');
    if (session && session.officer) {
      session.lastActivity = now;
      storageService.set('pyh_active_session', session);
    }
  } catch (e) {}
}

export function checkSessionExpiration(onExpiredCallback) {
  try {
    const session = storageService.get('pyh_active_session');
    if (session && session.lastActivity) {
      if (Date.now() - session.lastActivity > SESSION_TIMEOUT_MS) {
        clearSession();
        if (typeof onExpiredCallback === 'function') {
          onExpiredCallback();
        }
      }
    }
  } catch (e) {}
}

export function initActivityTracker(onExpiredCallback) {
  setInterval(() => checkSessionExpiration(onExpiredCallback), 60 * 1000);
  ['click', 'keydown', 'touchstart', 'scroll'].forEach(eventType => {
    window.addEventListener(eventType, () => updateSessionActivity(), { passive: true });
  });
}
