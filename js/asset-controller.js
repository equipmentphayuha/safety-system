// js/asset-controller.js
// โมดูลจัดการแก้ไข/ลบข้อมูลอุปกรณ์และหมายเหตุการตรวจเช็ก

import { storageService } from './storage-service.js';

let _ctx = {
  getAssetsList: () => [],
  setAssetsList: () => {},
  getInspectionLogs: () => [],
  getCurrentUserRole: () => 'guest',
  getCurrentOfficer: () => '',
  isFirebaseReady: () => false,
  db: null,
  doc: null,
  updateDoc: null,
  deleteDoc: null,
  getDocs: null,
  collection: null,
  serverTimestamp: null,
  renderAssetListTable: () => {},
  updateDashboardUI: () => {},
  renderMapPins: () => {},
  renderHistoryTable: () => {}
};

export function initAssetController(ctx) {
  _ctx = { ..._ctx, ...ctx };
}

export function openEditAssetModal(assetId) {
  const asset = _ctx.getAssetsList().find(a => a.assetId?.toLowerCase() === assetId?.toLowerCase());
  if (!asset) {
    alert("ไม่พบข้อมูลอุปกรณ์");
    return;
  }

  const modal = document.getElementById('edit-asset-modal');
  const origIdInput = document.getElementById('edit-asset-orig-id');
  const idInput = document.getElementById('edit-asset-id');
  const typeSelect = document.getElementById('edit-asset-type');
  const statusSelect = document.getElementById('edit-asset-status');
  const bldgSelect = document.getElementById('edit-asset-building');
  const floorInput = document.getElementById('edit-asset-floor');
  const locInput = document.getElementById('edit-asset-location');

  if (origIdInput) origIdInput.value = asset.assetId;
  if (idInput) idInput.value = asset.assetId;
  if (typeSelect) typeSelect.value = asset.type || 'ถังดับเพลิงสีแดง';
  if (statusSelect) statusSelect.value = asset.status || 'READY';
  if (bldgSelect) {
    if (asset.buildingId && bldgSelect.querySelector(`option[value="${asset.buildingId}"]`)) {
      bldgSelect.value = asset.buildingId;
    } else {
      // ค้นหาจากชื่ออาคาร
      const opt = Array.from(bldgSelect.options).find(o => o.text.includes(asset.building || '') || (asset.building || '').includes(o.text));
      if (opt) bldgSelect.value = opt.value;
    }
  }
  if (floorInput) floorInput.value = asset.floor || 1;
  if (locInput) locInput.value = asset.location || '';

  const modalTitle = document.getElementById('edit-asset-modal-title');
  if (modalTitle) modalTitle.innerText = `✏️ แก้ไขข้อมูล: ${asset.assetId}`;

  if (modal) modal.style.display = 'flex';
};

export function closeEditAssetModal() {
  const modal = document.getElementById('edit-asset-modal');
  if (modal) modal.style.display = 'none';
};

export async function submitEditAsset() {
  const origAssetId = document.getElementById('edit-asset-orig-id')?.value;
  const newAssetId = document.getElementById('edit-asset-id')?.value.trim();
  const type = document.getElementById('edit-asset-type')?.value;
  const status = document.getElementById('edit-asset-status')?.value;
  const bldgSelect = document.getElementById('edit-asset-building');
  const buildingId = bldgSelect?.value;
  const buildingName = bldgSelect?.options[bldgSelect.selectedIndex]?.text || '';
  const floor = parseInt(document.getElementById('edit-asset-floor')?.value) || 1;
  const location = document.getElementById('edit-asset-location')?.value.trim();
  const submitBtn = document.getElementById('edit-asset-submit-btn');

  if (!newAssetId || !location) {
    alert("กรุณากรอกรหัสอุปกรณ์และตำแหน่งติดตั้งให้ครบถ้วน");
    return;
  }

  // หากเปลี่ยนรหัส ตรวจสอบว่าไม่ไปซ้ำกับตัวอื่น
  if (newAssetId.toUpperCase() !== origAssetId.toUpperCase()) {
    const isDuplicate = _ctx.getAssetsList().some(a =>
      a.assetId?.toUpperCase() === newAssetId.toUpperCase() &&
      a.assetId?.toUpperCase() !== origAssetId.toUpperCase()
    );
    if (isDuplicate) {
      alert(`⚠️ รหัสอุปกรณ์ "${newAssetId}" มีอยู่ในระบบแล้ว กรุณาใช้รหัสอื่น`);
      return;
    }
  }

  const assetIndex = _ctx.getAssetsList().findIndex(a => a.assetId?.toLowerCase() === origAssetId?.toLowerCase());
  if (assetIndex === -1) {
    alert("ไม่พบข้อมูลอุปกรณ์เดิมในระบบ");
    return;
  }

  const asset = _ctx.getAssetsList()[assetIndex];

  try {
    if (submitBtn) {
      submitBtn.innerText = "⏳ กำลังบันทึก...";
      submitBtn.disabled = true;
    }

    const oldAssetId = asset.assetId;
    const oldBuildingId = asset.buildingId;

    // อัปเดตข้อมูลใน object
    asset.assetId = newAssetId;
    asset.type = type;
    asset.status = status;
    asset.building = buildingName;
    asset.buildingId = buildingId;
    asset.floor = floor;
    asset.location = location;
    asset.updatedAt = new Date().toISOString();

    // บันทึกลง LocalStorage
    storageService.set('pyh_assets_data', _ctx.getAssetsList());

    // หากมีการเปลี่ยนรหัสอุปกรณ์ ให้อัปเดตรหัสในประวัติการตรวจ (_ctx.getInspectionLogs()) ด้วย เพื่อไม่ให้ประวัติหลุด
    if (oldAssetId.toUpperCase() !== newAssetId.toUpperCase()) {
      _ctx.getInspectionLogs().forEach(l => {
        if (l.assetId?.toLowerCase() === oldAssetId.toLowerCase()) {
          l.assetId = newAssetId;
        }
      });
      storageService.set('pyh_inspection_logs', _ctx.getInspectionLogs());
    }

    // ซิงค์ Cloud Database (Firestore) หากเปิดใช้งานอยู่
    if (_ctx.isFirebaseReady() && _ctx.db) {
      try {
        if (asset.firestoreId) {
          await _ctx.updateDoc(_ctx.doc(_ctx.db, "assets", asset.firestoreId), {
            assetId: newAssetId,
            type,
            status,
            building: buildingName,
            buildingId,
            floor,
            location,
            updatedAt: _ctx.serverTimestamp()
          });
        }
      } catch (cloudErr) {
        console.warn("Firestore update error in submitEditAsset:", cloudErr);
      }
    }

    alert(`💾 แก้ไขข้อมูลอุปกรณ์ [${newAssetId}] เรียบร้อยแล้ว`);
    closeEditAssetModal();

    // อัปเดต UI ทั่วทั้งระบบ
    _ctx.renderAssetListTable();
    _ctx.updateDashboardUI();
    _ctx.renderMapPins();
    if (typeof window.renderRegisterExistingMarkers === 'function') {
      window.renderRegisterExistingMarkers();
    }
    _ctx.renderHistoryTable();

  } catch (err) {
    alert("เกิดข้อผิดพลาดในการบันทึก: " + err.message);
  } finally {
    if (submitBtn) {
      submitBtn.innerText = "💾 บันทึกการแก้ไข";
      submitBtn.disabled = false;
    }
  }
};

// ==========================================
// แก้ไขหมายเหตุการตรวจเช็ก (Edit Inspection Note)
// ==========================================
export function openEditInspectionNoteModal(logId) {
  if (_ctx.getCurrentUserRole() === 'guest') {
    alert("🔒 โหมดผู้เยี่ยมชม (Guest) ดูข้อมูลได้อย่างเดียวเท่านั้น\nกรุณาเข้าสู่ระบบด้วยบัญชีเจ้าหน้าที่เพื่อดำเนินการนี้");
    return;
  }
  const log = _ctx.getInspectionLogs().find(l => l.id === logId);
  if (!log) {
    alert("ไม่พบข้อมูลบันทึกการตรวจเช็กนี้");
    return;
  }

  const modal = document.getElementById('edit-inspection-note-modal');
  const logIdInput = document.getElementById('edit-note-log-id');
  const assetIdInput = document.getElementById('edit-note-asset-id');
  const displayAssetId = document.getElementById('edit-note-display-asset-id');
  const displayTime = document.getElementById('edit-note-display-time');
  const displayInspector = document.getElementById('edit-note-display-inspector');
  const noteTextarea = document.getElementById('edit-note-textarea');

  if (logIdInput) logIdInput.value = log.id;
  if (assetIdInput) assetIdInput.value = log.assetId || '';
  if (displayAssetId) displayAssetId.textContent = log.assetId || '-';
  if (displayTime) displayTime.textContent = log.timestampStr || log.timestampISO || '-';
  if (displayInspector) displayInspector.textContent = log.inspector || '-';
  if (noteTextarea) noteTextarea.value = (log.notes && log.notes !== '-') ? log.notes : '';

  if (modal) modal.style.display = 'flex';
};

export function closeEditInspectionNoteModal() {
  const modal = document.getElementById('edit-inspection-note-modal');
  if (modal) modal.style.display = 'none';
};

export async function submitEditInspectionNote() {
  const logId = document.getElementById('edit-note-log-id')?.value;
  const assetId = document.getElementById('edit-note-asset-id')?.value;
  const newNote = document.getElementById('edit-note-textarea')?.value.trim();
  const submitBtn = document.getElementById('edit-note-submit-btn');

  if (!logId) {
    alert("ไม่พบรหัสบันทึกการตรวจ");
    return;
  }

  const logIndex = _ctx.getInspectionLogs().findIndex(l => l.id === logId);
  if (logIndex === -1) {
    alert("ไม่พบบันทึกการตรวจในระบบ");
    return;
  }

  if (submitBtn) {
    submitBtn.innerText = "⏳ กำลังบันทึก...";
    submitBtn.disabled = true;
  }

  try {
    const updatedNote = newNote || "-";
    // อัปเดตใน Local State
    _ctx.getInspectionLogs()[logIndex].notes = updatedNote;
    storageService.set('pyh_inspection_logs', _ctx.getInspectionLogs());

    // อัปเดตใน Firebase Cloud Firestore
    if (_ctx.isFirebaseReady() && _ctx.db) {
      try {
        const logDocRef = _ctx.doc(_ctx.db, "inspection_logs", logId);
        await _ctx.updateDoc(logDocRef, {
          notes: updatedNote
        });
        console.log(`🔥 Updated notes for inspection log [${logId}] in Firestore`);

        // หากบันทึกนี้เป็นผลตรวจล่าสุดของอุปกรณ์ ให้อัปเดตหมายเหตุใน assets ด้วย (ถ้ามีฟิลด์)
        const assetIndex = _ctx.getAssetsList().findIndex(a => a.assetId?.toLowerCase() === assetId?.toLowerCase());
        if (assetIndex !== -1 && _ctx.getAssetsList()[assetIndex].firestoreId) {
          await _ctx.updateDoc(_ctx.doc(_ctx.db, "assets", _ctx.getAssetsList()[assetIndex].firestoreId), {
            lastNotes: updatedNote
          });
        }
      } catch (cloudErr) {
        console.warn("Firestore update error in submitEditInspectionNote:", cloudErr);
      }
    }

    alert(`💾 แก้ไขหมายเหตุการตรวจเช็กเรียบร้อยแล้ว`);
    closeEditInspectionNoteModal();
    _ctx.renderHistoryTable();

  } catch (err) {
    alert("เกิดข้อผิดพลาดในการบันทึก: " + err.message);
  } finally {
    if (submitBtn) {
      submitBtn.innerText = "💾 บันทึกหมายเหตุ";
      submitBtn.disabled = false;
    }
  }
};

// ==========================================
// สิทธิ์ Admin: ยกเลิกใช้งานอุปกรณ์แบบ Soft Delete (เก็บประวัติการตรวจไว้เป็นหลักฐาน)
// ==========================================
export async function adminDeleteAsset(assetId) {
  if (_ctx.getCurrentUserRole() !== 'admin') {
    alert("❌ คุณไม่มีสิทธิ์เข้าถึงฟังก์ชันนี้ (สำหรับแอดมินเท่านั้น)");
    return;
  }

  const assetIndex = _ctx.getAssetsList().findIndex(a => a.assetId?.toLowerCase() === assetId?.toLowerCase());
  if (assetIndex === -1) {
    alert("ไม่พบข้อมูลอุปกรณ์");
    return;
  }

  const asset = _ctx.getAssetsList()[assetIndex];
  const confirmMsg = `⚠️ ยืนยันการยกเลิกใช้งาน (Soft Delete) อุปกรณ์ [${asset.assetId}] หรือไม่?\n\n• ประเภท: ${asset.type || '-'}\n• อาคาร/จุดติดตั้ง: ${asset.building || ''} (${asset.location || '-'})\n\n📌 อุปกรณ์นี้จะถูกซ่อนออกจากผังและแดชบอร์ด (สถานะ DECOMMISSIONED)\nแต่ประวัติการตรวจเช็กย้อนหลังทั้งหมดจะยังคงเก็บรักษาไว้เป็นหลักฐาน และสามารถกู้คืนได้ทุกเมื่อ`;
  if (!confirm(confirmMsg)) return;

  try {
    const nowIso = new Date().toISOString();
    const prevStatus = (asset.status && asset.status !== 'DECOMMISSIONED') ? asset.status : 'READY';
    const officer = _ctx.getCurrentOfficer() || 'Admin';

    asset.previousStatus = prevStatus;
    asset.status = 'DECOMMISSIONED';
    asset.isDeleted = true;
    asset.deletedAt = nowIso;
    asset.deletedBy = officer;

    if (_ctx.isFirebaseReady() && _ctx.db) {
      try {
        const docId = asset.firestoreId || asset.assetId.replace(/[^a-zA-Z0-9]/g, '_');
        await _ctx.updateDoc(_ctx.doc(_ctx.db, "assets", docId), {
          previousStatus: prevStatus,
          status: 'DECOMMISSIONED',
          isDeleted: true,
          deletedAt: nowIso,
          deletedBy: officer
        });
      } catch (err) {
        console.warn("Firestore soft-delete update error:", err);
      }
    }

    storageService.set('pyh_assets_data', _ctx.getAssetsList());

    alert(`🗄️ ย้ายอุปกรณ์ [${asset.assetId}] ไปยังหมวดยกเลิกใช้งาน (Decommissioned) เรียบร้อยแล้ว\n(สามารถกดดูและกู้คืนได้จากตัวกรอง "อุปกรณ์ที่ยกเลิก/ลบแล้ว")`);
    _ctx.renderAssetListTable();
    _ctx.updateDashboardUI();
    _ctx.renderMapPins();
  } catch (e) {
    alert("เกิดข้อผิดพลาดในการยกเลิกอุปกรณ์: " + e.message);
  }
}

// ==========================================
// สิทธิ์ Admin: กู้คืนอุปกรณ์ที่ถูก Soft Delete กลับมาใช้งานปกติ
// ==========================================
export async function adminRestoreAsset(assetId) {
  if (_ctx.getCurrentUserRole() !== 'admin') {
    alert("❌ คุณไม่มีสิทธิ์เข้าถึงฟังก์ชันนี้ (สำหรับแอดมินเท่านั้น)");
    return;
  }

  const assetIndex = _ctx.getAssetsList().findIndex(a => a.assetId?.toLowerCase() === assetId?.toLowerCase());
  if (assetIndex === -1) {
    alert("ไม่พบข้อมูลอุปกรณ์");
    return;
  }

  const asset = _ctx.getAssetsList()[assetIndex];
  if (!confirm(`♻️ ยืนยันการกู้คืนอุปกรณ์ [${asset.assetId}] กลับมาใช้งานตามปกติหรือไม่?`)) return;

  try {
    const restoredStatus = (asset.previousStatus && ['READY', 'REPAIRING', 'ISSUE'].includes(asset.previousStatus))
      ? asset.previousStatus
      : 'READY';

    asset.isDeleted = false;
    asset.status = restoredStatus;
    asset.deletedAt = null;
    asset.deletedBy = null;
    asset.previousStatus = null;

    if (_ctx.isFirebaseReady() && _ctx.db) {
      try {
        const docId = asset.firestoreId || asset.assetId.replace(/[^a-zA-Z0-9]/g, '_');
        await _ctx.updateDoc(_ctx.doc(_ctx.db, "assets", docId), {
          isDeleted: false,
          status: restoredStatus,
          deletedAt: null,
          deletedBy: null,
          previousStatus: null
        });
      } catch (err) {
        console.warn("Firestore restore update error:", err);
      }
    }

    storageService.set('pyh_assets_data', _ctx.getAssetsList());

    alert(`✅ กู้คืนอุปกรณ์ [${asset.assetId}] กลับมาพร้อมใช้งานเรียบร้อยแล้ว`);
    _ctx.renderAssetListTable();
    _ctx.updateDashboardUI();
    _ctx.renderMapPins();
  } catch (e) {
    alert("เกิดข้อผิดพลาดในการกู้คืนอุปกรณ์: " + e.message);
  }
}

// ==========================================
// สิทธิ์ Admin: ลบอุปกรณ์อย่างถาวร (Hard Delete — สำหรับรายการที่ยกเลิกใช้งานแล้วเท่านั้น)
// ==========================================
export async function adminHardDeleteAsset(assetId) {
  if (_ctx.getCurrentUserRole() !== 'admin') {
    alert("❌ คุณไม่มีสิทธิ์เข้าถึงฟังก์ชันนี้ (สำหรับแอดมินเท่านั้น)");
    return;
  }

  const assetIndex = _ctx.getAssetsList().findIndex(a => a.assetId?.toLowerCase() === assetId?.toLowerCase());
  if (assetIndex === -1) {
    alert("ไม่พบข้อมูลอุปกรณ์");
    return;
  }

  const asset = _ctx.getAssetsList()[assetIndex];
  const confirmMsg = `🚨 คำเตือน: ยืนยันการลบถาวร (Hard Delete) อุปกรณ์ [${asset.assetId}] ออกจากฐานข้อมูลหรือไม่?\n\nการกระทำนี้ไม่สามารถย้อนกลับได้!`;
  if (!confirm(confirmMsg)) return;

  try {
    if (_ctx.isFirebaseReady() && _ctx.db && asset.firestoreId) {
      try {
        await _ctx.deleteDoc(_ctx.doc(_ctx.db, "assets", asset.firestoreId));
      } catch (err) {
        console.warn("Firestore deleteDoc error:", err);
      }
    }

    _ctx.getAssetsList().splice(assetIndex, 1);
    storageService.set('pyh_assets_data', _ctx.getAssetsList());

    alert(`🗑️ ลบข้อมูลอุปกรณ์ [${assetId}] ออกจากระบบอย่างถาวรเรียบร้อยแล้ว`);
    _ctx.renderAssetListTable();
    _ctx.updateDashboardUI();
    _ctx.renderMapPins();
  } catch (e) {
    alert("เกิดข้อผิดพลาดในการลบถาวร: " + e.message);
  }
}

// ==========================================
// สิทธิ์ Admin: ลบอุปกรณ์ทั้งหมด (Admin Delete All Assets)
// ==========================================
export async function adminDeleteAllAssets() {
  if (_ctx.getCurrentUserRole() !== 'admin') {
    alert("❌ คุณไม่มีสิทธิ์เข้าถึงฟังก์ชันนี้ (สำหรับแอดมินเท่านั้น)");
    return;
  }

  const currentCount = _ctx.getAssetsList().length;
  if (currentCount === 0) {
    alert("⚠️ ขณะนี้ไม่มีรายการอุปกรณ์ในระบบ");
    return;
  }

  const confirmFirst = confirm(`🚨 คำเตือนสำคัญมาก! (ลบอุปกรณ์ทั้งหมด)\n\nคุณกำลังจะลบอุปกรณ์ทั้งหมด ${currentCount} จุด ออกจากระบบและฐานข้อมูล Cloud อย่างถาวร!\n\nคุณแน่ใจหรือไม่ว่าต้องการดำเนินการต่อ?`);
  if (!confirmFirst) return;

  const confirmText = prompt(`⚠️ เพื่อยืนยันการลบอุปกรณ์ทั้งหมด ${currentCount} จุด\nกรุณาพิมพ์คำว่า "DELETE ALL" หรือ "ลบทั้งหมด" ในช่องด้านล่าง:`);
  if (confirmText !== 'DELETE ALL' && confirmText !== 'ลบทั้งหมด') {
    alert("❌ การยืนยันไม่ถูกต้อง ยกเลิกคำสั่งลบอุปกรณ์ทั้งหมดแล้ว");
    return;
  }

  try {
    let cloudDeleted = 0;

    if (_ctx.isFirebaseReady() && _ctx.db) {
      const snap = await _ctx.getDocs(_ctx.collection(_ctx.db, "assets"));
      for (const docSnap of snap.docs) {
        try {
          await _ctx.deleteDoc(_ctx.doc(_ctx.db, "assets", docSnap.id));
          cloudDeleted++;
        } catch (err) {
          console.warn("Error deleting cloud asset doc:", docSnap.id, err);
        }
      }
    }

    _ctx.setAssetsList([]);
    storageService.set('pyh_assets_data', []);

    _ctx.updateDashboardUI();
    _ctx.renderMapPins();
    _ctx.renderAssetListTable();
    if (typeof window.autoSuggestRegisterId === 'function') window.autoSuggestRegisterId();

    alert(`🗑️ ดำเนินการลบอุปกรณ์ทั้งหมดเรียบร้อยแล้ว!\n- ลบออกจากเครื่อง: ${currentCount} จุด\n- ลบออกจาก Firestore Cloud: ${cloudDeleted} รายการ\n\n(หากต้องการข้อมูลเริ่มต้นกลับมา สามารถกด 'นำเข้าข้อมูลสู่ระบบใหม่' ได้เสมอ)`);
  } catch (err) {
    alert("❌ เกิดข้อผิดพลาดในการลบอุปกรณ์ทั้งหมด: " + err.message);
  }
}
