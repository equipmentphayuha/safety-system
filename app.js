import { storageService } from './js/storage-service.js';
// app.js
// ระบบตรวจสอบความปลอดภัยถังดับเพลิงและไฟฉุกเฉิน โรงพยาบาลพยุหะคีรี (Phayuha Hospital Safety)

import {
  db, storage, auth, isFirebaseReady,
  collection, addDoc, getDocs, doc, setDoc, getDoc, updateDoc, deleteDoc,
  query, orderBy, onSnapshot, serverTimestamp, ref, uploadBytes, getDownloadURL,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, onAuthStateChanged, signOut
} from './firebase-config.js';
import { floorConfigs, getCleanName, cleanAssetType, getAssetDirectUrl, extractAssetIdFromScan, BUILDING_OPTIONS, DATA_SCHEMA_VERSION, isAssetActive, normalizeAssetRecord, migrateBackupPayload } from './js/constants.js';
import { reportBuildingMetadata } from './js/report-constants.js';
import { getSession, setSession, clearSession, updateSessionActivity, initActivityTracker, getVerifiedRole } from './js/auth.js';
import { initGlobalEvents } from './js/events.js';
import { initScannerController } from './js/scanner-controller.js';
import { initRegisterController } from './js/register-controller.js';
import { renderDynamicChecklist, collectDynamicChecklistResults } from './js/checklist-config.js';
import { initOfflineSync, enqueueOfflineInspection, updateNetworkStatusUI } from './js/offline-sync.js';
import {
  initMapController,
  initMap,
  selectBuildingFloor,
  updateBuildingButtonStates,
  changeMapLevel,
  renderMapPins,
  showMapToast,
  startRelocatePin,
  cancelRelocatePin,
  startAddAssetOnDashboard,
  cancelAddAssetOnDashboard,
  openQuickAddModal,
  closeQuickAddModal,
  getNextAssetId,
  autoSuggestQuickAddId,
  autoSuggestRegisterId,
  submitQuickAddAsset
} from './js/map-controller.js';
import {
  initQrController,
  showQRModal,
  closeQRModal,
  downloadQR,
  printQRModal,
  printAllQR
} from './js/qr-controller.js';
import {
  initRepairController,
  markAssetRepairing,
  openRepairCompleteModal,
  closeRepairCompleteModal,
  submitAssetRepaired
} from './js/repair-controller.js';
import {
  initAssetController,
  openEditAssetModal,
  closeEditAssetModal,
  submitEditAsset,
  openEditInspectionNoteModal,
  closeEditInspectionNoteModal,
  submitEditInspectionNote,
  adminDeleteAsset,
  adminRestoreAsset,
  adminHardDeleteAsset,
  adminDeleteAllAssets
} from './js/asset-controller.js';
import { initModalManager, showAppModal, closeAppModal } from './js/modal-manager.js';
import {
  DEFAULT_SYSTEM_USERS,
  sanitizeEmailToDocId,
  initUserController,
  loadUsersFromFirestore,
  getStoredUsers,
  saveStoredUsers,
  openAuthModal,
  closeAuthModal,
  toggleAuthMode,
  loginWithEmail,
  registerUser,
  adminCreateTechnician,
  adminVerifyUser,
  adminResetPassword,
  adminDeleteUser,
  adminEditUserDept,
  closeAdminEditUserModal,
  submitAdminEditUser,
  renderAdminUserList
} from './js/user-controller.js';

// ลงทะเบียน Service Worker รองรับการทำงาน Offline PWA
if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .then((reg) => console.log('⚡ [PWA] Service Worker registered:', reg.scope))
      .catch((err) => console.warn('⚠️ [PWA] Service Worker registration failed:', err));
  });
}

// เริ่มต้นระบบผูก Event Delegation ส่วนกลาง (กำจัด inline onclick)
initGlobalEvents();

// เริ่มต้นระบบ Offline Sync คิวออฟไลน์ & สถานะเครือข่าย
initOfflineSync({
  isFirebaseReady,
  db,
  storage,
  addDoc,
  collection,
  doc,
  updateDoc,
  serverTimestamp,
  ref,
  uploadBytes,
  getDownloadURL,
  onSyncComplete: () => {
    updateDashboardUI();
    renderMapPins();
    renderHistoryTable();
  }
});

// เริ่มต้นระบบ Scanner
initScannerController({
  onScanned: (id) => handleScanned(id)
});

// ฟังก์ชันแปลงวันที่ให้เป็นรูปแบบภาษาไทยทางการ เช่น "8 กันยายน พ.ศ. 2569"
export function formatThaiFullDate(dateObj = new Date()) {
  const thaiMonths = [
    "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
    "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"
  ];
  const d = dateObj.getDate();
  const m = thaiMonths[dateObj.getMonth()];
  const y = dateObj.getFullYear() + 543;
  return `วันที่ ${d} ${m} พ.ศ. ${y}`;
}
window.formatThaiFullDate = formatThaiFullDate;

// ล้างค่าเก่าใน localStorage ที่อาจมีตำแหน่งติดมาในวงเล็บโดยอัตโนมัติ
try {
  if (storageService.get('pyh_officer')) {
    storageService.set('pyh_officer', getCleanName(storageService.get('pyh_officer')));
  }
  const rawTech = storageService.get('pyh_tech_certification');
  if (rawTech) {
    const obj = JSON.parse(rawTech);
    if (obj && obj.officer) {
      obj.officer = getCleanName(obj.officer);
      storageService.set('pyh_tech_certification', obj);
    }
  }
  const rawChef = storageService.get('pyh_chef_certification');
  if (rawChef) {
    const obj = JSON.parse(rawChef);
    if (obj && obj.officer) {
      obj.officer = getCleanName(obj.officer);
      storageService.set('pyh_chef_certification', obj);
    }
  }

  // ปรับปรุงฐานข้อมูลอุปกรณ์ในเครื่อง (localStorage) ให้เป็นชื่อมาตรฐานใหม่ทันที
  const rawAssets = storageService.get('pyh_assets_data');
  if (rawAssets) {
    const arr = typeof rawAssets === 'string' ? JSON.parse(rawAssets) : rawAssets;
    if (Array.isArray(arr)) {
      let changed = false;
      arr.forEach(a => {
        if (a && a.type) {
          const nType = cleanAssetType(a.type);
          if (nType !== a.type) {
            a.type = nType;
            changed = true;
          }
        }
      });
      if (changed) {
        storageService.set('pyh_assets_data', arr);
      }
    }
  }
} catch (e) { }

const _initialSession = getSession();
let currentOfficer = _initialSession ? getCleanName(_initialSession.officer) : '';
let currentUserRole = _initialSession ? (_initialSession.role || 'guest') : 'guest';
let assetsList = [];
let inspectionLogs = [];

// Modal Manager ถูกแยกไปที่ ./js/modal-manager.js แล้ว
initModalManager();
export { showAppModal };

// ฟังก์ชันช่วยจัดการ Inline Form Validation
export function validateForm(formElement) {
  if (!formElement) return true;
  let isValid = true;

  // 1. ล้างสถานะ Error เดิม
  formElement.querySelectorAll('.field-error-msg').forEach(el => el.textContent = '');
  formElement.querySelectorAll('input, select, textarea').forEach(el => {
    el.classList.remove('input-error-border');
  });

  // 2. ตรวจสอบช่องบังคับกรอก (data-required)
  const requiredInputs = formElement.querySelectorAll('[data-required]');
  requiredInputs.forEach(input => {
    const errorEl = document.getElementById(`${input.id}-error`);
    const val = input.value.trim();

    if (!val) {
      isValid = false;
      input.classList.add('input-error-border');
      if (errorEl) errorEl.textContent = input.getAttribute('data-required') || 'กรุณากรอกข้อมูลในช่องนี้';
      return;
    }

    // 3. ตรวจสอบ Pattern เพิ่มเติม (data-pattern)
    const pattern = input.getAttribute('data-pattern');
    if (pattern) {
      const regex = new RegExp(pattern);
      if (!regex.test(val)) {
        isValid = false;
        input.classList.add('input-error-border');
        if (errorEl) {
          errorEl.textContent = input.getAttribute('data-pattern-msg') || 'รูปแบบข้อมูลไม่ถูกต้อง';
        }
      }
    }
  });

  // 4. ลบขอบแดงทันทีเมื่อผู้ใช้เริ่มพิมพ์แก้ไข
  requiredInputs.forEach(input => {
    if (!input.dataset.validationBound) {
      input.dataset.validationBound = 'true';
      input.addEventListener('input', () => {
        input.classList.remove('input-error-border');
        const err = document.getElementById(`${input.id}-error`);
        if (err) err.textContent = '';
      });
    }
  });

  return isValid;
}
window.validateForm = validateForm;

// ประกาศบน window ทันทีตั้งแต่ต้นไฟล์ เพื่อให้โมดูลอื่นเข้าถึงได้ตลอดเวลา
Object.defineProperty(window, 'assetsList', {
  get: () => assetsList,
  set: (val) => { assetsList = val; },
  configurable: true
});
Object.defineProperty(window, 'currentOfficer', {
  get: () => currentOfficer,
  set: (val) => { currentOfficer = val; },
  configurable: true
});
Object.defineProperty(window, 'currentUserRole', {
  get: () => getVerifiedRole(),
  set: () => {
    console.warn('🔒 [Security] ไม่อนุญาตให้แก้ไขระดับสิทธิ์ผ่าน Console โดยตรง (Role is protected by Session Guard)');
  },
  configurable: false
});
Object.defineProperty(window, 'inspectionLogs', {
  get: () => inspectionLogs,
  set: (val) => { inspectionLogs = val; },
  configurable: true
});

export function renderHistoryTable() {
  const tbody = document.getElementById('history-rows');
  if (!tbody) return;
  tbody.innerHTML = "";

  const filterStatus = document.getElementById('history-filter-status')?.value || '';
  const keyword = (document.getElementById('history-search')?.value || '').toLowerCase();

  let logs = [...inspectionLogs];

  // กรองตามสถานะ
  if (filterStatus) logs = logs.filter(l => l.status === filterStatus);
  // กรองตามรหัสอุปกรณ์
  if (keyword) logs = logs.filter(l => l.assetId?.toLowerCase().includes(keyword));

  if (logs.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; color:#64748b; padding:20px;">ไม่พบรายการที่ตรงกัน</td></tr>`;
    return;
  }

  logs.slice(0, 100).forEach((log, index) => {
    const isPass = log.status === 'READY';
    const tr = document.createElement('tr');
    const logId = log.id || '';
    tr.innerHTML = `
      <td data-label="#" style="text-align:center; color:#94a3b8; font-size:0.8rem; width:40px;">${index + 1}</td>
      <td data-label="วัน-เวลา" style="font-size:0.82rem;">${log.timestampStr || log.timestampISO || '-'}</td>
      <td data-label="รหัสอุปกรณ์"><b>${log.assetId}</b></td>
      <td data-label="ผู้ตรวจเช็ก" style="font-size:0.82rem;">${log.inspector || '-'}</td>
      <td data-label="สถานะ"><span class="badge ${isPass ? 'badge-ready' : 'badge-issue'}">${isPass ? '✅ ปกติ' : '⚠️ ชำรุด'}</span></td>
      <td data-label="หลักฐาน">${log.photoURL ? `<a href="${log.photoURL}" target="_blank"><img class="img-thumb" src="${log.photoURL}" alt="ภาพหลักฐาน"></a>` : '-'}</td>
      <td data-label="หมายเหตุ" style="font-size:0.82rem;">${log.notes || '-'}</td>
      <td data-label="จัดการ" style="text-align:center;">
        <button type="button" class="btn-sm" style="background:#f0fdfa; color:#0f766e; border:1px solid #99f6e4; border-radius:6px; padding:4px 8px; font-size:0.78rem; cursor:pointer; font-weight:600; display:inline-flex; align-items:center; gap:2px;" onclick="openEditInspectionNoteModal('${logId}')" title="แก้ไขหมายเหตุ">
          ✏️ แก้ไข
        </button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

// ==========================================
let map = null;
window.map = map;
let currentTileLayer = null;
let currentOverlayLayer = null;
let markers = [];
let html5QrCode = null;
let currentMapMode = 'building_er_lower'; // เริ่มต้นที่อาคารอุบัติเหตุชั้นล่าง หรือ campus


// ==========================================
// 0. Auth Guard — บังคับ Login ก่อนเข้าใช้ (เชื่อมต่อโมดูล js/auth.js)
// ==========================================

initActivityTracker(() => {
  console.warn("Session expired! Logging out automatically.");
  currentOfficer = '';
  currentUserRole = '';
  if (typeof applyUserSession === 'function') {
    applyUserSession('ผู้เยี่ยมชม (Guest)', 'guest');
  }
  alert("⏰ เซสชันของคุณหมดอายุเนื่องจากไม่มีการใช้งานเกิน 1 ชั่วโมง\nระบบได้ออกจากระบบเพื่อความปลอดภัย กรุณาเข้าสู่ระบบใหม่อีกครั้ง");
  showLoginScreen();
});

export function showLoginScreen() {
  const screen = document.getElementById('login-screen');
  if (screen) {
    screen.classList.remove('hidden');
    screen.style.opacity = '1';
  }
}
window.showLoginScreen = showLoginScreen;

function hideLoginScreen() {
  const screen = document.getElementById('login-screen');
  if (screen) {
    screen.style.opacity = '0';
    setTimeout(() => {
      screen.classList.add('hidden');
      screen.style.opacity = '';
    }, 300);
  }
}

// เรียกเมื่อ login สำเร็จ — ซ่อน login screen แล้วเริ่ม app
async function onLoginSuccess(officer, role) {
  setSession(officer, role);
  currentOfficer = officer;
  currentUserRole = role;

  if (typeof applyUserSession === 'function') {
    applyUserSession(officer, role);
  } else {
    const nameEl = document.getElementById('display-user-name');
    const roleEl = document.getElementById('display-user-role');
    if (nameEl) nameEl.innerText = officer;
    if (roleEl) roleEl.innerText = role === 'admin' ? 'ผู้ดูแลระบบ (Admin)' :
      role === 'executive' ? 'ผู้บริหาร' : 'เจ้าหน้าที่ผู้ตรวจ';
  }

  hideLoginScreen();
  await initAssets(); // โหลดข้อมูลหลัง login เท่านั้น

  // หากมีรายการที่ตั้งใจจะตรวจค้างไว้ (Pending Inspect Asset) ให้พาเข้าแบบฟอร์มตรวจต่อทันที
  if (window._pendingInspectAssetId) {
    const target = window._pendingInspectAssetId;
    window._pendingInspectAssetId = null;
    setTimeout(() => {
      window.openInspectionForm(target);
    }, 250);
  }
}

// ฟังก์ชัน login จากหน้า Login Screen (ไม่ใช่ modal)
window.loginScreenSubmit = async function () {
  const emailInput = document.getElementById('ls-email');
  const pwdInput = document.getElementById('ls-pwd');
  const errBox = document.getElementById('login-screen-error');
  const btn = document.getElementById('ls-submit-btn');
  const email = emailInput ? emailInput.value.trim() : '';
  const pwd = pwdInput ? pwdInput.value : '';

  if (!email || !pwd) {
    if (errBox) { errBox.textContent = 'กรุณากรอกอีเมลและรหัสผ่าน'; errBox.style.display = 'block'; }
    return;
  }
  if (errBox) errBox.style.display = 'none';
  if (btn) { btn.textContent = 'กำลังเข้าสู่ระบบ...'; btn.disabled = true; }

  // โหลด users จาก Firestore ก่อนเสมอ
  const users = await loadUsersFromFirestore();
  const user = users.find(u => u.email.toLowerCase() === email.toLowerCase());

  if (user) {
    if (user.password !== pwd) {
      if (errBox) { errBox.textContent = '❌ รหัสผ่านไม่ถูกต้อง'; errBox.style.display = 'block'; }
      if (btn) { btn.textContent = '🔑 เข้าสู่ระบบ'; btn.disabled = false; }
      return;
    }
    if (!user.verified) {
      if (errBox) { errBox.textContent = '❌ บัญชียังไม่ได้รับการยืนยันจาก Admin'; errBox.style.display = 'block'; }
      if (btn) { btn.textContent = '🔑 เข้าสู่ระบบ'; btn.disabled = false; }
      return;
    }
    const officer = user.name + ' (' + user.dept + ')';
    await onLoginSuccess(officer, user.role);
    if (emailInput) emailInput.value = '';
    if (pwdInput) pwdInput.value = '';
    return;
  }

  // ถ้าไม่มีใน local ลองผ่าน Firebase Auth
  if (isFirebaseReady() && auth) {
    try {
      const cred = await signInWithEmailAndPassword(auth, email, pwd);
      const officer = cred.user.email;
      await onLoginSuccess(officer, 'inspector');
      if (emailInput) emailInput.value = '';
      if (pwdInput) pwdInput.value = '';
    } catch (err) {
      const msg = err.code === 'auth/invalid-credential' ? '❌ อีเมลหรือรหัสผ่านไม่ถูกต้อง' : '❌ ' + err.message;
      if (errBox) { errBox.textContent = msg; errBox.style.display = 'block'; }
      if (btn) { btn.textContent = '🔑 เข้าสู่ระบบ'; btn.disabled = false; }
    }
    return;
  }

  if (errBox) { errBox.textContent = '❌ ไม่พบบัญชีผู้ใช้นี้ในระบบ'; errBox.style.display = 'block'; }
  if (btn) { btn.textContent = '🔑 เข้าสู่ระบบ'; btn.disabled = false; }
};

// Render building dropdown options dynamically from constants.js (Single Source of Truth)
export function renderBuildingDropdowns() {
  const mapSelect = document.getElementById('map-mode-select');
  if (mapSelect) {
    mapSelect.innerHTML = '<option value="campus">🌐 ภาพรวมโรงพยาบาลพยุหะคีรี (GPS Campus View)</option>';
    BUILDING_OPTIONS.forEach(opt => {
      const optionEl = document.createElement('option');
      optionEl.value = opt.value;
      optionEl.textContent = `${opt.emoji} ${opt.label}`;
      if (opt.defaultSelected) optionEl.selected = true;
      mapSelect.appendChild(optionEl);
    });
  }

  ['reg-building-select', 'edit-asset-building'].forEach(selectId => {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const currentVal = sel.value;
    sel.innerHTML = '';
    BUILDING_OPTIONS.forEach(opt => {
      const optionEl = document.createElement('option');
      optionEl.value = opt.value;
      optionEl.textContent = opt.label;
      sel.appendChild(optionEl);
    });
    if (currentVal && Array.from(sel.options).some(o => o.value === currentVal)) {
      sel.value = currentVal;
    }
  });
}
window.renderBuildingDropdowns = renderBuildingDropdowns;

// กด Enter ใน input ก็ submit ได้
document.addEventListener('DOMContentLoaded', () => {
  renderBuildingDropdowns();
  if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
  ['ls-email', 'ls-pwd'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('keydown', e => { if (e.key === 'Enter') window.loginScreenSubmit(); });
  });

  // โหมด Guest — เปิดให้ดูได้ทันทีโดยไม่ต้อง login
  // ถ้ามี session เดิมอยู่ ให้ใช้ต่อ (ไม่ต้องพิมพ์ใหม่แม้จะกด F5)
  const session = getSession();
  if (session && session.officer) {
    currentOfficer = session.officer;
    currentUserRole = session.role;
    applyUserSession(session.officer, session.role);
  } else {
    // Guest — กำหนดสิทธิ์และซ่อนปุ่มการกระทำทั้งหมด
    currentOfficer = '';
    currentUserRole = 'guest';
    applyUserSession('ผู้เยี่ยมชม (Guest)', 'guest');
  }

  // โหลดข้อมูลและแสดงแอปทันที (ไม่บังคับ login)
  initAssets();

  // เรนเดอร์คู่มือขั้นตอนการตรวจ
  if (typeof window.renderInspectionGuideUI === 'function') {
    window.renderInspectionGuideUI();
  }

  // โหลดคู่มือฉบับอัปเดตจาก Firestore (ถ้ามี)
  if (isFirebaseReady() && db) {
    try {
      getDoc(doc(db, "system_configs", "inspection_guide")).then(docSnap => {
        if (docSnap.exists()) {
          const cloudGuide = docSnap.data();
          if (cloudGuide && cloudGuide.feSteps && cloudGuide.emSteps) {
            storageService.set('pyh_inspection_guide', cloudGuide);
            if (typeof window.renderInspectionGuideUI === 'function') {
              window.renderInspectionGuideUI();
            }
          }
        }
      }).catch(() => {});
    } catch (e) {}
  }
});

// ออกจากระบบ — ล้าง session แล้วแสดงหน้า Login ใหม่
window.logoutUser = async function () {
  if (!confirm('ต้องการออกจากระบบใช่ไหม?')) return;
  clearSession();
  currentOfficer = '';
  currentUserRole = '';
  if (isFirebaseReady() && auth) {
    try { await signOut(auth); } catch (e) { }
  }
  // กลับเป็น Guest Mode อย่างสมบูรณ์
  if (typeof applyUserSession === 'function') {
    applyUserSession('ผู้เยี่ยมชม (Guest)', 'guest');
  } else {
    const nameEl = document.getElementById('display-user-name');
    const roleEl = document.getElementById('display-user-role');
    if (nameEl) nameEl.innerText = 'ผู้เยี่ยมชม (Guest)';
    if (roleEl) roleEl.innerText = 'ดูข้อมูลเท่านั้น';
  }
};

// ==========================================
// Guard: เช็คก่อนทำ action ที่ต้องการ login
// ใช้งาน: if (!requireLogin('บันทึกข้อมูล')) return;
// ==========================================
export function requireLogin(actionName = 'ดำเนินการนี้') {
  const session = getSession();
  if (session && session.officer) return true; // login อยู่แล้ว ✅

  // ยังไม่ login — แสดง login screen พร้อมข้อความแจ้ง
  const errBox = document.getElementById('login-screen-error');
  const screen = document.getElementById('login-screen');
  if (errBox) {
    errBox.textContent = `🔒 กรุณาเข้าสู่ระบบก่อน${actionName}`;
    errBox.style.display = 'block';
  }
  if (screen) {
    screen.classList.remove('hidden');
    screen.style.opacity = '1';
  }
  return false;
}
window.requireLogin = requireLogin;

// ==========================================
// 1. การสลับแท็บเมนู
// ==========================================
window.switchTab = function (tabId) {
  const effectiveRole = getVerifiedRole();
  currentUserRole = effectiveRole;

  // Block Guest from switching to restricted tabs
  if ((effectiveRole === 'guest' || !effectiveRole) && !['dashboard', 'history'].includes(tabId)) {
    tabId = 'dashboard';
  }
  // Block non-admin from switching to admin or backup tabs via Console
  if (['admin', 'backup'].includes(tabId) && effectiveRole !== 'admin') {
    console.warn('🔒 [RBAC] ปฏิเสธการเปิดแท็บผู้ดูแลระบบสำหรับสิทธิ์:', effectiveRole);
    tabId = 'dashboard';
  }
  // Block executive from scanner / register tabs
  if (effectiveRole === 'executive' && ['scanner', 'register'].includes(tabId)) {
    tabId = 'dashboard';
  }

  document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.mobile-nav-item').forEach(el => {
    el.classList.toggle('active', el.getAttribute('data-tab') === tabId);
  });

  const targetTab = document.getElementById(`tab-${tabId}`);
  if (targetTab) targetTab.classList.add('active');

  const activeBtn = document.getElementById(`tab-nav-${tabId}`) || Array.from(document.querySelectorAll('.tab-btn'))
    .find(b => b.getAttribute('onclick') && b.getAttribute('onclick').includes(tabId));
  if (activeBtn) activeBtn.classList.add('active');

  if (tabId === 'dashboard') {
    if (map) setTimeout(() => map.invalidateSize(), 200);
  }
  if (tabId === 'scanner') {
    if (typeof window.startScanner === 'function') window.startScanner();
  } else {
    if (typeof window.stopScanner === 'function') window.stopScanner();
  }
  if (tabId === 'register') {
    setTimeout(() => {
      if (typeof window.initRegisterMap === 'function') window.initRegisterMap();
      if (typeof window.autoSuggestRegisterId === 'function') window.autoSuggestRegisterId();
    }, 150);
  }
  if (tabId === 'assets') {
    if (typeof window.renderAssetListTable === 'function') window.renderAssetListTable();
  }
  if (tabId === 'history') {
    if (typeof renderHistoryTable === 'function') renderHistoryTable();
  }
  if (tabId === 'report') {
    if (typeof window.autoLoadExecutiveFullReport === 'function') {
      window.autoLoadExecutiveFullReport();
    }
  }
  if (tabId === 'admin') {
    if (typeof window.renderAdminUserList === 'function') {
      window.renderAdminUserList();
    }
  }
};

// ==========================================
// ฟังก์ชันคัดกรองข้อมูลอุปกรณ์ที่ซ้ำซ้อน และปรับปรุงชื่อประเภทให้อยู่ในมาตรฐานเดียวกัน
function deduplicateAssets(list) {
  if (!Array.isArray(list)) return [];
  const map = new Map();
  for (const rawItem of list) {
    const item = normalizeAssetRecord(rawItem);
    if (!item || !item.assetId) continue;
    const key = item.assetId.trim().toUpperCase();
    if (!map.has(key)) {
      map.set(key, item);
    } else {
      // หากพบซ้ำ ให้เลือกล่าสุดหรือที่มีข้อมูลสมบูรณ์กว่า
      const existing = map.get(key);
      const chosen = (item.lastChecked && (!existing.lastChecked || item.lastChecked > existing.lastChecked)) ? item : existing;
      map.set(key, chosen);
    }
  }
  return Array.from(map.values());
}

// 2. จัดการข้อมูลอุปกรณ์ (Assets Initialization)
// ==========================================
export async function initAssets() {
  const localSaved = storageService.get('pyh_assets_data');
  if (localSaved) {
    try {
      const parsed = typeof localSaved === 'string' ? JSON.parse(localSaved) : localSaved;
      if (Array.isArray(parsed)) {
        assetsList = deduplicateAssets(parsed);
        storageService.set('pyh_assets_data', assetsList);
      }
    } catch (e) {
      console.warn("Failed to parse local assets", e);
    }
  }

  // หากไม่มีข้อมูลและยังไม่เคยเริ่มระบบ ให้โหลดจาก initial_assets.json เป็นค่าเริ่มต้นครั้งแรก
  const hasInitialized = storageService.get('pyh_has_initialized');
  if (!hasInitialized && (!assetsList || assetsList.length === 0)) {
    try {
      const resp = await fetch('initial_assets.json');
      const data = await resp.json();
      assetsList = deduplicateAssets(data.assets || []);
      storageService.set('pyh_assets_data', assetsList);
      storageService.set('pyh_has_initialized', 'true');
    } catch (e) {
      console.error("Could not load initial_assets.json", e);
    }
  } else if (!hasInitialized && assetsList && assetsList.length > 0) {
    storageService.set('pyh_has_initialized', 'true');
  }

  // โหลดประวัติการตรวจที่มีในเครื่อง
  const localLogs = storageService.get('pyh_inspection_logs');
  if (localLogs) {
    try {
      inspectionLogs = JSON.parse(localLogs);
    } catch (e) { }
  }

  // หากเปิดใช้ Firebase จริง ให้ซิงก์จาก Firestore
  if (isFirebaseReady() && db) {
    try {
      const q = collection(db, "assets");
      onSnapshot(q, (snapshot) => {
        if (!snapshot.empty) {
          const rawAssets = [];
          snapshot.forEach(d => {
            const data = d.data();
            const originalType = data.type || '';
            const normalizedType = cleanAssetType(originalType);
            // หากใน Firestore ยังเป็นประเภทรูปแบบเก่า ให้อัปเดตเป็นชื่อทางการใหม่เฉพาะเมื่อมีล็อกอินมีสิทธิ์เขียน
            const canWrite = auth && auth.currentUser && (currentUserRole === 'admin' || currentUserRole === 'inspector');
            if (canWrite && originalType !== normalizedType && d.id) {
              updateDoc(doc(db, "assets", d.id), { type: normalizedType }).catch(() => {});
            }
            rawAssets.push({ firestoreId: d.id, ...data, type: normalizedType });
          });
          assetsList = deduplicateAssets(rawAssets);
          storageService.set('pyh_assets_data', assetsList);
        } else {
          // หากบน Cloud ว่างเปล่า (ถูกลบออกหมดแล้ว) ให้เคลียร์ข้อมูลในเครื่องด้วย
          assetsList = [];
          storageService.set('pyh_assets_data', []);
        }
        updateDashboardUI();
        renderMapPins();
        if (typeof renderAssetListTable === 'function') renderAssetListTable();
        if (typeof autoSuggestRegisterId === 'function') autoSuggestRegisterId();
      });

      const qLogs = query(collection(db, "inspection_logs"), orderBy("timestamp", "desc"));
      onSnapshot(qLogs, (snapshot) => {
        inspectionLogs = [];
        snapshot.forEach(d => inspectionLogs.push({ id: d.id, ...d.data() }));
        renderHistoryTable();
      });

      // ซิงก์สถานะตราประทับและคำสั่งการดิจิทัล (Digital Signatures) ทั้ง 3 ฝ่ายจาก Firestore แบบ Realtime
      const certDocRef = doc(db, "system_state", "report_certifications");
      onSnapshot(certDocRef, (docSnap) => {
        if (docSnap.exists()) {
          const cloudCert = docSnap.data();
          if (cloudCert.tech_cert) {
            storageService.set('pyh_tech_certification', cloudCert.tech_cert);
          } else if (cloudCert.tech_cert === null) {
            storageService.remove('pyh_tech_certification');
          }

          if (cloudCert.chef_cert) {
            storageService.set('pyh_chef_certification', cloudCert.chef_cert);
          } else if (cloudCert.chef_cert === null) {
            storageService.remove('pyh_chef_certification');
          }

          if (cloudCert.exec_cert) {
            storageService.set('pyh_exec_certification', cloudCert.exec_cert);
          } else if (cloudCert.exec_cert === null) {
            storageService.remove('pyh_exec_certification');
          }

          if (cloudCert.exec_decision) {
            storageService.set('pyh_executive_decision', cloudCert.exec_decision);
          } else if (cloudCert.exec_decision === null) {
            storageService.remove('pyh_executive_decision');
          }

          // อัปเดต UI ที่แสดงผลทันทีทุกเครื่องที่เปิดอยู่
          if (typeof window.renderTechCertificationUI === 'function') window.renderTechCertificationUI();
          if (typeof window.renderChefCertificationUI === 'function') window.renderChefCertificationUI();
          if (typeof window.renderExecutiveCertificationUI === 'function') window.renderExecutiveCertificationUI();
          // อัปเดตมุมมอง decision ในหน้าจอรายงาน (ถ้าเปิดอยู่) โดยไม่ sync ซ้ำ
          if (cloudCert.exec_decision && cloudCert.exec_decision.decision) {
            const dec = cloudCert.exec_decision.decision;
            const isAck = (dec === 'acknowledge');
            const radAck = document.getElementById('rad-appr-ack');
            const radRepair = document.getElementById('rad-appr-repair');
            if (radAck) radAck.checked = isAck;
            if (radRepair) radRepair.checked = !isAck;
            const printAck = document.getElementById('print-appr-ack');
            const printRepair = document.getElementById('print-appr-repair');
            if (printAck) printAck.innerHTML = isAck ? '<b>[ ✓ ] รับทราบ</b>' : '[ &nbsp; ] รับทราบ';
            if (printRepair) printRepair.innerHTML = !isAck ? '<b>[ ✓ ] อนุมัติซ่อมแซม</b>' : '[ &nbsp; ] อนุมัติซ่อมแซม';
            const screenAck = document.getElementById('screen-view-ack');
            const screenRepair = document.getElementById('screen-view-repair');
            if (screenAck) screenAck.innerHTML = isAck ? '<b style="color:#0284c7;">[ ✓ ] รับทราบ</b>' : '[ &nbsp; ] รับทราบ';
            if (screenRepair) screenRepair.innerHTML = !isAck ? '<b style="color:#059669;">[ ✓ ] อนุมัติซ่อมแซม</b>' : '[ &nbsp; ] อนุมัติซ่อมแซม';
          }
        }
      });
    } catch (e) {
      console.warn("Firebase sync error, using local fallback", e);
    }
  }

  updateDashboardUI();
  renderHistoryTable();
  initMap();
  if (typeof window.autoSuggestRegisterId === 'function') {
    window.autoSuggestRegisterId();
  }

  // ตรวจสอบ URL พารามิเตอร์ ?scan= เพื่อเปิดแบบฟอร์มตรวจเช็กอุปกรณ์อัตโนมัติ (เช่น จาก LINE / Google Lens)
  checkUrlScanParam();
}

// ฟังก์ชันตรวจสอบ ?scan= จาก URL และเปิดหน้าตรวจเช็กอัตโนมัติ
let _hasCheckedUrlScan = false;
function checkUrlScanParam() {
  if (_hasCheckedUrlScan) return;
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const rawScan = urlParams.get('scan') || urlParams.get('id') || urlParams.get('assetId');
    if (!rawScan) return;

    const targetId = extractAssetIdFromScan(rawScan);
    if (!targetId) return;

    _hasCheckedUrlScan = true;
    setTimeout(() => {
      window.handleScanned(targetId);
    }, 300);
  } catch (e) {
    console.warn("checkUrlScanParam error:", e);
  }
}

// อัปเดตข้อมูลสรุป Dashboard & KPIs
export function updateDashboardUI() {
  const activeAssets = assetsList.filter(isAssetActive);
  const total = activeAssets.length;
  const ready = activeAssets.filter(a => a.status === 'READY').length;
  const repairing = activeAssets.filter(a => a.status === 'REPAIRING').length;
  const issue = activeAssets.filter(a => a.status === 'ISSUE').length;
  const checkedThisMonth = activeAssets.filter(a => a.lastChecked).length;
  const coverageRate = total > 0 ? Math.round((checkedThisMonth / total) * 100) : 0;

  const totalEl = document.getElementById('total-count');
  const readyEl = document.getElementById('ready-count');
  const repairEl = document.getElementById('repair-count');
  const issueEl = document.getElementById('issue-count');
  const rateEl = document.getElementById('coverage-rate');

  if (totalEl) totalEl.innerText = total;
  if (readyEl) readyEl.innerText = ready;
  if (repairEl) repairEl.innerText = repairing;
  if (issueEl) issueEl.innerText = issue;
  if (rateEl) rateEl.innerText = `${coverageRate}%`;

  const totalSub = document.getElementById('total-subtext');
  const readySub = document.getElementById('ready-subtext');
  const repairSub = document.getElementById('repair-subtext');
  const issueSub = document.getElementById('issue-subtext');
  const rateSub = document.getElementById('coverage-subtext');

  if (totalSub) totalSub.innerText = `${total} จุดทั่ว รพ.`;
  if (readySub) {
    const readyPct = total > 0 ? Math.round((ready / total) * 100) : 0;
    readySub.innerText = `คิดเป็น ${readyPct}% ของทั้งหมด`;
  }
  if (repairSub) {
    repairSub.innerText = repairing > 0 ? `⚡ อยู่ระหว่างดำเนินการ ${repairing} จุด` : 'ไม่มีอุปกรณ์ค้างซ่อม';
  }
  if (issueSub) {
    issueSub.innerText = issue > 0 ? `⚠️ ต้องรีบแก้ไข ${issue} จุด` : '✨ ไม่มีจุดชำรุด';
  }
  if (rateSub) {
    rateSub.innerText = `ตรวจแล้ว ${checkedThisMonth}/${total} จุด`;
  }
}

// ==========================================
// 3. แผนที่ Leaflet (Campus + 6 Floor Plans)
// ==========================================

// Map Controller ถูกแยกไปที่ ./js/map-controller.js แล้ว
initMapController({
  getAssetsList: () => assetsList,
  setAssetsList: (val) => { assetsList = val; },
  getCurrentUserRole: () => getVerifiedRole(),
  getCurrentOfficer: () => currentOfficer,
  isFirebaseReady,
  db,
  doc,
  setDoc,
  updateDoc,
  serverTimestamp,
  deduplicateAssets,
  requireLogin,
  updateDashboardUI,
  renderDashboardAssetChips,
  renderTechRoutingList
});

export { initMap, renderMapPins };
window.selectBuildingFloor = selectBuildingFloor;
window.changeMapLevel = changeMapLevel;
window.startRelocatePin = startRelocatePin;
window.cancelRelocatePin = cancelRelocatePin;
window.startAddAssetOnDashboard = startAddAssetOnDashboard;
window.cancelAddAssetOnDashboard = cancelAddAssetOnDashboard;
window.openQuickAddModal = openQuickAddModal;
window.closeQuickAddModal = closeQuickAddModal;
window.getNextAssetId = getNextAssetId;
window.autoSuggestQuickAddId = autoSuggestQuickAddId;
window.autoSuggestRegisterId = autoSuggestRegisterId;
window.submitQuickAddAsset = submitQuickAddAsset;

let _currentDashboardView = 'map'; // 'map' | 'list'

window.switchMapViewMode = function (mode) {
  _currentDashboardView = mode;
  const btnMap = document.getElementById('btn-view-map');
  const btnList = document.getElementById('btn-view-list');
  const mapEl = document.getElementById('floor-map');
  const hintEl = document.getElementById('map-legend-hint');
  const chipsEl = document.getElementById('dashboard-asset-quicklist-container');
  const listEl = document.getElementById('tech-routing-list');

  if (mode === 'list') {
    if (btnMap) { btnMap.style.background = 'transparent'; btnMap.style.color = '#475569'; }
    if (btnList) { btnList.style.background = '#00695c'; btnList.style.color = '#fff'; }
    if (mapEl) mapEl.style.display = 'none';
    if (hintEl) hintEl.style.display = 'none';
    if (chipsEl) chipsEl.style.display = 'none';
    if (listEl) {
      listEl.style.display = 'block';
      renderTechRoutingList();
    }
  } else {
    if (btnMap) { btnMap.style.background = '#00695c'; btnMap.style.color = '#fff'; }
    if (btnList) { btnList.style.background = 'transparent'; btnList.style.color = '#475569'; }
    if (mapEl) {
      mapEl.style.display = 'block';
      if (map) map.invalidateSize();
    }
    if (hintEl) hintEl.style.display = 'block';
    if (chipsEl) chipsEl.style.display = 'block';
    if (listEl) listEl.style.display = 'none';
  }
};

function renderTechRoutingList() {
  const listEl = document.getElementById('tech-routing-list');
  if (!listEl) return;

  const currentAssets = currentMapMode === 'campus'
    ? assetsList.filter(a => isAssetActive(a) && a.campusCoord)
    : assetsList.filter(a => isAssetActive(a) && a.buildingId === currentMapMode);

  if (currentAssets.length === 0) {
    listEl.innerHTML = `
      <div style="text-align:center; padding:32px; color:#94a3b8; font-size:0.9rem; background:#f8fafc; border-radius:10px; border:1px dashed #cbd5e1;">
        📭 ยังไม่มีจุดตรวจเช็กที่บันทึกพิกัดในโซนนี้
      </div>`;
    return;
  }

  const bldgName = floorConfigs[currentMapMode]?.name || 'ภาพรวมโรงพยาบาล';
  let html = `
    <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:12px 14px; margin-bottom:12px; display:flex; justify-content:space-between; align-items:center;">
      <div style="font-size:0.86rem; font-weight:700; color:#0f766e;">
        📋 เส้นทางเดินตรวจแนะนำ: ${bldgName} (${currentAssets.length} จุด)
      </div>
      <div style="font-size:0.75rem; color:#64748b;">
        เรียงลำดับจากจุดใกล้เคียง
      </div>
    </div>
    <div style="display:flex; flex-direction:column; gap:8px;">
  `;

  currentAssets.forEach((item, idx) => {
    const isReady = item.status === 'READY';
    const statusBadge = isReady 
      ? '<span style="background:#dcfce7; color:#15803d; border:1px solid #86efac; font-size:0.72rem; font-weight:700; padding:2px 8px; border-radius:12px;">✅ ปกติ</span>'
      : '<span style="background:#fee2e2; color:#b91c1c; border:1px solid #fca5a5; font-size:0.72rem; font-weight:700; padding:2px 8px; border-radius:12px;">⚠️ ชำรุด/รอตรวจ</span>';
    
    const lastCheckedStr = item.lastChecked 
      ? new Date(item.lastChecked).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })
      : 'ยังไม่เคยตรวจ';

    html += `
      <div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:10px 14px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; box-shadow:0 1px 3px rgba(0,0,0,0.03);">
        <div style="display:flex; align-items:center; gap:10px;">
          <span style="background:#0f766e; color:#fff; font-size:0.78rem; font-weight:800; padding:3px 8px; border-radius:6px; min-width:24px; text-align:center;">
            #${idx + 1}
          </span>
          <div>
            <div style="font-size:0.9rem; font-weight:700; color:#0f172a; display:flex; align-items:center; gap:6px;">
              ${item.assetId} ${statusBadge}
            </div>
            <div style="font-size:0.78rem; color:#475569; margin-top:2px;">
              ${item.type || ''} • 📍 ${item.location || '-'}
            </div>
            <div style="font-size:0.72rem; color:#94a3b8; margin-top:1px;">
              ตรวจล่าสุด: ${lastCheckedStr} ${item.lastInspector ? 'โดย ' + item.lastInspector : ''}
            </div>
          </div>
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          <button type="button" class="btn-sm" onclick="showAssetHistoryModal('${item.assetId}')"
            style="background:#f1f5f9; color:#334155; border:1px solid #cbd5e1; border-radius:6px; padding:5px 10px; font-size:0.78rem; cursor:pointer;">
            📜 ดูประวัติ
          </button>
          <button type="button" class="btn-sm" onclick="openInspectionForm('${item.assetId}')"
            style="background:#00695c; color:#fff; border:none; border-radius:6px; padding:5px 12px; font-size:0.78rem; font-weight:700; cursor:pointer;">
            📝 ตรวจเช็ก
          </button>
        </div>
      </div>
    `;
  });

  html += '</div>';
  listEl.innerHTML = html;
}

// ฟังก์ชันแสดงการ์ดลำดับอุปกรณ์ประจำโซน/อาคารปัจจุบัน
function renderDashboardAssetChips() {
  const chipsContainer = document.getElementById('dashboard-asset-chips');
  const countEl = document.getElementById('dashboard-zone-count');
  if (!chipsContainer) return;

  const currentAssets = currentMapMode === 'campus'
    ? assetsList.filter(a => isAssetActive(a) && a.campusCoord)
    : assetsList.filter(a => isAssetActive(a) && a.buildingId === currentMapMode);

  if (countEl) countEl.innerText = currentAssets.length;
  chipsContainer.innerHTML = '';

  if (currentAssets.length === 0) {
    chipsContainer.innerHTML = '<span style="font-size:0.82rem; color:#94a3b8;">ยังไม่มีอุปกรณ์ที่ระบุพิกัดในอาคารนี้</span>';
    return;
  }

  currentAssets.forEach((item, idx) => {
    const isReady = item.status === 'READY';
    const chip = document.createElement('div');
    chip.style.cssText = `
      display: inline-flex; align-items: center; gap: 6px;
      padding: 6px 10px; border-radius: 6px; font-size: 0.8rem;
      background: ${isReady ? '#f0fdf4' : '#fef2f2'};
      border: 1px solid ${isReady ? '#bbf7d0' : '#fecaca'};
      color: #1e293b; cursor: pointer; transition: all 0.2s;
    `;
    chip.title = `คลิกเพื่อซูมดู [${item.assetId}] ${item.location || ''}`;
    chip.innerHTML = `
      <span style="background:${isReady ? '#16a34a' : '#dc2626'}; color:white; font-size:0.7rem; font-weight:700; padding:1px 6px; border-radius:4px;">#${idx + 1}</span>
      <b>${item.assetId}</b>
      <span style="color:#64748b; font-size:0.75rem;">(${item.location || '-'})</span>
    `;

    chip.onmouseenter = () => chip.style.transform = 'translateY(-2px)';
    chip.onmouseleave = () => chip.style.transform = 'translateY(0)';
    chip.onclick = () => {
      // ซูมและเปิด popup ของหมุดตัวนี้
      const marker = markers[idx];
      if (marker && map) {
        if (currentMapMode === 'campus' && item.campusCoord) {
          map.setView([item.campusCoord.lat, item.campusCoord.lng], 19);
        } else if (item.floorCoord) {
          map.setView(item.floorCoord, 1);
        }
        marker.openPopup();
      }
    };
    chipsContainer.appendChild(chip);
  });
}

window.locateUserGPS = function () {
  if (currentMapMode !== 'campus') {
    alert("ระบบ GPS ระบุพิกัดดาวเทียมจะใช้งานในมุมมอง 'ภาพรวมโรงพยาบาล'");
    document.getElementById('map-mode-select').value = 'campus';
    changeMapLevel();
  }
  map.locate({ setView: true, maxZoom: 19 });
};

// ==========================================
// 4. สแกน QR Code (Html5Qrcode)
// ==========================================
window.startScanner = async function () {
  const qrBox = document.getElementById("qr-reader");
  if (!qrBox) return;

  if (!html5QrCode) {
    html5QrCode = new Html5Qrcode("qr-reader");
  }

  // ตรวจสอบว่าเครื่องมีกล้องหรือไม่ก่อนเรียก start เพื่อไม่ให้เกิด error unhandled
  try {
    const devices = await Html5Qrcode.getCameras();
    if (!devices || devices.length === 0) {
      showNoCameraUI();
      return;
    }

    // มีกล้อง — เริ่มการสแกน
    await html5QrCode.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 250, height: 250 } },
      (decodedText) => {
        stopScanner();
        handleScanned(decodedText.trim());
      },
      () => { }
    );
  } catch (err) {
    const isNotFound = err && (
      err.name === 'NotFoundError' ||
      err.name === 'NotAllowedError' ||
      err.name === 'DevicesNotFoundError' ||
      String(err).includes('not found') ||
      String(err).includes('Requested device')
    );
    if (isNotFound) {
      showNoCameraUI();
    } else {
      console.warn('Scanner warning:', err);
    }
  }
};

function showNoCameraUI() {
  const qrBox = document.getElementById('qr-reader');
  if (qrBox) {
    qrBox.innerHTML = `
      <div style="padding:28px 16px; text-align:center; color:#64748b; background:rgba(255,255,255,0.7); border-radius:14px; border:2px dashed #cbd5e1;">
        <div style="font-size:2.8rem; margin-bottom:6px;">📵</div>
        <b style="color:#1e293b; font-size:1rem;">ไม่พบอุปกรณ์กล้องบนเครื่องนี้</b><br>
        <span style="font-size:0.86rem; color:#64748b; display:inline-block; margin-top:4px;">
          ระบบกำลังเปิดใช้งานบนคอมพิวเตอร์ที่ไม่มีเว็บแคม หรือยังไม่อนุญาตสิทธิ์การเข้าถึงกล้อง
        </span><br>
        <div style="margin-top:12px; font-size:0.84rem; color:#00695c; font-weight:600;">
          👉 คุณสามารถพิมพ์รหัสอุปกรณ์ในช่องด้านล่างเพื่อเปิดตรวจเช็กได้ทันที
        </div>
      </div>`;
  }
}

window.submitManualScanId = function () {
  const input = document.getElementById('manual-scan-asset-id');
  if (!input) return;
  const assetId = input.value.trim();
  if (!assetId) {
    alert("กรุณากรอกรหัสอุปกรณ์");
    return;
  }
  handleScanned(assetId);
};

const DEFAULT_INSPECTION_GUIDE = {
  feSteps: [
    "<b>ตรวจสอบสภาพภายนอก:</b> ตัวถังต้องไม่บุบ ไม่ผุกร่อน ไม่เป็นสนิม คันบีบและด้ามจับมั่นคง",
    "<b>ตรวจสอบสลักล็อก & ซีลรัด:</b> สลักนิรภัย (Pull Pin) และซีลล็อกพลาสติกต้องอยู่ในสภาพสมบูรณ์ ไม่หลุดหาย",
    "<b>ตรวจสอบสายฉีด & หัวฉีด:</b> สายยางไม่แตกกรอบ ไม่ฉีกขาด และไม่มีเศษขยะหรือแมลงอุดตันในปากกระบอกฉีด",
    "<b>ตรวจเกจวัดแรงดัน:</b> เข็มวัดแรงดันต้องชี้อยู่ใน <b>\"แถบสีเขียว\" (ปกติ)</b> หากตกแถบแดงแสดงว่าแรงดันรั่วซึม",
    "<b>ตรวจพื้นที่การติดตั้ง:</b> ไม่มีสิ่งของตั้งวางกีดขวาง ต้องสามารถเข้าถึงและหยิบใช้งานได้ทันทีใน 5 วินาที"
  ],
  emSteps: [
    "<b>ตรวจสอบตัวเครื่อง & แหล่งจ่ายไฟ:</b> โครงสร้างโคมไฟไม่แตกร้าว เสียบปลั๊กแน่นหนา สายไฟไม่มีรอยหนูกัดแทะ",
    "<b>ตรวจสอบไฟแสดงผล (AC / On):</b> หลอดไฟสัญญาณสีเขียว/แดง (AC Indicator) ต้องติดสว่าง บ่งบอกว่ามีกระแสไฟเข้าชาร์จแบตเตอรี่",
    "<b>ทดสอบระบบสำรองไฟ (Push to Test):</b> กดปุ่ม <b>\"TEST\"</b> ค้างไว้ประมาณ 5-10 วินาที เพื่อจำลองสถานการณ์ไฟดับ",
    "<b>ประเมินความสว่าง:</b> หลอดไฟ LED ต้อง <b>ติดสว่างพร้อมกันทั้ง 2 ดวง</b> แสงไฟไม่กะพริบหรือริบหรี่",
    "<b>ปรับทิศทางโคมไฟ:</b> ปรับหน้าโคมให้ส่องสว่างไปยังเส้นทางหนีไฟ ป้ายทางออก หรือโถงบันไดหนีไฟอย่างชัดเจน"
  ],
  updatedAt: new Date().toISOString()
};

function getStoredInspectionGuide() {
  try {
    const raw = storageService.get('pyh_inspection_guide');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.feSteps && parsed.emSteps) return parsed;
    }
  } catch (e) { }
  return DEFAULT_INSPECTION_GUIDE;
}

window.renderInspectionGuideUI = function () {
  const container = document.getElementById('inspection-guide-content');
  if (!container) return;

  const guide = getStoredInspectionGuide();
  const feHtml = guide.feSteps.map(step => `<li>${step}</li>`).join('');
  const emHtml = guide.emSteps.map(step => `<li>${step}</li>`).join('');

  container.innerHTML = `
    <!-- 1. ขั้นตอนตรวจถังดับเพลิง -->
    <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:10px; padding:12px 14px; box-shadow:0 1px 4px rgba(0,0,0,0.02);">
      <div style="font-weight:700; color:#b91c1c; font-size:0.92rem; margin-bottom:8px; display:flex; align-items:center; gap:6px;">
        <span>🧯 ขั้นตอนการตรวจถังดับเพลิง (Fire Extinguisher)</span>
      </div>
      <ol style="margin:0; padding-left:20px; font-size:0.84rem; color:#334155; line-height:1.65;">
        ${feHtml}
      </ol>
    </div>

    <!-- 2. ขั้นตอนตรวจโคมไฟฉุกเฉิน -->
    <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:10px; padding:12px 14px; box-shadow:0 1px 4px rgba(0,0,0,0.02);">
      <div style="font-weight:700; color:#0284c7; font-size:0.92rem; margin-bottom:8px; display:flex; align-items:center; gap:6px;">
        <span>💡 ขั้นตอนการตรวจไฟฉุกเฉิน (Emergency Light)</span>
      </div>
      <ol style="margin:0; padding-left:20px; font-size:0.84rem; color:#334155; line-height:1.65;">
        ${emHtml}
      </ol>
    </div>
  `;
};

window.openEditGuideModal = function () {
  if (!requireLogin('แก้ไขคู่มือขั้นตอนการตรวจ')) return;
  const guide = getStoredInspectionGuide();
  const feArea = document.getElementById('edit-guide-fe');
  const emArea = document.getElementById('edit-guide-em');
  const modal = document.getElementById('edit-guide-modal');

  // แปลง array กลับเป็น text ทีละบรรทัด (ตัด tag HTML หยาบๆ ให้แก้ไขง่าย)
  if (feArea) {
    feArea.value = guide.feSteps.map(s => s.replace(/<[^>]*>/g, '')).join('\n');
  }
  if (emArea) {
    emArea.value = guide.emSteps.map(s => s.replace(/<[^>]*>/g, '')).join('\n');
  }
  if (modal) modal.style.display = 'flex';
};

window.closeEditGuideModal = function () {
  const modal = document.getElementById('edit-guide-modal');
  if (modal) modal.style.display = 'none';
};

window.submitEditGuide = async function () {
  if (!requireLogin('แก้ไขคู่มือขั้นตอนการตรวจ')) return;
  const feArea = document.getElementById('edit-guide-fe');
  const emArea = document.getElementById('edit-guide-em');
  const submitBtn = document.getElementById('edit-guide-submit-btn');

  const feLines = (feArea ? feArea.value : '').split('\n').map(l => l.trim()).filter(l => l.length > 0);
  const emLines = (emArea ? emArea.value : '').split('\n').map(l => l.trim()).filter(l => l.length > 0);

  if (feLines.length === 0 || emLines.length === 0) {
    alert("กรุณาระบุขั้นตอนการตรวจอย่างน้อยประเภทละ 1 ข้อ");
    return;
  }

  // แปลงข้อความให้มีตัวหนาในคำแรก (ก่อนเครื่องหมายโคลอน :)
  const formatStep = (line) => {
    if (line.includes(':')) {
      const parts = line.split(':');
      return `<b>${parts[0].trim()}:</b> ${parts.slice(1).join(':').trim()}`;
    }
    return line;
  };

  const newGuide = {
    feSteps: feLines.map(formatStep),
    emSteps: emLines.map(formatStep),
    updatedAt: new Date().toISOString(),
    updatedBy: currentOfficer || 'เจ้าหน้าที่'
  };

  try {
    if (submitBtn) {
      submitBtn.innerText = "กำลังบันทึก...";
      submitBtn.disabled = true;
    }

    storageService.set('pyh_inspection_guide', newGuide);

    // ซิงก์ขึ้น Firestore (ถ้าพร้อมใช้งาน)
    if (isFirebaseReady() && db) {
      try {
        await setDoc(doc(db, "system_configs", "inspection_guide"), {
          ...newGuide,
          timestamp: serverTimestamp()
        });
      } catch (cloudErr) {
        console.warn("Firestore sync guide warning:", cloudErr);
      }
    }

    renderInspectionGuideUI();
    closeEditGuideModal();
    alert("✅ บันทึกและอัปเดตคู่มือขั้นตอนวิธีการตรวจเช็กเรียบร้อยแล้ว");

  } catch (err) {
    alert("เกิดข้อผิดพลาดในการบันทึก: " + err.message);
  } finally {
    if (submitBtn) {
      submitBtn.innerText = "💾 บันทึกคู่มือ";
      submitBtn.disabled = false;
    }
  }
};

window.resetGuideToDefault = function () {
  if (!confirm("ต้องการรีเซ็ตขั้นตอนและคู่มือตรวจเช็กกลับเป็นค่าเริ่มต้นใช่หรือไม่?")) return;
  const feArea = document.getElementById('edit-guide-fe');
  const emArea = document.getElementById('edit-guide-em');
  if (feArea) {
    feArea.value = DEFAULT_INSPECTION_GUIDE.feSteps.map(s => s.replace(/<[^>]*>/g, '')).join('\n');
  }
  if (emArea) {
    emArea.value = DEFAULT_INSPECTION_GUIDE.emSteps.map(s => s.replace(/<[^>]*>/g, '')).join('\n');
  }
};

window.toggleInspectionGuide = function () {
  const content = document.getElementById('inspection-guide-content');
  const txt = document.getElementById('guide-toggle-text');
  const icon = document.getElementById('guide-toggle-icon');
  if (!content) return;

  if (content.style.display === 'none') {
    content.style.display = 'grid';
    if (txt) txt.innerText = 'ซ่อนคู่มือ';
    if (icon) icon.innerText = '▲';
  } else {
    content.style.display = 'none';
    if (txt) txt.innerText = 'แสดงขั้นตอนวิธีตรวจ';
    if (icon) icon.innerText = '▼';
  }
};

window.stopScanner = function () {
  if (html5QrCode && html5QrCode.isScanning) {
    html5QrCode.stop().then(() => html5QrCode.clear()).catch(() => { });
  }
};

// ==========================================
// 5. จัดการแบบฟอร์มตรวจสอบ (Dynamic Checklist)
// ==========================================
// เปิดหน้าแบบฟอร์มตรวจเช็ก (สำหรับเจ้าหน้าที่ที่ผ่านการ Login แล้ว)
window.openInspectionForm = function (assetId) {
  if (!requireLogin('บันทึกผลการตรวจ')) return;
  const asset = assetsList.find(a => a.assetId && a.assetId.toLowerCase() === assetId.toLowerCase());
  if (!asset) {
    alert(`ไม่พบอุปกรณ์รหัส "${assetId}" ในระบบ กรุณาตรวจสอบหรือลงทะเบียนใหม่`);
    return;
  }
  if (!isAssetActive(asset)) {
    alert(`⚠️ อุปกรณ์รหัส "${asset.assetId}" อยู่ในสถานะยกเลิกใช้งาน (Decommissioned)\nกรุณาให้ผู้ดูแลระบบกู้คืนอุปกรณ์ก่อนบันทึกผลการตรวจ`);
    return;
  }

  switchTab('scanner');

  document.getElementById('inspect-id').value = asset.assetId;
  document.getElementById('inspect-title').innerText = `ตรวจเช็ก: ${asset.assetId}`;
  document.getElementById('inspect-desc').innerText = `ประเภท: ${asset.type} | ตำแหน่ง: ${asset.building} - ${asset.location}`;

  // เติมชื่อและตำแหน่งช่างผู้ตรวจเช็กอัตโนมัติ (สามารถแก้ไขได้)
  const nameInput = document.getElementById('inspect-inspector-name');
  const roleInput = document.getElementById('inspect-inspector-role');
  if (nameInput && roleInput) {
    if (!nameInput.value) {
      const savedOfficer = currentOfficer || localStorage.getItem('hospital_safety_officer_name') || '';
      nameInput.value = getCleanName(savedOfficer);
      roleInput.value = (currentUserRole === 'admin' ? 'ผู้ดูแลระบบ (Admin)' : 'ช่างเทคนิคผู้ตรวจเช็ก');
    }
  }

  // เรนเดอร์ฟอร์มตรวจเช็กตามประเภทอุปกรณ์แบบ Dynamic Checklist
  renderDynamicChecklist(asset, 'dynamic-checklist-container');

  document.getElementById('inspection-form-card').classList.remove('hidden');
  document.getElementById('inspection-form-card').scrollIntoView({ behavior: 'smooth' });
};

// จุดรับผลการสแกน (ฉลาดแยกแยะ: ถ้า Login อยู่แล้ว -> เปิดฟอร์มตรวจทันที, ถ้าเป็น Guest/คนนอก -> แสดงหน้ารายงานประวัติก่อน)
window.handleScanned = function (rawInput) {
  if (!rawInput) return;
  const assetId = extractAssetIdFromScan(rawInput);
  const asset = assetsList.find(a => a.assetId && a.assetId.toLowerCase() === assetId.toLowerCase());
  if (!asset) {
    alert(`ไม่พบอุปกรณ์รหัส "${assetId}" ในระบบ กรุณาตรวจสอบหรือลงทะเบียนใหม่`);
    return;
  }

  const session = getSession();
  const isLoggedIn = (session && session.officer && currentUserRole !== 'guest');

  if (isLoggedIn && isAssetActive(asset)) {
    // เจ้าหน้าที่เข้าสู่ระบบแล้วและอุปกรณ์ยังใช้งานอยู่ -> เปิดหน้าบันทึกตรวจเช็กทันที
    window.openInspectionForm(assetId);
  } else {
    // คนนอก / ยังไม่ล็อกอิน -> แสดงการ์ดข้อมูลประวัติและการรับรองก่อน พร้อมปุ่มกดเข้าตรวจเช็ก
    window.showAssetHistoryModal(asset.assetId);
  }
};

// บันทึกผลการตรวจเช็ก (รองรับทั้ง Offline Queue และ Online Cloud Firestore)
const inspectForm = document.getElementById('inspection-form');
if (inspectForm) {
  inspectForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireLogin('บันทึกผลการตรวจเช็ก')) return;
    const btn = document.getElementById('btn-save-inspect');
    btn.innerText = "กำลังบันทึกข้อมูล...";
    btn.disabled = true;

    try {
      const assetId = document.getElementById('inspect-id').value;
      const assetIndex = assetsList.findIndex(a => a.assetId === assetId);
      if (assetIndex === -1) throw new Error("ไม่พบข้อมูลอุปกรณ์");

      // รวบรวมผลการตรวจจากฟอร์ม Dynamic Checklist
      const checkResult = collectDynamicChecklistResults('dynamic-checklist-container');
      const isPass = checkResult.isPass;
      const checkDetails = checkResult.details;
      const urgency = checkResult.urgency || (isPass ? 'NORMAL' : 'MEDIUM');

      const notes = document.getElementById('inspect-notes').value || "-";
      const photoFile = document.getElementById('inspect-photo').files[0];
      let photoURL = "";

      // จัดการภาพถ่าย: บีบอัดภาพก่อนเพื่อป้องกันไฟล์ใหญ่
      let optimizedFile = null;
      if (photoFile) {
        btn.innerText = "กำลังประมวลผลรูปภาพ...";
        optimizedFile = await compressImageFile(photoFile, 1024, 0.75);

        if (navigator.onLine && isFirebaseReady() && storage) {
          try {
            btn.innerText = "กำลังอัปโหลดรูปภาพขึ้น Cloud Storage...";
            const storageRef = ref(storage, `inspections/${assetId}_${Date.now()}.jpg`);
            const uploadRes = await uploadBytes(storageRef, optimizedFile);
            photoURL = await getDownloadURL(uploadRes.ref);
          } catch (storageErr) {
            console.warn("Firebase Storage upload failed, falling back to local compressed data URL:", storageErr);
            photoURL = await readFileAsDataURL(optimizedFile);
          }
        } else {
          photoURL = await readFileAsDataURL(optimizedFile);
        }
      }

      // ดึงชื่อช่างที่กรอกจากแบบฟอร์ม
      const inspectorName = getCleanName(document.getElementById('inspect-inspector-name')?.value.trim() || 'นายสุวิทย์ พวงสมบัติ');
      const inspectorRole = document.getElementById('inspect-inspector-role')?.value.trim() || 'นายช่างเทคนิค';
      currentOfficer = inspectorName;
      saveUserSession(currentOfficer, currentUserRole);

      const now = new Date();
      const logEntry = {
        id: `LOG_${Date.now()}`,
        assetId: assetId,
        inspector: inspectorName,
        status: isPass ? "READY" : "ISSUE",
        urgency: urgency,
        details: checkDetails,
        notes: notes,
        photoURL: photoURL,
        timestampStr: now.toLocaleString('th-TH'),
        timestampISO: now.toISOString()
      };

      // 1. เพิ่มเข้า Inspection Logs ในเครื่องทันที
      inspectionLogs.unshift(logEntry);
      storageService.set('pyh_inspection_logs', inspectionLogs);

      // 2. อัปเดตสถานะใน Assets List ในเครื่องทันที
      assetsList[assetIndex].status = isPass ? "READY" : "ISSUE";
      assetsList[assetIndex].lastChecked = now.toISOString();
      assetsList[assetIndex].lastInspector = inspectorName;
      assetsList[assetIndex].lastPhoto = photoURL;
      assetsList[assetIndex].urgency = urgency;
      storageService.set('pyh_assets_data', assetsList);

      // 3. จัดการบันทึกขึ้นคลาวด์ หรือเข้าคิวออฟไลน์ (Offline-First)
      const isOnline = navigator.onLine && isFirebaseReady() && db;
      if (isOnline) {
        try {
          await addDoc(collection(db, "inspection_logs"), {
            ...logEntry,
            timestamp: serverTimestamp()
          });

          if (assetsList[assetIndex].firestoreId) {
            await updateDoc(doc(db, "assets", assetsList[assetIndex].firestoreId), {
              status: isPass ? "READY" : "ISSUE",
              lastChecked: serverTimestamp(),
              lastInspector: inspectorName,
              lastPhoto: photoURL,
              urgency: urgency
            });
          }
        } catch (cloudErr) {
          console.warn("Cloud save failed, queueing offline task:", cloudErr);
          enqueueOfflineInspection({
            logEntry,
            assetFirestoreId: assetsList[assetIndex].firestoreId,
            assetUpdate: {
              status: isPass ? "READY" : "ISSUE",
              lastCheckedISO: now.toISOString(),
              lastInspector: inspectorName,
              lastPhoto: photoURL,
              urgency: urgency
            }
          });
        }
      } else {
        // ออฟไลน์อยู่ -> บันทึกลง Offline Queue
        enqueueOfflineInspection({
          logEntry,
          assetFirestoreId: assetsList[assetIndex].firestoreId,
          assetUpdate: {
            status: isPass ? "READY" : "ISSUE",
            lastCheckedISO: now.toISOString(),
            lastInspector: inspectorName,
            lastPhoto: photoURL,
            urgency: urgency
          }
        });
      }

      const statusMsg = isPass ? "✅ บันทึกผลการตรวจเช็กเรียบร้อย อุปกรณ์พร้อมใช้งาน" : "⚠️ อุปกรณ์ชำรุด บันทึกแจ้งซ่อมเข้าสู่ระบบเรียบร้อย";
      const offlineMsg = !isOnline ? "\n(💾 บันทึกในเครื่องแบบออฟไลน์แล้ว ระบบจะซิงก์ขึ้นคลาวด์อัตโนมัติเมื่อต่อเน็ต)" : "";
      alert(statusMsg + offlineMsg);

      inspectForm.reset();
      document.getElementById('inspection-form-card').classList.add('hidden');
      updateDashboardUI();
      renderMapPins();
      renderHistoryTable();
      switchTab('dashboard');

    } catch (err) {
      alert("เกิดข้อผิดพลาดในการบันทึก: " + err.message);
    } finally {
      btn.innerText = "บันทึกผลการตรวจสอบ";
      btn.disabled = false;
    }
  });
}

// บีบอัดภาพก่อนจัดเก็บ เพื่อความรวดเร็วและป้องกัน LocalStorage / Memory ล้น
function compressImageFile(file, maxWidth = 1024, quality = 0.75) {
  return new Promise((resolve) => {
    // ถ้าไม่ใช่รูปภาพ ให้คืนกลับตามเดิม
    if (!file || !file.type.startsWith('image/')) {
      resolve(file);
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (blob) {
              const compressedFile = new File([blob], file.name.replace(/\.[^/.]+$/, "") + ".jpg", {
                type: 'image/jpeg',
                lastModified: Date.now()
              });
              resolve(compressedFile);
            } else {
              resolve(file);
            }
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => resolve(file);
      img.src = e.target.result;
    };
    reader.onerror = () => resolve(file);
    reader.readAsDataURL(file);
  });
}

function readFileAsDataURL(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.readAsDataURL(file);
  });
}

// ==========================================
// ========================================== //
// 6. ลงทะเบียนอุปกรณ์ใหม่ (แยกไปที่ js/register-controller.js)
// ========================================== //
initRegisterController({
  getAssetsList: () => assetsList,
  setAssetsList: (val) => { assetsList = val; },
  requireLogin: (act) => requireLogin(act),
  updateDashboardUI: () => updateDashboardUI(),
  renderMapPins: () => renderMapPins(),
  isFirebaseReady: () => isFirebaseReady(),
  db: db
});

// 7. ประวัติการตรวจ (Audit Trail)
// ==========================================
// 7.5 ตารางรายการอุปกรณ์ + QR Code
// ==========================================
let _qrModalAsset = null; // เก็บ asset ที่เปิด QR modal อยู่

window.renderAssetListTable = function () {
  const tbody = document.getElementById('asset-list-rows');
  if (!tbody) return;

  const keyword = (document.getElementById('asset-search')?.value || '').toLowerCase();
  const sortMode = document.getElementById('asset-sort')?.value || 'default';

  const showDecommissionedOnly = (sortMode === 'decommissioned');
  let filtered = assetsList.filter(a => {
    const active = isAssetActive(a);
    if (showDecommissionedOnly ? active : !active) return false;
    return (
      !keyword ||
      a.assetId?.toLowerCase().includes(keyword) ||
      a.type?.toLowerCase().includes(keyword) ||
      a.location?.toLowerCase().includes(keyword) ||
      a.building?.toLowerCase().includes(keyword)
    );
  });

  // เรียงลำดับ
  if (sortMode === 'issue-first') {
    filtered = [...filtered].sort((a, b) => {
      if (a.status === 'ISSUE' && b.status !== 'ISSUE') return -1;
      if (a.status !== 'ISSUE' && b.status === 'ISSUE') return 1;
      return 0;
    });
  } else if (sortMode === 'building') {
    filtered = [...filtered].sort((a, b) => (a.building || '').localeCompare(b.building || ''));
  } else if (sortMode === 'id') {
    filtered = [...filtered].sort((a, b) => (a.assetId || '').localeCompare(b.assetId || ''));
  }

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; color:#64748b; padding:20px;">ไม่พบอุปกรณ์</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((a, idx) => {
    const isDecommissioned = !isAssetActive(a);
    const statusBadge = isDecommissioned
      ? `<span class="badge" style="background:#e2e8f0; color:#475569; border:1px solid #cbd5e1;">🗄️ ยกเลิกใช้งาน</span>`
      : a.status === 'READY'
        ? `<span class="badge badge-ready">✅ พร้อมใช้</span>`
        : a.status === 'REPAIRING'
          ? `<span class="badge badge-repair">🛠️ ส่งซ่อม</span>`
          : a.status === 'ISSUE'
            ? `<span class="badge badge-issue">⚠️ แจ้งซ่อม</span>`
            : `<span style="color:#94a3b8;">-</span>`;

    // นับจำนวนครั้งที่เคยตรวจอุปกรณ์ชิ้นนี้
    const checkCount = inspectionLogs.filter(l => l.assetId?.toLowerCase() === a.assetId?.toLowerCase()).length;

    // ปุ่มส่งซ่อม / บันทึกซ่อมเสร็จ (สำหรับช่างและแอดมิน)
    let repairBtnHtml = '';
    if (!isDecommissioned && currentUserRole !== 'guest' && currentUserRole !== 'executive') {
      if (a.status === 'ISSUE') {
        repairBtnHtml = `
          <button onclick="markAssetRepairing('${a.assetId}')"
            title="กดส่งซ่อมบำรุง"
            style="background:#f59e0b; color:white; border:none; border-radius:6px;
                   padding:4px 9px; font-size:0.75rem; cursor:pointer; font-weight:600; white-space:nowrap; margin-bottom:4px;">
            🔧 ส่งซ่อม
          </button>
        `;
      } else if (a.status === 'REPAIRING') {
        repairBtnHtml = `
          <button onclick="openRepairCompleteModal('${a.assetId}')"
            title="กดบันทึกเมื่อซ่อมเสร็จสิ้น"
            style="background:#10b981; color:white; border:none; border-radius:6px;
                   padding:4px 9px; font-size:0.75rem; cursor:pointer; font-weight:600; white-space:nowrap; margin-bottom:4px;">
            ✅ ซ่อมเสร็จแล้ว
          </button>
        `;
      }
    }

    // ปุ่มแก้ไขข้อมูลอุปกรณ์ (สำหรับช่าง, ผู้ตรวจ, และแอดมิน)
    let editBtnHtml = '';
    if (!isDecommissioned && currentUserRole !== 'guest' && currentUserRole !== 'executive') {
      editBtnHtml = `
        <button onclick="openEditAssetModal('${a.assetId}')"
          title="แก้ไขข้อมูลอุปกรณ์ชิ้นนี้"
          style="background:#f0fdf4; color:#166534; border:1px solid #bbf7d0; border-radius:6px;
                 padding:4px 9px; font-size:0.75rem; cursor:pointer; font-weight:600; white-space:nowrap; transition:all 0.15s;"
          onmouseenter="this.style.background='#dcfce7'"
          onmouseleave="this.style.background='#f0fdf4'">
          ✏️ แก้ไข
        </button>
      `;
    }

    // ปุ่มยกเลิกใช้งาน / กู้คืน / ลบถาวร (เฉพาะสิทธิ์ Admin เท่านั้น)
    let deleteBtnHtml = '';
    if (currentUserRole === 'admin') {
      if (isDecommissioned) {
        deleteBtnHtml = `
          <button onclick="adminRestoreAsset('${a.assetId}')"
            title="กู้คืนอุปกรณ์กลับมาใช้งาน"
            style="background:#dcfce7; color:#15803d; border:1px solid #86efac; border-radius:6px;
                   padding:4px 8px; font-size:0.75rem; cursor:pointer; font-weight:600; white-space:nowrap;">
            ♻️ กู้คืน
          </button>
          <button onclick="adminHardDeleteAsset('${a.assetId}')"
            title="ลบถาวรออกจากฐานข้อมูล"
            style="background:#fee2e2; color:#991b1b; border:1px solid #fca5a5; border-radius:6px;
                   padding:4px 8px; font-size:0.73rem; cursor:pointer; font-weight:600; white-space:nowrap;">
            🗑️ ลบถาวร
          </button>
        `;
      } else {
        deleteBtnHtml = `<button onclick="adminDeleteAsset('${a.assetId}')"
             title="ยกเลิกใช้งานอุปกรณ์ (Soft Delete — เก็บประวัติไว้)"
             style="background:#fee2e2; color:#dc2626; border:1px solid #fca5a5; border-radius:6px;
                    padding:4px 8px; font-size:0.75rem; cursor:pointer; font-weight:600; white-space:nowrap; transition:all 0.15s;"
             onmouseenter="this.style.background='#fecaca'"
             onmouseleave="this.style.background='#fee2e2'">
             🗄️ ยกเลิกใช้งาน
           </button>`;
      }
    }

    return `<tr>
      <td style="text-align:center; color:#94a3b8; font-size:0.8rem; width:40px;">${idx + 1}</td>
      <td><b>${a.assetId}</b></td>
      <td style="font-size:0.82rem;">${a.type || '-'}</td>
      <td style="font-size:0.82rem;">${a.building || ''} ${a.location ? '— ' + a.location : ''}</td>
      <td>${statusBadge}</td>
      <td style="text-align:center;">
        <button onclick="showAssetHistoryModal('${a.assetId}')"
          style="background:#f1f5f9; color:#0f172a; border:1px solid #cbd5e1; border-radius:6px;
                 padding:4px 10px; font-size:0.8rem; cursor:pointer; font-weight:600; transition:all 0.2s;"
          onmouseenter="this.style.background='#e2e8f0'"
          onmouseleave="this.style.background='#f1f5f9'">
          📜 ดูประวัติ (${checkCount})
        </button>
      </td>
      <td style="text-align:center;">
        <div id="qr-mini-${a.assetId.replace(/[^a-zA-Z0-9]/g, '-')}"
          style="display:inline-block; cursor:pointer;"
          onclick="showQRModal('${a.assetId}')">
        </div>
      </td>
      <td style="text-align:center;">
        <div style="display:flex; flex-direction:column; gap:4px; align-items:center;">
          <button onclick="showQRModal('${a.assetId}')"
            style="background:#00695c; color:white; border:none; border-radius:6px;
                   padding:4px 10px; font-size:0.78rem; cursor:pointer; white-space:nowrap;">
            ${(currentUserRole === 'guest' || !currentUserRole) ? '🔍 ดู QR' : '🖨️ ดู / พิมพ์'}
          </button>
          ${editBtnHtml}
          ${repairBtnHtml}
          ${deleteBtnHtml}
        </div>
      </td>
    </tr>`;
  }).join('');

  // สร้าง QR เล็กๆ ในแต่ละแถว (สร้างด้วย Direct URL ให้สแกนเปิดได้ทันที)
  filtered.forEach(a => {
    const containerId = `qr-mini-${a.assetId.replace(/[^a-zA-Z0-9]/g, '-')}`;
    const el = document.getElementById(containerId);
    if (el && el.innerHTML === '') {
      try { new QRCode(el, { text: getAssetDirectUrl(a.assetId), width: 48, height: 48 }); } catch (e) { }
    }
  });
};

// ==========================================
// การส่งซ่อมบำรุง & บันทึกซ่อมเสร็จสิ้น (Technician Repair Flow)
// ==========================================
// Repair Controller ถูกแยกไปที่ ./js/repair-controller.js แล้ว
initRepairController({
  getAssetsList: () => assetsList,
  getInspectionLogs: () => inspectionLogs,
  getCurrentOfficer: () => currentOfficer,
  requireLogin,
  isFirebaseReady,
  db,
  doc,
  updateDoc,
  addDoc,
  collection,
  serverTimestamp,
  renderAssetListTable,
  updateDashboardUI,
  renderMapPins,
  renderHistoryTable
});
window.markAssetRepairing = markAssetRepairing;
window.openRepairCompleteModal = openRepairCompleteModal;
window.closeRepairCompleteModal = closeRepairCompleteModal;
window.submitAssetRepaired = submitAssetRepaired;

// แก้ไขข้อมูลอุปกรณ์ (Edit Asset)
// ==========================================
// Asset Controller ถูกแยกไปที่ ./js/asset-controller.js แล้ว
initAssetController({
  getAssetsList: () => assetsList,
  setAssetsList: (val) => { assetsList = val; },
  getInspectionLogs: () => inspectionLogs,
  getCurrentUserRole: () => getVerifiedRole(),
  getCurrentOfficer: () => currentOfficer,
  isFirebaseReady,
  db,
  doc,
  updateDoc,
  deleteDoc,
  getDocs,
  collection,
  serverTimestamp,
  renderAssetListTable,
  updateDashboardUI,
  renderMapPins,
  renderHistoryTable
});
window.openEditAssetModal = openEditAssetModal;
window.closeEditAssetModal = closeEditAssetModal;
window.submitEditAsset = submitEditAsset;
window.openEditInspectionNoteModal = openEditInspectionNoteModal;
window.closeEditInspectionNoteModal = closeEditInspectionNoteModal;
window.submitEditInspectionNote = submitEditInspectionNote;
window.adminDeleteAsset = adminDeleteAsset;
window.adminRestoreAsset = adminRestoreAsset;
window.adminHardDeleteAsset = adminHardDeleteAsset;
window.adminDeleteAllAssets = adminDeleteAllAssets;

let _currentModalAssetId = null;

window.showAssetHistoryModal = function (assetId) {
  const asset = assetsList.find(a => a.assetId?.toLowerCase() === assetId?.toLowerCase());
  const modal = document.getElementById('asset-history-modal');
  const titleEl = document.getElementById('asset-modal-title');
  const subEl = document.getElementById('asset-modal-subtitle');
  const rowsEl = document.getElementById('asset-history-modal-rows');
  const statusBadge = document.getElementById('asset-modal-status-badge');
  const lastCheckEl = document.getElementById('asset-modal-last-check');

  if (!modal || !rowsEl) return;
  _currentModalAssetId = asset ? asset.assetId : assetId;

  const logs = inspectionLogs.filter(l => l.assetId?.toLowerCase() === assetId?.toLowerCase());

  titleEl.innerText = `📋 ข้อมูลอุปกรณ์: ${asset ? asset.assetId : assetId}`;
  subEl.innerText = `${asset?.type || 'อุปกรณ์ความปลอดภัย'} • ${asset?.building || ''} (${asset?.location || '-'})`;

  // อัปเดตสถานะปัจจุบัน
  if (statusBadge && asset) {
    if (!isAssetActive(asset)) {
      statusBadge.innerHTML = '<span style="color:#475569;">🗄️ ยกเลิกใช้งาน / จำหน่ายออก (DECOMMISSIONED)</span>';
    } else if (asset.status === 'READY') {
      statusBadge.innerHTML = '<span style="color:#16a34a;">🟢 ปกติ พร้อมใช้งาน (READY)</span>';
    } else if (asset.status === 'REPAIRING') {
      statusBadge.innerHTML = '<span style="color:#d97706;">🔧 อยู่ระหว่างส่งซ่อม (REPAIRING)</span>';
    } else {
      statusBadge.innerHTML = '<span style="color:#dc2626;">⚠️ พบปัญหา ชำรุด (ISSUE)</span>';
    }
  }
  const modalInspectBtn = document.getElementById('asset-modal-inspect-btn');
  if (modalInspectBtn) {
    modalInspectBtn.style.display = (asset && !isAssetActive(asset)) ? 'none' : 'flex';
  }

  if (lastCheckEl) {
    const latestLog = logs[0];
    if (latestLog) {
      lastCheckEl.innerText = `${latestLog.timestampStr || latestLog.timestampISO || '-'} (${latestLog.inspector || 'ช่างเทคนิค'})`;
    } else if (asset && asset.lastChecked) {
      lastCheckEl.innerText = asset.lastChecked;
    } else {
      lastCheckEl.innerText = 'ยังไม่มีประวัติการตรวจ';
    }
  }

  if (logs.length === 0) {
    rowsEl.innerHTML = `
      <tr>
        <td colspan="6" style="text-align:center; color:#64748b; padding:28px 16px;">
          ยังไม่เคยมีบันทึกการตรวจเช็กสำหรับอุปกรณ์ <b>${assetId}</b>
        </td>
      </tr>
    `;
  } else {
    rowsEl.innerHTML = logs.map((log, i) => {
      const isPass = log.status === 'READY';
      return `
        <tr>
          <td data-label="#" style="text-align:center; color:#94a3b8; font-size:0.8rem;">${i + 1}</td>
          <td data-label="วัน-เวลา" style="font-size:0.82rem; white-space:nowrap;">${log.timestampStr || log.timestampISO || '-'}</td>
          <td data-label="ผู้ตรวจเช็ก" style="font-size:0.82rem;">${log.inspector || '-'}</td>
          <td data-label="ผลตรวจ"><span class="badge ${isPass ? 'badge-ready' : 'badge-issue'}">${isPass ? '✅ ปกติ' : '⚠️ ชำรุด'}</span></td>
          <td data-label="หลักฐาน">${log.photoURL ? `<a href="${log.photoURL}" target="_blank"><img class="img-thumb" src="${log.photoURL}" alt="หลักฐาน"></a>` : '-'}</td>
          <td data-label="หมายเหตุ" style="font-size:0.82rem;">${log.notes || '-'}</td>
        </tr>
      `;
    }).join('');
  }

  modal.style.display = 'flex';
};

// นำทางจาก Modal สู่แบบฟอร์มตรวจเช็ก (ถ้ายังไม่ล็อกอิน requireLogin จะเด้งเข้าหน้า login ก่อน แล้วกลับมาทำต่อ)
window.goToInspectFromModal = function () {
  const assetId = _currentModalAssetId;
  closeAssetHistoryModal();
  if (assetId) {
    // บันทึกเป้าหมายไว้ เพื่อหลัง login สำเร็จจะได้เด้งมาเปิดฟอร์มจุดนี้ต่อทันที
    window._pendingInspectAssetId = assetId;
    window.openInspectionForm(assetId);
  }
};

window.closeAssetHistoryModal = function () {
  const modal = document.getElementById('asset-history-modal');
  if (modal) modal.style.display = 'none';
};

// QR Code & Print Tag Controller ถูกแยกไปที่ ./js/qr-controller.js แล้ว
initQrController({ getAssetsList: () => assetsList });
window.showQRModal = showQRModal;
window.closeQRModal = closeQRModal;
window.downloadQR = downloadQR;
window.printQRModal = printQRModal;
window.printAllQR = printAllQR;

// เรียก render เมื่อเข้า tab history
const _origSwitchTab = window.switchTab;

// ==========================================
// 8. การสำรองข้อมูลและการโอนย้าย (Backup & Migration)
// ==========================================
// ฟังก์ชันอัปโหลดข้อมูลอุปกรณ์ทั้งหมด 48-56 จุด และผู้ใช้เริ่มต้นขึ้น Firebase Firestore ทันที
window.syncAllAssetsToFirestore = async function () {
  if (!isFirebaseReady() || !db) {
    alert("⚠️ ระบบยังไม่ได้เชื่อมต่อกับ Firebase หรือการตั้งค่า Config ไม่ถูกต้อง");
    return;
  }

  if (!confirm("ต้องการอัปโหลดข้อมูลอุปกรณ์ทั้งหมดและบัญชีผู้ใช้งานขึ้น Firebase Firestore ใช่หรือไม่?")) return;

  try {
    let count = 0;
    // 1. อัปโหลดอุปกรณ์
    for (const asset of assetsList) {
      const docId = asset.assetId.replace(/[^a-zA-Z0-9]/g, '_');
      const cleanAsset = { ...asset };
      delete cleanAsset.firestoreId;
      await setDoc(doc(db, "assets", docId), cleanAsset);
      count++;
    }

    // 2. อัปโหลดผู้ใช้เริ่มต้นจาก DEFAULT_SYSTEM_USERS (Single Source of Truth)
    for (const u of DEFAULT_SYSTEM_USERS) {
      const docId = sanitizeEmailToDocId(u.email);
      await setDoc(doc(db, "system_users", docId), {
        ...u,
        createdAt: u.createdAt || new Date().toISOString()
      });
    }

    alert(`✅ อัปโหลดข้อมูลสำเร็จเรียบร้อย!\n- อุปกรณ์ขึ้น Firestore: ${count} จุด\n- บัญชีผู้ใช้งานระบบ: 4 บัญชี\n\nสามารถเปิดดูใน Firebase Console ได้ทันที`);
  } catch (err) {
    alert("❌ เกิดข้อผิดพลาดในการอัปโหลด: " + err.message);
  }
};

// ฟังก์ชันทำความสะอาดข้อมูลอุปกรณ์ที่ซ้ำซ้อนใน Firestore และ LocalStorage (Clean Duplicate Assets)
window.cleanDuplicateAssetsFromCloud = async function () {
  if (currentUserRole !== 'admin') {
    alert("❌ ฟังก์ชันนี้สงวนไว้สำหรับผู้ดูแลระบบ (Admin) เท่านั้น");
    return;
  }

  if (!confirm("ต้องการสแกนและลบรายการอุปกรณ์ที่ซ้ำซ้อนกันในฐานข้อมูลทั้งหมดใช่หรือไม่?\n(ระบบจะเก็บเฉพาะรายการล่าสุดไว้เพียง 1 จุดต่อ 1 รหัสอุปกรณ์)")) {
    return;
  }

  try {
    let deletedCount = 0;

    // 1. ตรวจสอบและลบใน Firestore (ถ้าเชื่อมต่ออยู่)
    if (isFirebaseReady() && db) {
      const snap = await getDocs(collection(db, "assets"));
      const seen = new Map();

      for (const docSnap of snap.docs) {
        const data = docSnap.data();
        const assetId = (data.assetId || '').trim().toUpperCase();
        if (!assetId) continue;

        if (!seen.has(assetId)) {
          seen.set(assetId, { docId: docSnap.id, data: data });
        } else {
          // พบตัวซ้ำ! เลือกลบตัวที่เก่ากว่าหรือตัวที่ซ้ำ
          const prev = seen.get(assetId);
          let toDeleteId = docSnap.id;
          // ถ้าตัวใหม่มี lastChecked ใหม่กว่า ให้ลบตัวเดิมแล้วเก็บตัวใหม่แทน
          if (data.lastChecked && (!prev.data.lastChecked || data.lastChecked > prev.data.lastChecked)) {
            toDeleteId = prev.docId;
            seen.set(assetId, { docId: docSnap.id, data: data });
          }
          await deleteDoc(doc(db, "assets", toDeleteId));
          deletedCount++;
        }
      }
    }

    // 2. เคลียร์ใน LocalStorage
    const beforeCount = assetsList.length;
    assetsList = deduplicateAssets(assetsList);
    storageService.set('pyh_assets_data', assetsList);
    const localRemoved = beforeCount - assetsList.length;

    updateDashboardUI();
    renderMapPins();
    if (typeof renderAssetListTable === 'function') renderAssetListTable();

    alert(`✨ ล้างรายการซ้ำเรียบร้อยแล้ว!\n- ลบข้อมูลซ้ำใน Firestore Cloud: ${deletedCount} รายการ\n- ลบข้อมูลซ้ำในเครื่องนี้: ${localRemoved} รายการ\n\nปัจจุบันมีอุปกรณ์พร้อมใช้งานทั้งหมด: ${assetsList.length} จุด`);
  } catch (err) {
    alert("❌ เกิดข้อผิดพลาดในการลบรายการซ้ำ: " + err.message);
  }
};

window.exportSystemData = function () {
  try {
    const activeCount = assetsList.filter(isAssetActive).length;
    const backupData = {
      schemaVersion: DATA_SCHEMA_VERSION,
      hospital: "โรงพยาบาลพยุหะคีรี",
      system: "Phayuha Hospital Safety",
      exportedAt: new Date().toISOString(),
      summary: {
        totalRecords: assetsList.length,
        activeAssets: activeCount,
        decommissionedAssets: assetsList.length - activeCount,
        totalLogs: inspectionLogs.length
      },
      assets: assetsList.map(a => normalizeAssetRecord(a)).filter(Boolean),
      inspection_logs: inspectionLogs
    };

    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup_phayuha_safety_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    alert("ดาวน์โหลดไฟล์สำรองข้อมูล (JSON) สำเร็จแล้ว สามารถนำไปใช้ในระบบของโรงพยาบาลได้ทันที");
  } catch (e) {
    alert("เกิดข้อผิดพลาดในการส่งออกข้อมูล: " + e.message);
  }
};

window.importSystemData = function (event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async function (e) {
    try {
      const rawData = JSON.parse(e.target.result);
      const migrated = migrateBackupPayload(rawData);
      const versionNote = migrated.migratedFrom !== migrated.schemaVersion
        ? `(อัปเกรดโครงสร้างอัตโนมัติจาก v${migrated.migratedFrom} → v${migrated.schemaVersion})`
        : `(Schema v${migrated.schemaVersion})`;

      if (!confirm(`พบข้อมูลอุปกรณ์ ${migrated.assets.length} รายการ และประวัติการตรวจ ${migrated.inspection_logs.length} รายการ \n${versionNote}\n\nยืนยันการนำเข้าข้อมูลหรือไม่?`)) return;

      assetsList = deduplicateAssets(migrated.assets);
      storageService.set('pyh_assets_data', assetsList);

      inspectionLogs = migrated.inspection_logs;
      storageService.set('pyh_inspection_logs', inspectionLogs);

      // หากมี Firebase พร้อม ให้บันทึกลง Cloud
      if (isFirebaseReady() && db) {
        for (const item of assetsList) {
          const { firestoreId, ...cleanAsset } = item;
          const docId = cleanAsset.assetId ? cleanAsset.assetId.replace(/[^a-zA-Z0-9]/g, '_') : null;
          if (docId) {
            await setDoc(doc(db, "assets", docId), cleanAsset);
          }
        }
      }

      alert("นำเข้าข้อมูลสำเร็จครบถ้วน!");
      location.reload();
    } catch (err) {
      alert("นำเข้าข้อมูลไม่สำเร็จ: " + err.message);
    }
  };
  reader.readAsText(file);
};

// ==========================================
// 9. ระบบจัดการผู้ใช้และระดับสิทธิ์ (RBAC) — แยกไปที่ ./js/user-controller.js แล้ว
// ==========================================
initUserController({
  isFirebaseReady,
  db,
  auth,
  collection,
  getDocs,
  doc,
  setDoc,
  deleteDoc,
  serverTimestamp,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  getCurrentUserRole: () => getVerifiedRole(),
  setCurrentOfficer: (val) => { currentOfficer = val; },
  setCurrentUserRole: (val) => { currentUserRole = val; },
  saveUserSession: (name, role) => saveUserSession(name, role),
  requireLogin: (act) => requireLogin(act),
  switchTab: (tab) => window.switchTab(tab)
});

window.openAuthModal = openAuthModal;
window.closeAuthModal = closeAuthModal;
window.toggleAuthMode = toggleAuthMode;
window.loginWithEmail = loginWithEmail;
window.registerUser = registerUser;
window.adminCreateTechnician = adminCreateTechnician;
window.adminVerifyUser = adminVerifyUser;
window.adminResetPassword = adminResetPassword;
window.adminDeleteUser = adminDeleteUser;
window.adminEditUserDept = adminEditUserDept;
window.closeAdminEditUserModal = closeAdminEditUserModal;
window.submitAdminEditUser = submitAdminEditUser;
window.renderAdminUserList = renderAdminUserList;

function saveUserSession(name, role) {
  setSession(name, role);
  applyUserSession(name, role);
}

function applyUserSession(name, role) {
  const userBar = document.getElementById('user-bar');
  if (userBar) userBar.style.display = 'flex';

  const nameEl = document.getElementById('display-user-name');
  const roleEl = document.getElementById('display-user-role');
  const badgeOfficer = document.getElementById('current-officer-name');

  if (nameEl) nameEl.innerText = name;
  if (roleEl) {
    if (role === 'guest' || !role) roleEl.innerText = 'ดูข้อมูลเท่านั้น';
    else if (role === 'admin') roleEl.innerText = 'ผู้ดูแลระบบ (Admin)';
    else if (role === 'executive') roleEl.innerText = 'ผู้อำนวยการ / ผู้บริหาร รพ.';
    else if (role === 'chef_inspector' || role === 'chef inspector') roleEl.innerText = 'หัวหน้าผู้ตรวจสอบ (Chef Inspector)';
    else if (role === 'inspector') roleEl.innerText = 'เจ้าหน้าที่ผู้ตรวจเช็ก (Inspector)';
    else roleEl.innerText = role;
  }
  if (badgeOfficer) {
    badgeOfficer.innerText = (role === 'guest' || !role) ? 'โหมดดูข้อมูล (ยังไม่ได้เข้าสู่ระบบ)' : name;
  }

  // ควบคุมแท็บเมนูตามสิทธิ์การใช้งาน (RBAC)
  const navDashboard = document.getElementById('tab-nav-dashboard');
  const navScanner = document.getElementById('tab-nav-scanner');
  const navRegister = document.getElementById('tab-nav-register');
  const navAssets = document.getElementById('tab-nav-assets');
  const navHistory = document.getElementById('tab-nav-history');
  const navReport = document.getElementById('tab-nav-report');
  const navBackup = document.getElementById('tab-nav-backup');
  const navAdmin = document.getElementById('tab-nav-admin');

  const btnChangeOfficer = document.getElementById('btn-change-officer');
  const btnSimulateFull = document.getElementById('btn-simulate-full');
  const reportControlsCard = document.getElementById('report-controls-card');
  const execToolbar = document.getElementById('executive-report-toolbar');
  const adminNotice = document.getElementById('admin-map-drag-notice');
  const adminAddAssetBtn = document.getElementById('admin-add-asset-btn');

  currentUserRole = role;
  document.body.classList.remove('role-admin', 'role-executive', 'role-inspector', 'role-chef_inspector', 'role-chef-inspector', 'role-guest');
  const normalizedRole = (role || '').replace(/[\s-]+/g, '_');
  document.body.classList.add('role-' + normalizedRole);
  if (normalizedRole === 'chef_inspector') {
    document.body.classList.add('role-chef-inspector');
  }

  // แถบเครื่องมือรายงานแบบคลีน แสดงผลสำหรับทุกสิทธิ์
  if (execToolbar) execToolbar.style.display = 'block';
  if (reportControlsCard) reportControlsCard.style.display = 'none';

  if (role === 'executive') {
    // 1. ผอ.: แสดงแค่ แดชบอร์ด, ประวัติการตรวจ, และรายงาน
    if (navDashboard) navDashboard.style.display = 'inline-block';
    if (navHistory) navHistory.style.display = 'inline-block';
    if (navReport) navReport.style.display = 'inline-block';

    if (navScanner) navScanner.style.display = 'none';
    if (navRegister) navRegister.style.display = 'none';
    if (navBackup) navBackup.style.display = 'none';
    if (navAdmin) navAdmin.style.display = 'none';

    if (adminNotice) adminNotice.classList.add('hidden');
    if (adminAddAssetBtn) adminAddAssetBtn.style.display = 'none';

    // ตรวจสอบแท็บปัจจุบัน ถ้าเป็นแท็บที่ไม่มีสิทธิ์ให้สลับไป dashboard
    const currentActiveTab = document.querySelector('.tab-content.active');
    if (currentActiveTab && ['tab-scanner', 'tab-register', 'tab-backup', 'tab-admin'].includes(currentActiveTab.id)) {
      window.switchTab('dashboard');
    }

    // เรียกรายงานทั้งหมดอัตโนมัติ ไม่ต้องระบุอะไรเลย
    if (typeof window.autoLoadExecutiveFullReport === 'function') {
      window.autoLoadExecutiveFullReport();
    }

  } else if (role === 'chef_inspector' || role === 'chef inspector') {
    // 2. หัวหน้าผู้ตรวจสอบ: แสดง แดชบอร์ด, สแกนตรวจ, ลงทะเบียน, ประวัติการตรวจ, และรายงาน
    if (navDashboard) navDashboard.style.display = 'inline-block';
    if (navScanner) navScanner.style.display = 'inline-block';
    if (navRegister) navRegister.style.display = 'inline-block';
    if (navHistory) navHistory.style.display = 'inline-block';
    if (navReport) navReport.style.display = 'inline-block';

    if (navBackup) navBackup.style.display = 'none';
    if (navAdmin) navAdmin.style.display = 'none';

    if (adminNotice) adminNotice.classList.add('hidden');
    if (adminAddAssetBtn) adminAddAssetBtn.style.display = 'none';

    const currentActiveTab = document.querySelector('.tab-content.active');
    if (currentActiveTab && ['tab-backup', 'tab-admin'].includes(currentActiveTab.id)) {
      window.switchTab('report');
    }

    if (typeof window.autoLoadExecutiveFullReport === 'function') {
      window.autoLoadExecutiveFullReport();
    }

  } else if (role === 'inspector') {
    // 2. ช่างตรวจ: แสดง แดชบอร์ด, สแกนตรวจ, ลงทะเบียน, ประวัติการตรวจ (และรายงาน)
    // แต่ไม่มี สำรองและย้ายข้อมูล และไม่มี Admin
    if (navDashboard) navDashboard.style.display = 'inline-block';
    if (navScanner) navScanner.style.display = 'inline-block';
    if (navRegister) navRegister.style.display = 'inline-block';
    if (navHistory) navHistory.style.display = 'inline-block';
    if (navReport) navReport.style.display = 'inline-block';

    if (navBackup) navBackup.style.display = 'none';
    if (navAdmin) navAdmin.style.display = 'none';

    if (adminNotice) adminNotice.classList.add('hidden');
    if (adminAddAssetBtn) adminAddAssetBtn.style.display = 'none';

    const currentActiveTab = document.querySelector('.tab-content.active');
    if (currentActiveTab && ['tab-backup', 'tab-admin'].includes(currentActiveTab.id)) {
      window.switchTab('dashboard');
    }

  } else if (role === 'guest' || !role) {
    // 0. Guest Mode: ดูได้เฉพาะหน้าแดชบอร์ด & แผนผังเท่านั้น ซ่อนแท็บและฟังก์ชันอื่นทั้งหมด
    if (navDashboard) navDashboard.style.display = 'inline-block';

    if (navScanner) navScanner.style.display = 'none';
    if (navRegister) navRegister.style.display = 'none';
    if (navAssets) navAssets.style.display = 'none';
    if (navHistory) navHistory.style.display = 'none';
    if (navReport) navReport.style.display = 'none';
    if (navBackup) navBackup.style.display = 'none';
    if (navAdmin) navAdmin.style.display = 'none';

    if (adminNotice) adminNotice.classList.add('hidden');
    if (adminAddAssetBtn) adminAddAssetBtn.style.display = 'none';

    const currentActiveTab = document.querySelector('.tab-content.active');
    if (currentActiveTab && currentActiveTab.id !== 'tab-dashboard') {
      window.switchTab('dashboard');
    }
  } else {
    // 3. แอดมิน (admin): แสดงครบทุกแท็บ และเปิดโหมดขยับจุดติดตั้ง + ปุ่มเพิ่มจุดติดตั้งบนผัง
    if (navDashboard) navDashboard.style.display = 'inline-block';
    if (navScanner) navScanner.style.display = 'inline-block';
    if (navRegister) navRegister.style.display = 'inline-block';
    if (navAssets) navAssets.style.display = 'inline-block';
    if (navHistory) navHistory.style.display = 'inline-block';
    if (navReport) navReport.style.display = 'inline-block';
    if (navBackup) navBackup.style.display = 'inline-block';
    if (navAdmin) navAdmin.style.display = 'inline-block';

    if (adminNotice) adminNotice.classList.remove('hidden');
    if (adminAddAssetBtn) adminAddAssetBtn.style.display = 'inline-block';
  }

  // ควบคุมการแสดงปุ่ม 'ลบอุปกรณ์ทั้งหมด' เฉพาะสิทธิ์แอดมิน
  const adminDeleteAllBtn = document.getElementById('admin-delete-all-btn');
  if (adminDeleteAllBtn) {
    adminDeleteAllBtn.style.display = (role === 'admin') ? 'inline-block' : 'none';
  }

  // ควบคุมการแสดงปุ่มพิมพ์รายงาน, จำลองผลตรวจ, พิมพ์ QR, เปลี่ยนชื่อผู้ตรวจ สำหรับเจ้าหน้าที่ที่ล็อกอินแล้วเท่านั้น (Guest ดูได้อย่างเดียว)
  const isGuest = (!role || role === 'guest');
  if (btnChangeOfficer) {
    btnChangeOfficer.style.display = isGuest ? 'none' : 'inline-block';
  }
  if (btnSimulateFull) {
    btnSimulateFull.style.display = isGuest ? 'none' : 'inline-block';
  }
  const btnPrintReport = document.getElementById('btn-print-executive-report');
  if (btnPrintReport) {
    btnPrintReport.style.display = isGuest ? 'none' : 'inline-block';
  }
  const btnPrintAllQR = document.getElementById('btn-print-all-qr');
  if (btnPrintAllQR) {
    btnPrintAllQR.style.display = isGuest ? 'none' : 'inline-block';
  }
  const btnEditGuide = document.getElementById('btn-edit-guide');
  if (btnEditGuide) {
    btnEditGuide.style.display = isGuest ? 'none' : 'inline-flex';
  }

  // ควบคุมปุ่มบน User Bar: แยก Flow ชัดเจนระหว่าง Guest กับ ผู้ที่ล็อกอินแล้ว
  const btnUserbarLogin = document.getElementById('btn-userbar-login');
  const btnUserbarSwitch = document.getElementById('btn-userbar-switch');
  const btnUserbarLogout = document.getElementById('btn-userbar-logout');
  if (btnUserbarLogin) btnUserbarLogin.style.display = isGuest ? 'inline-block' : 'none';
  if (btnUserbarSwitch) btnUserbarSwitch.style.display = isGuest ? 'none' : 'inline-block';
  if (btnUserbarLogout) btnUserbarLogout.style.display = isGuest ? 'none' : 'inline-block';

  // อัปเดตหมุดบนแผนที่ตามสิทธิ์ (Admin สามารถลากได้)
  if (typeof renderMapPins === 'function') {
    renderMapPins();
  }
}

window.setOfficerProfile = function () {
  if (currentUserRole === 'guest' || !currentUserRole) {
    alert("🔒 โหมดผู้เยี่ยมชม (Guest) ดูข้อมูลได้อย่างเดียวเท่านั้น\nกรุณาเข้าสู่ระบบเพื่อเปลี่ยนชื่อผู้ตรวจ");
    return;
  }
  const newName = prompt("กรุณาระบุชื่อและนามสกุลผู้ตรวจเช็ก:", getCleanName(currentOfficer));
  if (newName && newName.trim()) {
    currentOfficer = getCleanName(newName.trim());
    saveUserSession(currentOfficer, currentUserRole);
  }
};

// ==========================================
// 10. เริ่มต้นการทำงาน (Window Load)
// ==========================================
window.addEventListener('DOMContentLoaded', () => {
  getStoredUsers();
  if (currentUserRole === 'admin' && typeof window.renderAdminUserList === 'function') {
    window.renderAdminUserList();
  }

  if (isFirebaseReady() && auth) {
    onAuthStateChanged(auth, async (user) => {
      if (user) {
        // ตรวจสอบข้อมูลสิทธิ์จริงจาก system_users บน Firestore (Server-Validated)
        const docId = user.email ? sanitizeEmailToDocId(user.email) : user.uid;
        let profile = null;
        try {
          const userDoc = await getDoc(doc(db, "system_users", docId));
          if (userDoc.exists()) {
            profile = userDoc.data();
          }
        } catch (e) {
          console.warn("Could not fetch server profile:", e.message);
        }

        if (profile) {
          currentOfficer = getCleanName(profile.name || user.displayName || user.email);
          currentUserRole = profile.role || 'inspector';
        } else {
          currentOfficer = user.email;
          currentUserRole = 'inspector';
        }
        saveUserSession(currentOfficer, currentUserRole);
        document.getElementById('auth-modal')?.classList.add('hidden');
      } else {
        // ถ้า Firebase Auth แจ้งว่าไม่ได้ Login แต่เครื่องมี session ปลอม ให้เคลียร์ทิ้งทันที
        const session = getSession();
        if (session && isFirebaseReady()) {
          console.warn("Security check: Firebase session is inactive. Reverting to Guest mode.");
          clearSession();
          currentOfficer = '';
          currentUserRole = 'guest';
          applyUserSession('ผู้เยี่ยมชม (Guest)', 'guest');
        }
      }
    });
  }
});


// ==========================================
// 11. ระบบสร้างรายงานการตรวจสอบเพื่อเสนอผู้บริหาร (แยกไปไว้ที่ js/report-module.js)
// ==========================================
import { initReportModule } from './js/report-module.js';

window.initAssets = initAssets;
window.updateDashboardUI = updateDashboardUI;
window.renderMapPins = renderMapPins;
window.renderHistoryTable = renderHistoryTable;

initReportModule({
  getAssetsList: () => assetsList.filter(isAssetActive),
  getCurrentOfficer: () => currentOfficer,
  getCurrentUserRole: () => getVerifiedRole(),
  updateDashboardUI,
  renderMapPins,
  renderHistoryTable,
  initAssets
});

// ตัวแปร window.assetsList, window.currentOfficer, และ window.currentUserRole (Read-Only Guard) ถูกผูกไว้ตั้งแต่ต้นไฟล์แล้ว
