// js/repair-controller.js
// โมดูลจัดการขั้นตอนส่งซ่อมบำรุงและปิดงานซ่อมอุปกรณ์

import { storageService } from './storage-service.js';

let _ctx = {
  getAssetsList: () => [],
  getInspectionLogs: () => [],
  getCurrentOfficer: () => '',
  requireLogin: () => false,
  isFirebaseReady: () => false,
  db: null,
  doc: null,
  updateDoc: null,
  addDoc: null,
  collection: null,
  serverTimestamp: null,
  renderAssetListTable: () => {},
  updateDashboardUI: () => {},
  renderMapPins: () => {},
  renderHistoryTable: () => {}
};

export function initRepairController(ctx) {
  _ctx = { ..._ctx, ...ctx };
}

export async function markAssetRepairing(assetId) {
  const asset = _ctx.getAssetsList().find(a => a.assetId?.toLowerCase() === assetId?.toLowerCase());
  if (!asset) return;

  if (!confirm(`ต้องการส่งซ่อมอุปกรณ์ [${assetId}] ใช่ไหม?\nสถานะจะเปลี่ยนเป็น "🛠️ อยู่ระหว่างส่งซ่อม"`)) {
    return;
  }

  const now = new Date();
  asset.status = 'REPAIRING';
  asset.repairSentAt = now.toISOString();
  asset.repairSentBy = _ctx.getCurrentOfficer() || 'ช่างเทคนิค';

  // บันทึกประวัติการส่งซ่อมเข้า _ctx.getInspectionLogs()
  const repairLog = {
    id: `REPAIR_LOG_${Date.now()}`,
    assetId: assetId,
    inspector: _ctx.getCurrentOfficer() || 'ช่างเทคนิค',
    status: 'REPAIRING',
    details: 'ส่งซ่อมบำรุง / นำส่งแก้ไข',
    notes: 'ส่งซ่อมบำรุงอุปกรณ์เนื่องจากมีรายงานข้อบกพร่อง',
    photoURL: '',
    timestampStr: now.toLocaleString('th-TH'),
    timestampISO: now.toISOString()
  };

  _ctx.getInspectionLogs().unshift(repairLog);
  storageService.set('pyh_inspection_logs', _ctx.getInspectionLogs());
  storageService.set('pyh_assets_data', _ctx.getAssetsList());

  if (_ctx.isFirebaseReady() && _ctx.db) {
    try {
      if (asset.firestoreId) {
        await _ctx.updateDoc(_ctx.doc(_ctx.db, "assets", asset.firestoreId), {
          status: 'REPAIRING',
          repairSentAt: _ctx.serverTimestamp(),
          repairSentBy: asset.repairSentBy
        });
      }
      await _ctx.addDoc(_ctx.collection(_ctx.db, "inspection_logs"), {
        ...repairLog,
        timestamp: _ctx.serverTimestamp()
      });
    } catch (err) {
      console.warn("Firestore update error on markAssetRepairing", err);
    }
  }

  alert(`🛠️ นำส่งซ่อมอุปกรณ์ [${assetId}] เรียบร้อยแล้ว`);
  _ctx.renderAssetListTable();
  _ctx.updateDashboardUI();
  _ctx.renderMapPins();
  _ctx.renderHistoryTable();
};

export function openRepairCompleteModal(assetId) {
  const asset = _ctx.getAssetsList().find(a => a.assetId?.toLowerCase() === assetId?.toLowerCase());
  if (!asset) return;

  const modal = document.getElementById('repair-complete-modal');
  const targetIdInput = document.getElementById('repair-target-asset-id');
  const modalTitle = document.getElementById('repair-modal-title');
  const techNameInput = document.getElementById('repair-technician-name');
  const notesInput = document.getElementById('repair-notes-input');

  if (targetIdInput) targetIdInput.value = assetId;
  if (modalTitle) modalTitle.innerText = `✅ รายงานผลการซ่อม: ${assetId}`;
  if (techNameInput) techNameInput.value = _ctx.getCurrentOfficer() || '';
  if (notesInput) notesInput.value = '';

  if (modal) modal.style.display = 'flex';
};

export function closeRepairCompleteModal() {
  const modal = document.getElementById('repair-complete-modal');
  if (modal) modal.style.display = 'none';
};

export async function submitAssetRepaired() {
  const assetId = document.getElementById('repair-target-asset-id')?.value;
  const techName = document.getElementById('repair-technician-name')?.value.trim();
  const notes = document.getElementById('repair-notes-input')?.value.trim();
  const submitBtn = document.getElementById('repair-submit-btn');

  if (!assetId || !techName || !notes) {
    alert("กรุณากรอกข้อมูลช่างผู้ซ่อมและรายละเอียดการแก้ไขให้ครบถ้วน");
    return;
  }

  const asset = _ctx.getAssetsList().find(a => a.assetId?.toLowerCase() === assetId?.toLowerCase());
  if (!asset) return;

  if (submitBtn) {
    submitBtn.innerText = "กำลังบันทึก...";
    submitBtn.disabled = true;
  }

  try {
    const now = new Date();
    asset.status = 'READY';
    asset.lastRepairedAt = now.toISOString();
    asset.lastRepairedBy = techName;
    asset.lastRepairedNotes = notes;
    asset.lastChecked = now.toISOString();
    asset.lastInspector = techName;

    // บันทึก log เข้า _ctx.getInspectionLogs()
    const logEntry = {
      id: `REPAIRED_LOG_${Date.now()}`,
      assetId: assetId,
      inspector: techName + ' (บันทึกซ่อมเสร็จ)',
      status: 'READY',
      details: `ซ่อมแซมเสร็จสิ้น: ${notes}`,
      notes: `[การซ่อมบำรุง] ${notes}`,
      photoURL: '',
      timestampStr: now.toLocaleString('th-TH'),
      timestampISO: now.toISOString()
    };

    _ctx.getInspectionLogs().unshift(logEntry);
    storageService.set('pyh_inspection_logs', _ctx.getInspectionLogs());
    storageService.set('pyh_assets_data', _ctx.getAssetsList());

    if (_ctx.isFirebaseReady() && _ctx.db) {
      if (asset.firestoreId) {
        await _ctx.updateDoc(_ctx.doc(_ctx.db, "assets", asset.firestoreId), {
          status: 'READY',
          lastRepairedAt: _ctx.serverTimestamp(),
          lastRepairedBy: techName,
          lastRepairedNotes: notes,
          lastChecked: _ctx.serverTimestamp(),
          lastInspector: techName
        });
      }
      await _ctx.addDoc(_ctx.collection(_ctx.db, "inspection_logs"), {
        ...logEntry,
        timestamp: _ctx.serverTimestamp()
      });
    }

    alert(`🎉 ซ่อมแซมอุปกรณ์ [${assetId}] เสร็จสมบูรณ์แล้ว!\nสถานะอุปกรณ์กลับมาเป็น: ✅ พร้อมใช้งาน`);
    closeRepairCompleteModal();
    _ctx.renderAssetListTable();
    _ctx.updateDashboardUI();
    _ctx.renderMapPins();
    _ctx.renderHistoryTable();

  } catch (err) {
    alert("เกิดข้อผิดพลาดในการบันทึก: " + err.message);
  } finally {
    if (submitBtn) {
      submitBtn.innerText = "✅ ยืนยันซ่อมเสร็จ & คืนสถานะปกติ";
      submitBtn.disabled = false;
    }
  }
};

// ==========================================
