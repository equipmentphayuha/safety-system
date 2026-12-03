// js/user-controller.js
// โมดูลจัดการบัญชีผู้ใช้งาน การยืนยันตัวตน และระดับสิทธิ์การเข้าถึง (RBAC & User Management Controller)

import { getCleanName } from './constants.js';
import { getVerifiedRole } from './auth.js';

export const DEFAULT_SYSTEM_USERS = [
  {
    name: "ผู้ดูแลระบบไอทีและอาคาร",
    dept: "ศูนย์สารสนเทศและเทคโนโลยี รพ.พยุหะคีรี",
    email: "admin@pyuhahospital.go.th",
    password: "Admin@Pyuha2026!",
    role: "admin",
    verified: true,
    createdAt: "2026-01-01T00:00:00.000Z"
  },
  {
    name: "นายสุวิทย์ พวงสมบัติ",
    dept: "นายช่างเทคนิค",
    email: "suwit@pyuhahospital.go.th",
    password: "Suwit@2026!",
    role: "inspector",
    verified: true,
    createdAt: "2026-01-01T00:00:00.000Z"
  },
  {
    name: "นายคมสันต์ ศรีสิงห์",
    dept: "นักเทคนิคการแพทย์ปฏิบัติการ รักษาราชการแทน <br>หัวหน้าฝ่ายบริหารทั่วไป",
    email: "komsan@pyuhahospital.go.th",
    password: "Komsan@2026!",
    role: "chef_inspector",
    verified: true,
    createdAt: "2026-01-01T00:00:00.000Z"
  },
  {
    name: "นางสาวศิริพรรณ ชมพูภู่",
    dept: "ผู้อำนวยการโรงพยาบาลพยุหะคีรี",
    email: "director@pyuhahospital.go.th",
    password: "Director@2026!",
    role: "executive",
    verified: true,
    createdAt: "2026-01-01T00:00:00.000Z"
  }
];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeEmailToDocId(email) {
  return String(email || '').trim().toLowerCase().replace(/[^a-zA-Z0-9]/g, '_');
}

let _cachedUsers = DEFAULT_SYSTEM_USERS.map(u => ({ ...u }));

let _ctx = {
  isFirebaseReady: () => false,
  db: null,
  auth: null,
  collection: null,
  getDocs: null,
  doc: null,
  setDoc: null,
  deleteDoc: null,
  serverTimestamp: null,
  signInWithEmailAndPassword: null,
  createUserWithEmailAndPassword: null,
  getCurrentUserRole: () => 'guest',
  setCurrentOfficer: () => {},
  setCurrentUserRole: () => {},
  saveUserSession: () => {},
  requireLogin: () => false,
  switchTab: () => {}
};

function requireVerifiedAdmin() {
  const verifiedRole = getVerifiedRole();
  const ctxRole = _ctx.getCurrentUserRole();
  if (verifiedRole !== 'admin' || ctxRole !== 'admin') {
    alert("🔒 ปฏิเสธการเข้าถึง: ฟังก์ชันนี้สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) ที่เข้าสู่ระบบอย่างถูกต้องเท่านั้น");
    return false;
  }
  return true;
}

export function initUserController(ctx = {}) {
  _ctx = { ..._ctx, ...ctx };

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeAuthModal();
      }
    });
  }
}

export async function loadUsersFromFirestore() {
  if (!_ctx.isFirebaseReady() || !_ctx.db) return _cachedUsers;
  try {
    const snapshot = await _ctx.getDocs(_ctx.collection(_ctx.db, "system_users"));
    const users = [];
    snapshot.forEach(d => users.push({ id: d.id, ...d.data() }));
    if (users.length > 0) {
      _cachedUsers = users;
    }
    return _cachedUsers;
  } catch (e) {
    console.warn("Cannot load users from Firestore:", e.message);
    return _cachedUsers;
  }
}

export function getStoredUsers() {
  if (_cachedUsers && _cachedUsers.length > 0) return _cachedUsers;
  loadUsersFromFirestore().then(users => { _cachedUsers = users; });
  return DEFAULT_SYSTEM_USERS;
}

export async function saveStoredUsers(users) {
  _cachedUsers = users;
  if (!_ctx.isFirebaseReady() || !_ctx.db) return;
  for (const u of users) {
    try {
      const docId = sanitizeEmailToDocId(u.email);
      await _ctx.setDoc(_ctx.doc(_ctx.db, "system_users", docId), u);
    } catch (e) {
      console.warn("Failed to save user to Firestore:", e.message);
    }
  }
}

export function openAuthModal() {
  const modal = document.getElementById('auth-modal');
  if (modal) modal.classList.remove('hidden');
}

export function closeAuthModal() {
  const modal = document.getElementById('auth-modal');
  if (modal) modal.classList.add('hidden');
}

export function toggleAuthMode(mode) {
  const loginSec = document.getElementById('login-section');
  const regSec = document.getElementById('register-section');
  const tabLogin = document.getElementById('tab-btn-login');
  const tabRegister = document.getElementById('tab-btn-register');

  if (mode === 'register') {
    if (loginSec) loginSec.classList.add('hidden');
    if (regSec) regSec.classList.remove('hidden');
    if (tabLogin) tabLogin.classList.remove('active');
    if (tabRegister) tabRegister.classList.add('active');
  } else {
    if (loginSec) loginSec.classList.remove('hidden');
    if (regSec) regSec.classList.add('hidden');
    if (tabLogin) tabLogin.classList.add('active');
    if (tabRegister) tabRegister.classList.remove('active');
  }
}

export async function loginWithEmail() {
  const emailInput = document.getElementById('login-email');
  const pwdInput = document.getElementById('login-pwd');
  const email = emailInput ? emailInput.value.trim() : "";
  const pwd = pwdInput ? pwdInput.value : "";

  if (!email || !pwd) {
    alert("กรุณากรอกอีเมลและรหัสผ่าน");
    return;
  }

  // 1. ตรวจสอบจากรายชื่อผู้ใช้งานล่าสุด (ซิงก์จาก Firestore ถ้าพร้อม)
  const users = await loadUsersFromFirestore();
  const user = users.find(u => u.email.toLowerCase() === email.toLowerCase());

  if (user) {
    if (user.password !== pwd) {
      alert("รหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง");
      return;
    }
    if (!user.verified) {
      alert("❌ บัญชีนี้ยังไม่ได้รับการยืนยันตัวตนจากผู้ดูแลระบบ (Admin)\nกรุณาติดต่อผู้ดูแลระบบเพื่อทำการยืนยันสิทธิ์ก่อนเริ่มใช้งาน");
      return;
    }

    const cleanOfficer = getCleanName(user.name);
    _ctx.setCurrentOfficer(cleanOfficer);
    _ctx.setCurrentUserRole(user.role);
    _ctx.saveUserSession(cleanOfficer, user.role);
    closeAuthModal();

    if (emailInput) emailInput.value = "";
    if (pwdInput) pwdInput.value = "";

    if (user.role === 'admin') {
      _ctx.switchTab('admin');
      alert("เข้าสู่ระบบสำเร็จในฐานะ: " + user.name + "\nระดับสิทธิ์: ผู้ดูแลระบบ (System Admin)");
    } else if (user.role === 'executive') {
      _ctx.switchTab('report');
      alert("เข้าสู่ระบบสำเร็จในฐานะ: " + user.name + "\nระดับสิทธิ์: ผู้บริหาร (Executive)");
    } else if (user.role === 'chef_inspector' || user.role === 'chef inspector') {
      _ctx.switchTab('report');
      alert("เข้าสู่ระบบสำเร็จในฐานะ: " + user.name + "\nระดับสิทธิ์: หัวหน้าผู้ตรวจสอบ (Chef Inspector)");
    } else {
      _ctx.switchTab('scanner');
      alert("เข้าสู่ระบบสำเร็จในฐานะ: " + user.name + "\nระดับสิทธิ์: เจ้าหน้าที่ผู้ตรวจเช็ก (Inspector)");
    }
    return;
  }

  // 2. หากเชื่อมต่อกับ Firebase Cloud Auth
  if (_ctx.isFirebaseReady() && _ctx.auth) {
    try {
      await _ctx.signInWithEmailAndPassword(_ctx.auth, email, pwd);
      closeAuthModal();
    } catch (err) {
      alert("เข้าสู่ระบบไม่สำเร็จ: " + err.message);
    }
  } else {
    alert("ไม่พบบัญชีผู้ใช้งานนี้ในระบบ\nหากเพิ่งลงทะเบียน กรุณาติดต่อผู้ดูแลระบบ (Admin) เพื่อยืนยันตัวตน");
  }
}

export async function registerUser() {
  const nameInput = document.getElementById('reg-name');
  const deptInput = document.getElementById('reg-dept');
  const roleInput = document.getElementById('reg-role');
  const emailInput = document.getElementById('reg-email');
  const pwdInput = document.getElementById('reg-pwd');

  const name = nameInput ? nameInput.value.trim() : "";
  const dept = deptInput ? deptInput.value.trim() : "";
  // ความปลอดภัย: ลงทะเบียนเองไม่อนุญาตให้ตั้ง role เป็น admin โดยตรง (ต้องให้ Admin เป็นผู้อนุมัติเท่านั้น)
  const requestedRole = roleInput ? roleInput.value : "inspector";
  const safeRole = ['inspector', 'chef_inspector', 'executive'].includes(requestedRole) ? requestedRole : 'inspector';
  const email = emailInput ? emailInput.value.trim() : "";
  const pwd = pwdInput ? pwdInput.value : "";

  if (!name || !email || pwd.length < 6) {
    alert("กรุณากรอกข้อมูลให้ครบถ้วน และรหัสผ่านอย่างน้อย 6 ตัวอักษร");
    return;
  }

  const users = getStoredUsers();
  if (users.some(u => u.email.toLowerCase() === email.toLowerCase())) {
    alert("อีเมลนี้มีอยู่ในระบบแล้ว กรุณาใช้อีเมลอื่น หรือติดต่อผู้ดูแลระบบ");
    return;
  }

  const newUser = {
    name,
    dept: dept || "หน่วยงาน รพ.พยุหะคีรี",
    email,
    password: pwd,
    role: safeRole,
    verified: false,
    createdAt: new Date().toISOString()
  };

  users.push(newUser);
  await saveStoredUsers(users);

  if (_ctx.isFirebaseReady() && _ctx.auth && _ctx.db) {
    try {
      const cred = await _ctx.createUserWithEmailAndPassword(_ctx.auth, email, pwd);
      await _ctx.setDoc(_ctx.doc(_ctx.db, "users", cred.user.uid), {
        uid: cred.user.uid,
        name,
        department: dept,
        role: safeRole,
        email,
        verified: false,
        createdAt: _ctx.serverTimestamp()
      });
    } catch (err) {
      console.warn("Firebase create user warning:", err.message);
    }
  }

  if (nameInput) nameInput.value = "";
  if (deptInput) deptInput.value = "";
  if (emailInput) emailInput.value = "";
  if (pwdInput) pwdInput.value = "";

  toggleAuthMode('login');
  alert("ลงทะเบียนเจ้าหน้าที่เรียบร้อยแล้ว!\n\n🛡️ เนื่องจากเป็นระบบความปลอดภัยของโรงพยาบาล บัญชีของคุณอยู่ในสถานะ 'รอการยืนยันตัวตนจากผู้ดูแลระบบ (Admin)'\nกรุณาแจ้งผู้ดูแลระบบเพื่อกดยืนยันสิทธิ์ก่อนจึงจะสามารถล็อกอินได้");

  if (getVerifiedRole() === 'admin') {
    renderAdminUserList();
  }
}

export async function adminCreateTechnician() {
  if (!_ctx.requireLogin('จัดการบัญชีผู้ใช้')) return;
  if (!requireVerifiedAdmin()) return;

  const nameEl = document.getElementById('admin-tech-name');
  const deptEl = document.getElementById('admin-tech-dept');
  const emailEl = document.getElementById('admin-tech-email');
  const pwdEl = document.getElementById('admin-tech-pwd');

  const name = nameEl ? nameEl.value.trim() : "";
  const dept = deptEl ? deptEl.value.trim() : "";
  const email = emailEl ? emailEl.value.trim() : "";
  const pwd = pwdEl ? pwdEl.value : "";

  if (!name || !dept || !email || pwd.length < 6) {
    alert("กรุณากรอกข้อมูลช่างให้ครบถ้วน และรหัสผ่านอย่างน้อย 6 ตัวอักษร");
    return;
  }

  const users = getStoredUsers();
  if (users.some(u => u.email.toLowerCase() === email.toLowerCase())) {
    alert("อีเมลนี้มีอยู่ในระบบแล้ว กรุณาใช้อีเมลอื่น");
    return;
  }

  const newTech = {
    name,
    dept,
    email,
    password: pwd,
    role: "inspector",
    verified: true,
    createdAt: new Date().toISOString()
  };

  users.push(newTech);
  await saveStoredUsers(users);

  if (nameEl) nameEl.value = "";
  if (deptEl) deptEl.value = "";
  if (emailEl) emailEl.value = "";
  if (pwdEl) pwdEl.value = "";

  renderAdminUserList();
  alert("สร้างบัญชีช่างเทคนิค: " + name + "\nอีเมล: " + email + "\nสถานะ: ได้รับการยืนยันตัวตนเรียบร้อย พร้อมใช้งานทันที!");
}

export async function adminVerifyUser(userEmail) {
  if (!requireVerifiedAdmin()) return;
  const users = getStoredUsers();
  const user = users.find(u => u.email.toLowerCase() === String(userEmail || '').toLowerCase());
  if (!user) return;

  user.verified = true;
  await saveStoredUsers(users);
  renderAdminUserList();
  alert("ยืนยันตัวตนและอนุมัติสิทธิ์ให้: " + user.name + " เรียบร้อยแล้ว");
}

export async function adminResetPassword(userEmail) {
  if (!requireVerifiedAdmin()) return;
  const users = getStoredUsers();
  const user = users.find(u => u.email.toLowerCase() === String(userEmail || '').toLowerCase());
  if (!user) return;

  const newPwd = prompt("กำหนดรหัสผ่านใหม่สำหรับ: " + user.name + " (" + user.email + ")\n(อย่างน้อย 6 ตัวอักษร)");
  if (newPwd && newPwd.trim().length >= 6) {
    user.password = newPwd.trim();
    await saveStoredUsers(users);
    renderAdminUserList();
    alert("รีเซ็ตรหัสผ่านสำหรับ " + user.name + " สำเร็จเรียบร้อย");
  } else if (newPwd !== null) {
    alert("รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร");
  }
}

export async function adminDeleteUser(userEmail) {
  if (!requireVerifiedAdmin()) return;
  const targetEmail = String(userEmail || '').trim();
  if (targetEmail.toLowerCase() === 'admin@pyuhahospital.go.th') {
    alert("ไม่สามารถลบบัญชีผู้ดูแลระบบหลักได้");
    return;
  }

  if (confirm("คุณต้องการลบหรือยกเลิกสิทธิ์บัญชี: " + targetEmail + " ใช่หรือไม่?")) {
    let users = getStoredUsers();
    users = users.filter(u => u.email.toLowerCase() !== targetEmail.toLowerCase());
    _cachedUsers = users;

    // ลบออกจาก Firestore จริงด้วย (เดิม saveStoredUsers อัปเดตเฉพาะคนที่เหลือแต่ไม่ได้ deleteDoc คนที่ถูกลบ)
    if (_ctx.isFirebaseReady() && _ctx.db && _ctx.deleteDoc) {
      try {
        await _ctx.deleteDoc(_ctx.doc(_ctx.db, "system_users", sanitizeEmailToDocId(targetEmail)));
      } catch (e) {
        console.warn("Failed to delete user doc from Firestore:", e.message);
      }
    }

    await saveStoredUsers(users);
    renderAdminUserList();
    alert("ลบบัญชีผู้ใช้งานเรียบร้อยแล้ว");
  }
}

export function adminEditUserDept(userEmail) {
  if (!requireVerifiedAdmin()) return;
  const users = getStoredUsers();
  const user = users.find(u => u.email.toLowerCase() === String(userEmail || '').toLowerCase());
  if (!user) return;

  document.getElementById('edit-user-email-hidden').value = user.email;
  document.getElementById('edit-user-email-label').innerText = user.email;
  document.getElementById('edit-user-name').value = user.name || '';
  document.getElementById('edit-user-dept').value = user.dept || '';
  document.getElementById('edit-user-pwd').value = '';
  document.getElementById('edit-user-email-new').value = '';

  document.getElementById('admin-edit-user-modal').classList.remove('hidden');
}

export function closeAdminEditUserModal() {
  document.getElementById('admin-edit-user-modal')?.classList.add('hidden');
}

export async function submitAdminEditUser() {
  if (!requireVerifiedAdmin()) return;
  const oldEmail = document.getElementById('edit-user-email-hidden').value;
  const newName = document.getElementById('edit-user-name').value.trim();
  const newDept = document.getElementById('edit-user-dept').value.trim();
  const newPwd = document.getElementById('edit-user-pwd').value.trim();
  let newEmail = document.getElementById('edit-user-email-new').value.trim();

  const users = getStoredUsers();
  const userIndex = users.findIndex(u => u.email.toLowerCase() === oldEmail.toLowerCase());
  if (userIndex === -1) return;

  const emailChanged = newEmail && newEmail.toLowerCase() !== oldEmail.toLowerCase();
  if (emailChanged) {
    if (users.some(u => u.email.toLowerCase() === newEmail.toLowerCase())) {
      alert("อีเมลใหม่นี้มีในระบบแล้ว โปรดใช้อีเมลอื่น");
      return;
    }
  } else {
    newEmail = oldEmail;
  }

  users[userIndex].name = newName;
  users[userIndex].dept = newDept;
  users[userIndex].email = newEmail;
  if (newPwd) {
    users[userIndex].password = newPwd;
  }

  if (emailChanged && _ctx.isFirebaseReady() && _ctx.db && _ctx.deleteDoc) {
    try {
      await _ctx.deleteDoc(_ctx.doc(_ctx.db, "system_users", sanitizeEmailToDocId(oldEmail)));
    } catch (e) {
      console.warn("Failed to remove old email doc:", e.message);
    }
  }

  await saveStoredUsers(users);
  renderAdminUserList();
  closeAdminEditUserModal();
  alert("บันทึกการแก้ไขข้อมูลเรียบร้อยแล้ว");
}

export function renderAdminUserList() {
  const tbody = document.getElementById('admin-users-table-body');
  if (!tbody) return;

  // ป้องกันการเปิดดูตารางรายชื่อผู้ใช้ผ่านการแก้ตัวแปรใน Console
  if (getVerifiedRole() !== 'admin') {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:#dc2626; padding:20px;">🔒 สงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น</td></tr>`;
    return;
  }

  const users = getStoredUsers();
  let html = '';

  users.forEach(u => {
    const roleLabel = u.role === 'admin'
      ? '👨‍💼 ผู้ดูแลระบบ'
      : u.role === 'executive'
        ? '👩‍⚕️ ผู้บริหาร / ผอ.'
        : (u.role === 'chef_inspector' || u.role === 'chef inspector')
          ? '📋 หัวหน้าผู้ตรวจสอบ (Chef Inspector)'
          : '👷‍♂️ ช่างผู้ตรวจเช็ก';

    const statusBadge = u.verified
      ? '<span class="badge badge-verified">✓ อนุมัติแล้ว</span>'
      : '<span class="badge badge-pending">⏳ รอแอดมินยืนยัน</span>';

    const safeEmailJs = escapeHtml(u.email);
    const safeName = escapeHtml(getCleanName(u.name) || u.name);
    const safeDept = escapeHtml(getCleanName(u.dept) || u.dept);

    const verifyBtn = !u.verified
      ? `<button class="btn-action-verify" onclick="adminVerifyUser('${safeEmailJs}')" title="ยืนยันตัวตน">✓ ยืนยัน</button>`
      : '';

    const resetBtn = `<button class="btn-action-reset" onclick="adminResetPassword('${safeEmailJs}')" title="ตั้งรหัสผ่านใหม่">🔑 รีเซ็ตรหัส</button>`;
    const editDeptBtn = `<button class="btn-action-edit" onclick="adminEditUserDept('${safeEmailJs}')" title="แก้ไขข้อมูล">✏️ แก้ไข</button>`;
    const deleteBtn = u.role !== 'admin'
      ? `<button class="btn-action-delete" onclick="adminDeleteUser('${safeEmailJs}')" title="ลบบัญชี">🗑️ ลบ</button>`
      : '';

    html += `
      <tr>
        <td><b>${safeName}</b></td>
        <td><code>${safeEmailJs}</code></td>
        <td>${safeDept}</td>
        <td>${roleLabel}</td>
        <td>${statusBadge}</td>
        <td style="text-align:center;">
          <div class="admin-actions-cell">
            ${verifyBtn}
            ${editDeptBtn}
            ${resetBtn}
            ${deleteBtn}
          </div>
        </td>
      </tr>
    `;
  });

  tbody.innerHTML = html;
}
