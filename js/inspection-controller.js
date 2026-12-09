// js/inspection-controller.js
// จัดการแบบฟอร์มตรวจเช็กอุปกรณ์ การสแกนเข้าตรวจ และการบันทึกผล (Online + Offline Queue)

import { storageService } from './storage-service.js';
import { getCleanName, extractAssetIdFromScan, isAssetActive } from './constants.js';
import { getSession } from './auth.js';
import { renderDynamicChecklist, collectDynamicChecklistResults } from './checklist-config.js';
import { enqueueOfflineInspection } from './offline-sync.js';
import { compressImageFile, readFileAsDataURL } from './utils.js';

let ctx = {
  getAssetsList: () => [],
  getInspectionLogs: () => [],
  getCurrentOfficer: () => '',
  setCurrentOfficer: () => {},
  getCurrentUserRole: () => 'guest',
  requireLogin: () => false,
  saveUserSession: () => {},
  switchTab: () => {},
  updateDashboardUI: () => {},
  renderMapPins: () => {},
  renderHistoryTable: () => {},
  isFirebaseReady: () => false,
  db: null,
  storage: null,
  collection: null,
  addDoc: null,
  doc: null,
  updateDoc: null,
  serverTimestamp: null,
  ref: null,
  uploadBytes: null,
  getDownloadURL: null
};

export function openInspectionForm(assetId) {
  if (!ctx.requireLogin('บันทึกผลการตรวจ')) return;
  const assetsList = ctx.getAssetsList();
  const asset = assetsList.find(a => a.assetId && a.assetId.toLowerCase() === assetId.toLowerCase());
  if (!asset) {
    alert(`ไม่พบอุปกรณ์รหัส "${assetId}" ในระบบ กรุณาตรวจสอบหรือลงทะเบียนใหม่`);
    return;
  }
  if (!isAssetActive(asset)) {
    alert(`⚠️ อุปกรณ์รหัส "${asset.assetId}" อยู่ในสถานะยกเลิกใช้งาน (Decommissioned)\nกรุณาให้ผู้ดูแลระบบกู้คืนอุปกรณ์ก่อนบันทึกผลการตรวจ`);
    return;
  }

  ctx.switchTab('scanner');

  document.getElementById('inspect-id').value = asset.assetId;
  document.getElementById('inspect-title').innerText = `ตรวจเช็ก: ${asset.assetId}`;
  document.getElementById('inspect-desc').innerText = `ประเภท: ${asset.type} | ตำแหน่ง: ${asset.building} - ${asset.location}`;

  const nameInput = document.getElementById('inspect-inspector-name');
  const roleInput = document.getElementById('inspect-inspector-role');
  if (nameInput && roleInput) {
    if (!nameInput.value) {
      const savedOfficer = ctx.getCurrentOfficer() || localStorage.getItem('hospital_safety_officer_name') || '';
      nameInput.value = getCleanName(savedOfficer);
      roleInput.value = (ctx.getCurrentUserRole() === 'admin' ? 'ผู้ดูแลระบบ (Admin)' : 'ช่างเทคนิคผู้ตรวจเช็ก');
    }
  }

  renderDynamicChecklist(asset, 'dynamic-checklist-container');

  document.getElementById('inspection-form-card').classList.remove('hidden');
  document.getElementById('inspection-form-card').scrollIntoView({ behavior: 'smooth' });
}

export function handleScanned(rawInput) {
  if (!rawInput) return;
  const assetId = extractAssetIdFromScan(rawInput);
  const asset = ctx.getAssetsList().find(a => a.assetId && a.assetId.toLowerCase() === assetId.toLowerCase());
  if (!asset) {
    alert(`ไม่พบอุปกรณ์รหัส "${assetId}" ในระบบ กรุณาตรวจสอบหรือลงทะเบียนใหม่`);
    return;
  }

  const session = getSession();
  const isLoggedIn = (session && session.officer && ctx.getCurrentUserRole() !== 'guest');

  if (isLoggedIn && isAssetActive(asset)) {
    openInspectionForm(assetId);
  } else {
    window.showAssetHistoryModal(asset.assetId);
  }
}

function bindInspectionFormSubmit() {
  const inspectForm = document.getElementById('inspection-form');
  if (!inspectForm || inspectForm.dataset.boundSubmit === 'true') return;
  inspectForm.dataset.boundSubmit = 'true';

  inspectForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!ctx.requireLogin('บันทึกผลการตรวจเช็ก')) return;
    const btn = document.getElementById('btn-save-inspect');
    btn.innerText = "กำลังบันทึกข้อมูล...";
    btn.disabled = true;

    try {
      const assetsList = ctx.getAssetsList();
      const inspectionLogs = ctx.getInspectionLogs();
      const assetId = document.getElementById('inspect-id').value;
      const assetIndex = assetsList.findIndex(a => a.assetId === assetId);
      if (assetIndex === -1) throw new Error("ไม่พบข้อมูลอุปกรณ์");

      const checkResult = collectDynamicChecklistResults('dynamic-checklist-container');
      const isPass = checkResult.isPass;
      const checkDetails = checkResult.details;
      const urgency = checkResult.urgency || (isPass ? 'NORMAL' : 'MEDIUM');

      const notes = document.getElementById('inspect-notes').value || "-";
      const photoFile = document.getElementById('inspect-photo').files[0];
      let photoURL = "";

      let optimizedFile = null;
      if (photoFile) {
        btn.innerText = "กำลังประมวลผลรูปภาพ...";
        optimizedFile = await compressImageFile(photoFile, 1024, 0.75);

        if (navigator.onLine && ctx.isFirebaseReady() && ctx.storage) {
          try {
            btn.innerText = "กำลังอัปโหลดรูปภาพขึ้น Cloud Storage...";
            const storageRef = ctx.ref(ctx.storage, `inspections/${assetId}_${Date.now()}.jpg`);
            const uploadRes = await ctx.uploadBytes(storageRef, optimizedFile);
            photoURL = await ctx.getDownloadURL(uploadRes.ref);
          } catch (storageErr) {
            console.warn("Firebase Storage upload failed, falling back to local compressed data URL:", storageErr);
            photoURL = await readFileAsDataURL(optimizedFile);
          }
        } else {
          photoURL = await readFileAsDataURL(optimizedFile);
        }
      }

      const inspectorName = getCleanName(document.getElementById('inspect-inspector-name')?.value.trim() || 'นายสุวิทย์ พวงสมบัติ');
      ctx.setCurrentOfficer(inspectorName);
      ctx.saveUserSession(inspectorName, ctx.getCurrentUserRole());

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

      const stripBase64 = (url) => (typeof url === 'string' && url.startsWith('data:image/') ? '' : url);

      inspectionLogs.unshift(logEntry);
      const logsForStorage = inspectionLogs.slice(0, 100).map(l => ({ ...l, photoURL: stripBase64(l.photoURL) }));
      storageService.set('pyh_inspection_logs', logsForStorage);

      assetsList[assetIndex].status = isPass ? "READY" : "ISSUE";
      assetsList[assetIndex].lastChecked = now.toISOString();
      assetsList[assetIndex].lastInspector = inspectorName;
      assetsList[assetIndex].lastPhoto = photoURL;
      assetsList[assetIndex].urgency = urgency;
      const assetsForStorage = assetsList.map(a => ({ ...a, lastPhoto: stripBase64(a.lastPhoto) }));
      storageService.set('pyh_assets_data', assetsForStorage);

      const isOnline = navigator.onLine && ctx.isFirebaseReady() && ctx.db;
      const offlinePayload = {
        logEntry,
        assetFirestoreId: assetsList[assetIndex].firestoreId,
        assetUpdate: {
          status: isPass ? "READY" : "ISSUE",
          lastCheckedISO: now.toISOString(),
          lastInspector: inspectorName,
          lastPhoto: photoURL,
          urgency: urgency
        }
      };

      if (isOnline) {
        try {
          await ctx.addDoc(ctx.collection(ctx.db, "inspection_logs"), {
            ...logEntry,
            timestamp: ctx.serverTimestamp()
          });

          if (assetsList[assetIndex].firestoreId) {
            await ctx.updateDoc(ctx.doc(ctx.db, "assets", assetsList[assetIndex].firestoreId), {
              status: isPass ? "READY" : "ISSUE",
              lastChecked: ctx.serverTimestamp(),
              lastInspector: inspectorName,
              lastPhoto: photoURL,
              urgency: urgency
            });
          }
        } catch (cloudErr) {
          console.warn("Cloud save failed, queueing offline task:", cloudErr);
          enqueueOfflineInspection(offlinePayload);
        }
      } else {
        enqueueOfflineInspection(offlinePayload);
      }

      const statusMsg = isPass ? "✅ บันทึกผลการตรวจเช็กเรียบร้อย อุปกรณ์พร้อมใช้งาน" : "⚠️ อุปกรณ์ชำรุด บันทึกแจ้งซ่อมเข้าสู่ระบบเรียบร้อย";
      const offlineMsg = !isOnline ? "\n(💾 บันทึกในเครื่องแบบออฟไลน์แล้ว ระบบจะซิงก์ขึ้นคลาวด์อัตโนมัติเมื่อต่อเน็ต)" : "";
      alert(statusMsg + offlineMsg);

      inspectForm.reset();
      document.getElementById('inspection-form-card').classList.add('hidden');
      ctx.updateDashboardUI();
      ctx.renderMapPins();
      ctx.renderHistoryTable();
      ctx.switchTab('dashboard');
    } catch (err) {
      alert("เกิดข้อผิดพลาดในการบันทึก: " + err.message);
    } finally {
      btn.innerText = "บันทึกผลการตรวจสอบ";
      btn.disabled = false;
    }
  });
}

export function initInspectionController(context) {
  ctx = { ...ctx, ...context };
  window.openInspectionForm = openInspectionForm;
  window.handleScanned = handleScanned;
  bindInspectionFormSubmit();
}
