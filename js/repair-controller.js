// js/repair-controller.js
// โมดูลจัดการขั้นตอนส่งซ่อมบำรุงและปิดงานซ่อมอุปกรณ์

import { storageService } from './storage-service.js';
import { db as fbDb, doc as fbDoc, getDoc as fbGetDoc } from '../firebase-config.js';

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
// Quick QR Repair Report & SLA Tracking (Google Drive WebP Upload)
// ==========================================

const GAS_UPLOAD_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycby5up6B5G0zqFuD6tQVnSyxPnbEEPXoP_RntdmvyFc-140NCuLe08dsHTRWNtQoSop3/exec';

let compressedPhotoBase64 = "";

export function compressImageHighDetail(file, maxDimension = 1280, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > height && width > maxDimension) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else if (height > maxDimension) {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        let format = 'image/webp';
        let dataUrl = canvas.toDataURL(format, quality);

        if (!dataUrl.startsWith('data:image/webp')) {
          format = 'image/jpeg';
          dataUrl = canvas.toDataURL(format, quality);
        }

        const sizeKB = Math.round((dataUrl.length * 3) / 4 / 1024);
        resolve({ dataUrl, sizeKB, format });
      };
      img.onerror = (err) => reject(err);
      img.src = event.target.result;
    };
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
}

export async function uploadImageToGoogleDrive(base64DataUrl, assetId) {
  if (!base64DataUrl) return { imageUrl: '', driveUrl: '' };

  const timestamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const fileName = `${assetId}_${timestamp}_${Date.now().toString().slice(-4)}.webp`;

  const response = await fetch(GAS_UPLOAD_WEBAPP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      base64: base64DataUrl,
      mimeType: 'image/webp',
      fileName: fileName
    })
  });

  const result = await response.json();
  if (!result.success) {
    throw new Error(result.error || 'อัปโหลดรูปภาพไปยัง Google Drive ไม่สำเร็จ');
  }

  return {
    imageUrl: result.imageUrl,
    driveUrl: result.driveUrl
  };
}

export async function openQuickRepairForm(assetId) {
  const modal = document.getElementById('qrRepairModal');
  const form = document.getElementById('qrRepairForm');
  const successBox = document.getElementById('qrRepairSuccess');
  if (!modal || !form || !successBox) return;

  form.reset();
  form.style.display = 'block';
  successBox.style.display = 'none';
  compressedPhotoBase64 = "";
  const preview = document.getElementById('qrPhotoPreview');
  const placeholder = document.getElementById('qrPhotoPlaceholder');
  if (preview) preview.style.display = 'none';
  if (placeholder) {
    placeholder.innerHTML = '<span style="font-size: 24px;">📷</span><p>แตะเพื่อถ่ายภาพ หรือเลือกรูปภาพ</p>';
    placeholder.style.display = 'block';
  }
  const idInput = document.getElementById('qrAssetId');
  if (idInput) idInput.value = assetId;

  modal.style.display = 'flex';

  let localAsset = _ctx.getAssetsList().find(a => a.assetId?.toLowerCase() === assetId?.toLowerCase() || a.id === assetId);
  if (!localAsset && fbDb) {
    try {
      const snap = await fbGetDoc(fbDoc(fbDb, 'assets', assetId));
      if (snap.exists()) {
        localAsset = { id: snap.id, ...snap.data() };
      }
    } catch (err) {
      console.warn('ไม่สามารถดึงข้อมูลครุภัณฑ์จาก Firestore:', err);
    }
  }

  if (localAsset) {
    document.getElementById('qrAssetName').textContent = localAsset.name || `อุปกรณ์รหัส ${assetId}`;
    document.getElementById('qrAssetMeta').textContent = `รหัส: ${assetId} | จุดติดตั้ง: ${localAsset.location || '-'}`;
    document.getElementById('qrLocation').value = localAsset.location || '-';
  } else {
    document.getElementById('qrAssetName').textContent = `อุปกรณ์รหัส ${assetId}`;
    document.getElementById('qrAssetMeta').textContent = 'ไม่พบข้อมูลในทะเบียนหลัก (ยังสามารถส่งแจ้งซ่อมได้)';
  }
}

export function closeQrRepairModal() {
  const modal = document.getElementById('qrRepairModal');
  if (modal) modal.style.display = 'none';
  const cleanUrl = window.location.origin + window.location.pathname;
  window.history.replaceState({}, document.title, cleanUrl);
}

export async function handleQrPhotoPreview(input) {
  const file = input?.files?.[0];
  if (!file) return;

  const placeholder = document.getElementById('qrPhotoPlaceholder');
  const preview = document.getElementById('qrPhotoPreview');

  try {
    if (placeholder) placeholder.innerHTML = '<p>กำลังย่อขนาดและปรับความคมชัดภาพ...</p>';

    const compressed = await compressImageHighDetail(file, 1280, 0.75);
    compressedPhotoBase64 = compressed.dataUrl;

    if (preview) {
      preview.src = compressedPhotoBase64;
      preview.style.display = 'block';
    }
    if (placeholder) placeholder.style.display = 'none';
  } catch (error) {
    console.error('ไม่สามารถประมวลผลรูปภาพได้:', error);
    if (placeholder) placeholder.innerHTML = '<span style="font-size: 24px;">📷</span><p>เกิดข้อผิดพลาด กรุณาลองเลือกรูปใหม่</p>';
  }
}

export async function submitQuickRepairTicket(formData) {
  try {
    let photoUrls = { imageUrl: '', driveUrl: '' };

    if (formData.photoBase64) {
      photoUrls = await uploadImageToGoogleDrive(formData.photoBase64, formData.assetId);
    }

    const ticketId = `REP-${Date.now().toString().slice(-6)}`;
    const ticketPayload = {
      ticketId,
      assetId: formData.assetId,
      assetName: formData.assetName,
      location: formData.location,
      issueType: formData.issueType,
      description: formData.description || '',
      photoUrl: photoUrls.imageUrl,
      driveFileUrl: photoUrls.driveUrl,
      reporterName: formData.reporterName,
      reporterDept: formData.reporterDept,
      status: 'pending',
      priority: formData.priority || 'high',
      reportedAt: _ctx.serverTimestamp ? _ctx.serverTimestamp() : new Date().toISOString(),
      acknowledgedAt: null,
      resolvedAt: null,
      repairCost: 0,
      partsReplaced: ''
    };

    if (_ctx.isFirebaseReady() && _ctx.db && _ctx.addDoc && _ctx.collection) {
      await _ctx.addDoc(_ctx.collection(_ctx.db, 'repair_tickets'), ticketPayload);
      if (_ctx.doc && _ctx.updateDoc) {
        try {
          await _ctx.updateDoc(_ctx.doc(_ctx.db, 'assets', formData.assetId), {
            status: 'รอซ่อม',
            updatedAt: _ctx.serverTimestamp ? _ctx.serverTimestamp() : new Date().toISOString()
          });
        } catch (updateErr) {
          console.warn('ไม่สามารถอัปเดตสถานะใน assets โดยตรง:', updateErr);
        }
      }
    }

    return { success: true, ticketId };
  } catch (error) {
    console.error('ส่งใบแจ้งซ่อมไม่สำเร็จ:', error);
    return { success: false, error: error.message };
  }
}

export function calculateRepairSLA(reportedAt, resolvedAt, targetHours = 48) {
  if (!reportedAt) return { durationText: '-', isOverdue: false };

  const start = reportedAt.toDate ? reportedAt.toDate() : new Date(reportedAt);
  const end = resolvedAt
    ? (resolvedAt.toDate ? resolvedAt.toDate() : new Date(resolvedAt))
    : new Date();

  const diffHours = (end - start) / (1000 * 60 * 60);
  const days = Math.floor(diffHours / 24);
  const hours = Math.round(diffHours % 24);

  const durationText = days > 0 ? `${days} วัน ${hours} ชม.` : `${hours} ชม.`;
  const isOverdue = diffHours > targetHours;

  return {
    diffHours: Number(diffHours.toFixed(1)),
    durationText,
    isOverdue
  };
}

// ผูกฟังก์ชันกับ window สำหรับเรียกใช้จาก HTML และตรวจจับ URL ?assetId=...&mode=report
window.closeQrRepairModal = closeQrRepairModal;
window.handleQrPhotoPreview = handleQrPhotoPreview;

document.addEventListener('DOMContentLoaded', () => {
  const repairForm = document.getElementById('qrRepairForm');
  if (repairForm) {
    repairForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = document.getElementById('btnSubmitQrRepair');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'กำลังส่งข้อมูล...';
      }

      const formData = {
        assetId: document.getElementById('qrAssetId').value,
        assetName: document.getElementById('qrAssetName').textContent,
        location: document.getElementById('qrLocation').value,
        issueType: document.getElementById('qrIssueType').value,
        priority: repairForm.querySelector('input[name="priority"]:checked')?.value || 'high',
        description: document.getElementById('qrDescription').value,
        photoBase64: compressedPhotoBase64,
        reporterName: document.getElementById('qrReporterName').value,
        reporterDept: document.getElementById('qrReporterDept').value
      };

      const result = await submitQuickRepairTicket(formData);

      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'ส่งใบแจ้งซ่อมทันที';
      }

      if (result.success) {
        repairForm.style.display = 'none';
        const ticketEl = document.getElementById('createdTicketId');
        const successEl = document.getElementById('qrRepairSuccess');
        if (ticketEl) ticketEl.textContent = result.ticketId;
        if (successEl) successEl.style.display = 'block';
      } else {
        alert('เกิดข้อผิดพลาดในการส่งข้อมูล: ' + result.error);
      }
    });
  }

  const params = new URLSearchParams(window.location.search);
  if (params.get('assetId') && params.get('mode') === 'report') {
    openQuickRepairForm(params.get('assetId'));
  }
});
