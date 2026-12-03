import { storageService } from './storage-service.js';
// js/report-module.js
// ระบบสร้างรายงานการตรวจสอบเพื่อเสนอผู้บริหาร (Executive Inspection Report & Certification)

import {
  db, storage, auth, isFirebaseReady,
  doc, setDoc, getDoc, collection, getDocs, updateDoc, addDoc,
  ref, uploadBytes, getDownloadURL
} from '../firebase-config.js';
import { reportBuildingMetadata } from './report-constants.js';
import { getCleanName, cleanAssetType } from './constants.js';
import {
  toThaiNumerals,
  computeReportStats,
  generateExecutiveReport as _generateExecutiveReport,
  simulateFullInspection as _simulateFullInspection
} from './report-generator.js';
import {
  applyMemoStyles,
  updateMemoFontDisplay,
  setMemoFontExact,
  adjustTargetMemoFont,
  setMemoMarginExact,
  setMemoMarginPresetStandard,
  adjustMemoMargin,
  adjustMemoSpacing,
  toggleMemoEditToolbar,
  setExecBoxPosition,
  adjustExecBoxMarginTop,
  initExecBoxDraggable,
  initChefBoxDraggable,
  saveMemoEdits,
  resetMemoContent,
  renderOfficialMemo as _renderOfficialMemo,
  printExecutiveReport as _printExecutiveReport
} from './report-memo-view.js';

// Fallback helpers for standalone module access
function formatThaiFullDate(dateObj = new Date()) {
  if (typeof window.formatThaiFullDate === 'function') {
    return window.formatThaiFullDate(dateObj);
  }
  const thaiMonths = [
    "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
    "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"
  ];
  const d = dateObj.getDate();
  const m = thaiMonths[dateObj.getMonth()];
  const y = dateObj.getFullYear() + 543;
  return `วันที่ ${d} ${m} พ.ศ. ${y}`;
}

function requireLogin(actionName = 'ดำเนินการนี้') {
  if (typeof window.requireLogin === 'function') {
    return window.requireLogin(actionName);
  }
  return true;
}

let _appContext = {
  getAssetsList: () => (window.assetsList || []),
  getCurrentOfficer: () => (window.currentOfficer || ''),
  getCurrentUserRole: () => (window.currentUserRole || 'guest'),
  updateDashboardUI: () => (typeof window.updateDashboardUI === 'function' ? window.updateDashboardUI() : null),
  renderMapPins: () => (typeof window.renderMapPins === 'function' ? window.renderMapPins() : null),
  renderHistoryTable: () => (typeof window.renderHistoryTable === 'function' ? window.renderHistoryTable() : null),
  initAssets: () => (typeof window.initAssets === 'function' ? window.initAssets() : null)
};

function updateDashboardUI() {
  if (typeof _appContext.updateDashboardUI === 'function') _appContext.updateDashboardUI();
  else if (typeof window.updateDashboardUI === 'function') window.updateDashboardUI();
}

function renderMapPins() {
  if (typeof _appContext.renderMapPins === 'function') _appContext.renderMapPins();
  else if (typeof window.renderMapPins === 'function') window.renderMapPins();
}

function renderHistoryTable() {
  if (typeof _appContext.renderHistoryTable === 'function') _appContext.renderHistoryTable();
  else if (typeof window.renderHistoryTable === 'function') window.renderHistoryTable();
}

function initAssets() {
  if (typeof _appContext.initAssets === 'function') _appContext.initAssets();
  else if (typeof window.initAssets === 'function') window.initAssets();
}

export function initReportModule(context) {
  if (context) {
    _appContext = Object.assign(_appContext, context);
  }
}

// ==========================================
// 11. ระบบสร้างรายงานการตรวจสอบเพื่อเสนอผู้บริหาร (Executive Inspection Report)
// ==========================================

let currentReportFormat = 'memo'; // 'memo' = บันทึกข้อความราชการ, 'detailed' = รายงานสถิติละเอียด

// ผูกฟังก์ชันจัดการหน้าต่างบันทึกข้อความเข้ากับ window.*
window.setMemoFontExact = setMemoFontExact;
window.setMemoMarginExact = setMemoMarginExact;
window.setMemoMarginPresetStandard = setMemoMarginPresetStandard;
window.setExecBoxPosition = (pos) => setExecBoxPosition(pos, _appContext);
window.adjustExecBoxMarginTop = adjustExecBoxMarginTop;
window.initExecBoxDraggable = initExecBoxDraggable;
window.initChefBoxDraggable = initChefBoxDraggable;
window.adjustTargetMemoFont = adjustTargetMemoFont;
window.updateMemoFontDisplay = updateMemoFontDisplay;
window.applyMemoStyles = applyMemoStyles;
window.adjustMemoMargin = adjustMemoMargin;
window.adjustMemoSpacing = adjustMemoSpacing;
window.toggleMemoEditToolbar = toggleMemoEditToolbar;
window.saveMemoEdits = saveMemoEdits;
window.resetMemoContent = () => resetMemoContent(_appContext);
window.renderOfficialMemo = () => _renderOfficialMemo(_appContext);
window.generateExecutiveReport = () => _generateExecutiveReport(_appContext);
window.simulateFullInspection = () => _simulateFullInspection(_appContext);
window.printExecutiveReport = _printExecutiveReport;

// ระบบบันทึกลายมือชื่อเจ้าหน้าที่ (Signature Pad)
// ==============================================
let sigCanvas = null;
let sigCtx = null;
let isDrawingSig = false;
let currentSigDataUrl = null;
let sigTargetRole = 'inspector'; // 'inspector' or 'executive'

window.openSignatureModal = function(target = 'inspector') {
  sigTargetRole = target;
  currentSigDataUrl = null;
  const modal = document.getElementById('signature-modal');
  if (!modal) return;

  const modalTitle = document.getElementById('signature-modal-title');
  const modalSubtitle = document.getElementById('signature-modal-subtitle');
  if (modalTitle) {
    if (target === 'executive') {
      modalTitle.innerText = 'บันทึกลายมือชื่อผู้อำนวยการ';
    } else if (target === 'chef') {
      modalTitle.innerText = 'บันทึกลายมือชื่อหัวหน้ากลุ่มงานบริหารทั่วไป';
    } else {
      modalTitle.innerText = 'บันทึกลายมือชื่อเจ้าหน้าที่ช่าง';
    }
  }
  if (modalSubtitle) {
    if (target === 'executive') {
      modalSubtitle.innerText = 'วาดลายเซ็นหรืออัปโหลดรูปภาพลายเซ็น ผอ. เพื่อใส่ลงในเอกสาร';
    } else if (target === 'chef') {
      modalSubtitle.innerText = 'วาดลายเซ็นหรืออัปโหลดรูปภาพลายเซ็นของหัวหน้ากลุ่มงาน เพื่อเสนอ ผอ.';
    } else {
      modalSubtitle.innerText = 'วาดลายเซ็นหรืออัปโหลดรูปภาพลายเซ็นเพื่อใส่ลงในเอกสาร';
    }
  }

  // เคลียร์พรีวิวรูปถ้ามี
  const previewWrapper = document.getElementById('sig-preview-wrapper');
  const previewImg = document.getElementById('sig-preview-img');
  const fileInput = document.getElementById('sig-file-input');
  if (previewWrapper) previewWrapper.style.display = 'none';
  if (previewImg) previewImg.src = '';
  if (fileInput) fileInput.value = '';

  modal.classList.remove('hidden');

  setTimeout(() => {
    initSignatureCanvas();
  }, 100);
};

window.closeSignatureModal = function() {
  const modal = document.getElementById('signature-modal');
  if (modal) modal.classList.add('hidden');
};

function initSignatureCanvas() {
  sigCanvas = document.getElementById('signature-canvas');
  if (!sigCanvas) return;
  sigCtx = sigCanvas.getContext('2d');

  // ปรับความละเอียด Retina / High DPI
  const rect = sigCanvas.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  sigCanvas.width = (rect.width || 380) * scale;
  sigCanvas.height = 150 * scale;
  sigCtx.scale(scale, scale);

  sigCtx.strokeStyle = "#0f172a";
  sigCtx.lineWidth = 2.5;
  sigCtx.lineCap = "round";
  sigCtx.lineJoin = "round";

  // Event Listeners สำหรับเมาส์และทัชสกรีน
  const getPos = (e) => {
    const cRect = sigCanvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: clientX - cRect.left,
      y: clientY - cRect.top
    };
  };

  const startDraw = (e) => {
    e.preventDefault();
    isDrawingSig = true;
    const pos = getPos(e);
    sigCtx.beginPath();
    sigCtx.moveTo(pos.x, pos.y);
  };

  const draw = (e) => {
    if (!isDrawingSig) return;
    e.preventDefault();
    const pos = getPos(e);
    sigCtx.lineTo(pos.x, pos.y);
    sigCtx.stroke();
  };

  const stopDraw = (e) => {
    if (!isDrawingSig) return;
    isDrawingSig = false;
  };

  sigCanvas.onmousedown = startDraw;
  sigCanvas.onmousemove = draw;
  window.onmouseup = stopDraw;

  sigCanvas.ontouchstart = startDraw;
  sigCanvas.ontouchmove = draw;
  sigCanvas.ontouchend = stopDraw;

  window.clearSignature();
}

window.clearSignature = function() {
  if (!sigCanvas || !sigCtx) return;
  const rect = sigCanvas.getBoundingClientRect();
  sigCtx.clearRect(0, 0, rect.width || 380, 150);
  currentSigDataUrl = null;
};

window.switchSigTab = function(mode) {
  const drawTab = document.getElementById('sig-draw-container');
  const uploadTab = document.getElementById('sig-upload-container');
  const drawBtn = document.getElementById('tab-sig-draw');
  const uploadBtn = document.getElementById('tab-sig-upload');

  if (mode === 'draw') {
    if (drawTab) drawTab.style.display = 'block';
    if (uploadTab) uploadTab.style.display = 'none';
    if (drawBtn) { drawBtn.style.background = 'white'; drawBtn.style.color = '#0284c7'; drawBtn.style.fontWeight = '700'; }
    if (uploadBtn) { uploadBtn.style.background = 'transparent'; uploadBtn.style.color = '#64748b'; uploadBtn.style.fontWeight = '600'; }
    setTimeout(initSignatureCanvas, 50);
  } else {
    if (drawTab) drawTab.style.display = 'none';
    if (uploadTab) uploadTab.style.display = 'block';
    if (uploadBtn) { uploadBtn.style.background = 'white'; uploadBtn.style.color = '#0284c7'; uploadBtn.style.fontWeight = '700'; }
    if (drawBtn) { drawBtn.style.background = 'transparent'; drawBtn.style.color = '#64748b'; drawBtn.style.fontWeight = '600'; }
  }
};

window.handleSigFileUpload = function(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(e) {
    currentSigDataUrl = e.target.result;
    const previewWrapper = document.getElementById('sig-preview-wrapper');
    const previewImg = document.getElementById('sig-preview-img');
    if (previewImg && previewWrapper) {
      previewImg.src = currentSigDataUrl;
      previewWrapper.style.display = 'block';
    }
  };
  reader.readAsDataURL(file);
};

window.saveSignature = async function() {
  const uploadTab = document.getElementById('sig-upload-container');
  const isUploadMode = uploadTab && uploadTab.style.display !== 'none';

  let finalSigUrl = null;
  if (isUploadMode) {
    finalSigUrl = currentSigDataUrl;
  } else if (sigCanvas) {
    finalSigUrl = sigCanvas.toDataURL("image/png");
  }

  if (!finalSigUrl) {
    alert("กรุณาวาดลายเซ็นหรืออัปโหลดรูปภาพก่อนบันทึก");
    return;
  }

  const now = new Date();
  const fullThaiDateStr = formatThaiFullDate(now);

  if (sigTargetRole === 'executive') {
    // บันทึกลายเซ็นผู้อำนวยการ
    const defaultApprover = getCleanName(document.getElementById('report-approver-name')?.value.trim() || ((_appContext.getCurrentUserRole()) === 'executive' ? (_appContext.getCurrentOfficer()) : "นางสาวศิริพรรณ ชมพูภู่"));
    
    // ดึง decision ที่เคยเลือกไว้ หรือตั้งเป็น acknowledge
    let prevDecision = 'acknowledge';
    try {
      const rawDec = storageService.get('pyh_executive_decision');
      if (rawDec) {
        const d = JSON.parse(rawDec);
        if (d && d.decision) prevDecision = d.decision;
      }
    } catch(e) {}

    const certData = {
      approver: defaultApprover,
      decision: prevDecision,
      decisionLabel: (prevDecision === 'acknowledge') ? 'รับทราบ' : 'อนุมัติซ่อมแซม',
      signatureImg: finalSigUrl,
      certifiedAt: now.toISOString(),
      certifiedDateStr: fullThaiDateStr,
      certifiedTimeStr: now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
    };

    storageService.set('pyh_exec_certification', certData);
    storageService.set('pyh_executive_decision', JSON.stringify({
      decision: prevDecision,
      savedAt: now.toISOString()
    }));

    if (isFirebaseReady() && db) {
      try {
        await setDoc(doc(db, "system_state", "report_certifications"), {
          exec_cert: certData,
          exec_decision: { decision: prevDecision, savedAt: now.toISOString() },
          updatedAt: serverTimestamp()
        }, { merge: true });
      } catch (e) {
        console.warn("Firestore sync exec_cert error:", e);
      }
    }

    closeSignatureModal();
    renderExecutiveCertificationUI();
    alert("✍️ บันทึกลายมือชื่อของผู้อำนวยการลงในเอกสารเรียบร้อยแล้ว!");
  } else if (sigTargetRole === 'chef') {
    // บันทึกลายเซ็นหัวหน้ากลุ่มงานบริหารทั่วไป (นายคมสัน ศรีสิงห์)
    const defaultChef = getCleanName(document.getElementById('report-reviewer-name')?.value.trim() || "นายคมสัน ศรีสิงห์");
    const certData = {
      officer: defaultChef,
      role: 'chef_inspector',
      signatureImg: finalSigUrl,
      certifiedAt: now.toISOString(),
      certifiedDateStr: fullThaiDateStr,
      certifiedTimeStr: now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
    };

    storageService.set('pyh_chef_certification', certData);

    if (isFirebaseReady() && db) {
      try {
        await setDoc(doc(db, "system_state", "report_certifications"), {
          chef_cert: certData,
          updatedAt: serverTimestamp()
        }, { merge: true });
      } catch (e) {
        console.warn("Firestore sync chef_cert error:", e);
      }
    }

    closeSignatureModal();
    renderChefCertificationUI();
    alert("✍️ บันทึกลายมือชื่อของหัวหน้ากลุ่มงานบริหารทั่วไปลงในเอกสารเรียบร้อยแล้ว!");
  } else {
    // บันทึกลายเซ็นของช่างผู้ตรวจลง localStorage
    const cleanName = getCleanName((_appContext.getCurrentOfficer())) || "นายสุวิทย์ พวงสมบัติ";
    const certData = {
      officer: cleanName,
      role: 'inspector',
      signatureImg: finalSigUrl,
      certifiedAt: now.toISOString(),
      certifiedDateStr: fullThaiDateStr,
      certifiedTimeStr: now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
    };

    storageService.set('pyh_tech_certification', certData);

    if (isFirebaseReady() && db) {
      try {
        await setDoc(doc(db, "system_state", "report_certifications"), {
          tech_cert: certData,
          updatedAt: serverTimestamp()
        }, { merge: true });
      } catch (e) {
        console.warn("Firestore sync tech_cert error:", e);
      }
    }

    closeSignatureModal();
    renderTechCertificationUI();
    alert("✍️ บันทึกลายมือชื่อของเจ้าหน้าที่ช่างลงในเอกสารเรียบร้อยแล้ว!");
  }
};

window.setReportFormat = function (mode) {
  currentReportFormat = mode;
  const btnMemo = document.getElementById('btn-mode-memo');
  const btnDetailed = document.getElementById('btn-mode-detailed');
  const editToolbar = document.getElementById('memo-edit-toolbar');

  if (btnMemo && btnDetailed) {
    if (mode === 'memo') {
      btnMemo.style.background = '#ffffff';
      btnMemo.style.color = '#004d40';
      btnMemo.style.fontWeight = '700';

      btnDetailed.style.background = 'transparent';
      btnDetailed.style.color = '#ffffff';
      btnDetailed.style.fontWeight = '600';

      if (editToolbar) editToolbar.style.display = 'flex';
      const btnToggle = document.getElementById('btn-toggle-memo-toolbar');
      if (btnToggle) btnToggle.style.display = 'inline-flex';
    } else {
      btnDetailed.style.background = '#ffffff';
      btnDetailed.style.color = '#004d40';
      btnDetailed.style.fontWeight = '700';

      btnMemo.style.background = 'transparent';
      btnMemo.style.color = '#ffffff';
      btnMemo.style.fontWeight = '600';

      if (editToolbar) editToolbar.style.display = 'none';
      const btnToggle = document.getElementById('btn-toggle-memo-toolbar');
      if (btnToggle) btnToggle.style.display = 'none';
    }
  }

  window.renderSelectedReport();
};

window.renderSelectedReport = function () {
  if (currentReportFormat === 'memo') {
    window.renderOfficialMemo();
  } else {
    window.generateExecutiveReport();
  }
};

window.setExecutiveApproval = async function (decision, syncCloud = true) {
  const radAck = document.getElementById('rad-appr-ack');
  const radRepair = document.getElementById('rad-appr-repair');
  const lblAck = document.getElementById('lbl-appr-ack');
  const lblRepair = document.getElementById('lbl-appr-repair');
  const printAck = document.getElementById('print-appr-ack');
  const printRepair = document.getElementById('print-appr-repair');
  const dateStrEl = document.getElementById('exec-approval-date-str');

  const isAck = (decision === 'acknowledge');

  if (radAck) radAck.checked = isAck;
  if (radRepair) radRepair.checked = !isAck;

  // ปรับสไตล์ปุ่มที่ถูกเลือกบนหน้าจอ
  if (lblAck) {
    if (isAck) {
      lblAck.style.background = '#0284c7';
      lblAck.style.color = '#ffffff';
      lblAck.style.boxShadow = '0 2px 6px rgba(2, 132, 199, 0.35)';
    } else {
      lblAck.style.background = 'transparent';
      lblAck.style.color = '#334155';
      lblAck.style.boxShadow = 'none';
    }
  }

  if (lblRepair) {
    if (!isAck) {
      lblRepair.style.background = '#059669';
      lblRepair.style.color = '#ffffff';
      lblRepair.style.boxShadow = '0 2px 6px rgba(5, 150, 105, 0.35)';
    } else {
      lblRepair.style.background = 'transparent';
      lblRepair.style.color = '#334155';
      lblRepair.style.boxShadow = 'none';
    }
  }

  // อัปเดตข้อความที่จะออกเวลาสั่งพิมพ์ลงกระดาษ A4
  if (printAck) {
    printAck.innerHTML = isAck ? '<b>[ ✓ ] รับทราบ</b>' : '[ &nbsp; ] รับทราบ';
  }
  if (printRepair) {
    printRepair.innerHTML = !isAck ? '<b>[ ✓ ] อนุมัติซ่อมแซม</b>' : '[ &nbsp; ] อนุมัติซ่อมแซม';
  }

  // อัปเดตมุมมองบนหน้าจอสำหรับผู้ใช้ทั่วไปที่ไม่ใช่ผู้บริหาร (Read-only)
  const screenAck = document.getElementById('screen-view-ack');
  const screenRepair = document.getElementById('screen-view-repair');
  if (screenAck) {
    screenAck.innerHTML = isAck ? '<b style="color:#0284c7;">[ ✓ ] รับทราบ</b>' : '[ &nbsp; ] รับทราบ';
  }
  if (screenRepair) {
    screenRepair.innerHTML = !isAck ? '<b style="color:#059669;">[ ✓ ] อนุมัติซ่อมแซม</b>' : '[ &nbsp; ] อนุมัติซ่อมแซม';
  }

  // บันทึกวันที่ปัจจุบัน (รูปแบบทางการ: วันที่ 8 กันยายน พ.ศ. 2569)
  const today = new Date();
  const fullThaiDateStr = formatThaiFullDate(today);
  if (dateStrEl) {
    dateStrEl.innerText = fullThaiDateStr;
  }

  // ลงนามดิจิทัลคำสั่งการของผู้บริหาร (ใช้เฉพาะชื่อ-นามสกุล)
  const approverName = getCleanName(document.getElementById('report-approver-name')?.value.trim() || ((_appContext.getCurrentUserRole()) === 'executive' ? (_appContext.getCurrentOfficer()) : "นางสาวศิริพรรณ ชมพูภู่"));
  const certData = {
    approver: approverName,
    decision: decision,
    decisionLabel: isAck ? 'รับทราบ' : 'อนุมัติซ่อมแซม',
    certifiedAt: today.toISOString(),
    certifiedDateStr: fullThaiDateStr,
    certifiedTimeStr: today.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
  };

  try {
    storageService.set('pyh_executive_decision', JSON.stringify({
      decision: decision,
      savedAt: today.toISOString()
    }));
    storageService.set('pyh_exec_certification', certData);
  } catch (e) { }

  // ซิงก์ขึ้น Firestore กลางทันที เฉพาะเมื่อ syncCloud เป็นจริง และผู้ใช้ได้ล็อกอินมีสิทธิ์เท่านั้น
  const isExecOrAdmin = ((_appContext.getCurrentUserRole()) === 'executive' || (_appContext.getCurrentUserRole()) === 'admin');
  if (syncCloud && isExecOrAdmin && isFirebaseReady() && db && auth && auth.currentUser) {
    try {
      await setDoc(doc(db, "system_state", "report_certifications"), {
        exec_cert: certData,
        exec_decision: { decision: decision, savedAt: today.toISOString() },
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (e) {
      console.warn("Firestore sync exec_cert error:", e);
    }
  }

  renderExecutiveCertificationUI();
};

window.revokeExecutiveApproval = async function () {
  if (!confirm("ต้องการยกเลิกการลงนามคำสั่งการของผู้บริหารเพื่อแก้ไขใหม่ใช่ไหม?")) return;
  storageService.remove('pyh_exec_certification');
  storageService.remove('pyh_executive_decision');

  if (isFirebaseReady() && db) {
    try {
      await setDoc(doc(db, "system_state", "report_certifications"), {
        exec_cert: null,
        exec_decision: null,
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (e) {
      console.warn("Firestore revoke exec_cert error:", e);
    }
  }

  const printAck = document.getElementById('print-appr-ack');
  const printRepair = document.getElementById('print-appr-repair');
  if (printAck) printAck.innerHTML = '[ &nbsp; ] รับทราบ';
  if (printRepair) printRepair.innerHTML = '[ &nbsp; ] อนุมัติซ่อมแซม';
  const screenAck = document.getElementById('screen-view-ack');
  const screenRepair = document.getElementById('screen-view-repair');
  if (screenAck) screenAck.innerHTML = '[ &nbsp; ] รับทราบ';
  if (screenRepair) screenRepair.innerHTML = '[ &nbsp; ] อนุมัติซ่อมแซม';
  const dateStrEl = document.getElementById('exec-approval-date-str');
  if (dateStrEl) dateStrEl.innerText = 'วันที่ ........ / ........ / ................';
  renderExecutiveCertificationUI();
};

window.renderExecutiveCertificationUI = function () {
  const container = document.getElementById('exec-cert-container');
  const nameEl = document.getElementById('report-display-exec-name');
  const dateEl = document.getElementById('exec-approval-date-str');
  if (!container) return;

  let cert = null;
  try {
    const raw = storageService.get('pyh_exec_certification');
    if (raw) cert = JSON.parse(raw);
  } catch (e) { }

  const defaultApprover = getCleanName(document.getElementById('report-approver-name')?.value.trim() || "นางสาวศิริพรรณ ชมพูภู่");
  const canManage = ((_appContext.getCurrentUserRole()) === 'executive' || (_appContext.getCurrentUserRole()) === 'admin');

  if (cert && cert.approver) {
    const cleanName = getCleanName(cert.approver) || defaultApprover;
    if (nameEl) nameEl.innerHTML = `( ${cleanName} )`;
    
    // แปลงวันที่ให้เป็นรูปแบบ "วันที่ 8 กันยายน พ.ศ. 2569" เสมอ
    let displayDate = cert.certifiedDateStr;
    if (!displayDate || displayDate.includes('/')) {
      const dt = cert.certifiedAt ? new Date(cert.certifiedAt) : new Date();
      displayDate = formatThaiFullDate(isNaN(dt.getTime()) ? new Date() : dt);
    }
    if (dateEl) dateEl.innerText = displayDate;

    let sigVisualHtml = '';
    if (cert.signatureImg) {
      sigVisualHtml = `<img src="${cert.signatureImg}" alt="ลายมือชื่อ ผอ." style="max-height:48px; max-width:140px; object-fit:contain; display:block; margin:0 auto;">`;
    } else {
      sigVisualHtml = `
        <span style="font-family:'TH Sarabun New', 'Sarabun', 'Cordia New', sans-serif; font-size:16px; font-weight:700; color:#0f172a; letter-spacing:0.5px; font-style:italic; line-height:1.2;">
          ${cleanName}
        </span>
      `;
    }

    // แสดงเฉพาะลายมือชื่อ/รูปภาพลายเซ็นเหนือเส้นประ
    container.innerHTML = `
      <div style="min-height:36px; display:flex; flex-direction:column; align-items:center; justify-content:flex-end;">
        ${sigVisualHtml}
        ${canManage ? `
          <div class="no-print" style="display:flex; gap:6px; margin-top:2px;">
            <button onclick="openSignatureModal('executive')"
              style="background:none; border:none; color:#0284c7; font-size:9.5px; cursor:pointer; text-decoration:underline; padding:0;">
              (วาด/เปลี่ยนลายเซ็น)
            </button>
            <button onclick="revokeExecutiveApproval()"
              style="background:none; border:none; color:#dc2626; font-size:9.5px; cursor:pointer; text-decoration:underline; padding:0;">
              (ยกเลิก)
            </button>
          </div>
        ` : ''}
      </div>
    `;
  } else {
    if (nameEl) nameEl.innerHTML = `( ${defaultApprover} )`;
    if (canManage) {
      container.innerHTML = `
        <div class="no-print" style="margin-bottom:4px; display:flex; gap:4px; justify-content:center;">
          <button onclick="openSignatureModal('executive')" class="btn-sm"
            style="background:linear-gradient(135deg, #0284c7, #0369a1); color:white; font-size:10.5px; padding:3px 10px; font-weight:700; border:none; border-radius:9999px; cursor:pointer; box-shadow:0 2px 5px rgba(2,132,199,0.25);">
            ✍️ วาดลายเซ็น
          </button>
          <button onclick="setExecutiveApproval('acknowledge')" class="btn-sm"
            style="background:linear-gradient(135deg, #00897b, #004d40); color:white; font-size:10.5px; padding:3px 10px; font-weight:700; border:none; border-radius:9999px; cursor:pointer; box-shadow:0 2px 5px rgba(0,105,92,0.25);">
            ลงนามชื่อ
          </button>
        </div>
        <div class="only-print" style="height:20px;"></div>
      `;
    } else {
      container.innerHTML = `
        <div class="no-print" style="display:inline-block; padding:3px 8px; background:#fffbeb; border:1px dashed #f59e0b; border-radius:6px; font-size:10.5px; color:#b45309;">
          ⏳ รอผู้บริหารลงนามคำสั่งการ
        </div>
        <div class="only-print" style="height:20px;"></div>
      `;
    }
  }
};

// ฟังก์ชันดึงค่าที่เคยเลือกไว้กลับมาแสดง
window.restoreExecutiveApproval = function () {
  try {
    const rawCert = storageService.get('pyh_exec_certification');
    if (rawCert) {
      const data = JSON.parse(rawCert);
      if (data && data.decision) {
        window.setExecutiveApproval(data.decision, false);
        return;
      }
    }
    const raw = storageService.get('pyh_executive_decision');
    if (raw) {
      const data = JSON.parse(raw);
      if (data && data.decision) {
        window.setExecutiveApproval(data.decision, false);
        return;
      }
    }
  } catch (e) { }

  if ((_appContext.getCurrentUserRole()) === 'executive') {
    const hasIssue = (_appContext.getAssetsList()).some(a => a.status === 'ISSUE');
    window.setExecutiveApproval(hasIssue ? 'repair' : 'acknowledge', false);
  } else {
    renderExecutiveCertificationUI();
  }
};

window.autoLoadExecutiveFullReport = function () {
  const reportControlsCard = document.getElementById('report-controls-card');
  const execToolbar = document.getElementById('executive-report-toolbar');

  if (reportControlsCard) reportControlsCard.style.display = 'none';
  if (execToolbar) execToolbar.style.display = 'block';

  if (typeof window.renderSelectedReport === 'function') {
    window.renderSelectedReport();
  }
};

// ==========================================
// 12. การรับรองผลการตรวจเช็กโดยนายช่าง (Digital Technician Certification)
// ==========================================
window.certifyTechnicianInspection = async function () {
  if ((_appContext.getCurrentUserRole()) !== 'inspector' && (_appContext.getCurrentUserRole()) !== 'admin') {
    alert("❌ เฉพาะเจ้าหน้าที่ช่างตรวจเช็กหรือผู้ดูแลระบบเท่านั้นที่สามารถกดรับรองผลตรวจได้");
    return;
  }

  const cleanName = getCleanName((_appContext.getCurrentOfficer())) || "นายสุวิทย์ พวงสมบัติ";
  const now = new Date();
  const fullThaiDateStr = formatThaiFullDate(now);
  const certData = {
    officer: cleanName,
    role: (_appContext.getCurrentUserRole()),
    certifiedAt: now.toISOString(),
    certifiedDateStr: fullThaiDateStr,
    certifiedTimeStr: now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
  };

  storageService.set('pyh_tech_certification', certData);

  // ซิงก์ขึ้น Firestore กลางทันที เพื่อให้อุปกรณ์เครื่องอื่นเห็นตราประทับตรงกัน
  if (isFirebaseReady() && db) {
    try {
      await setDoc(doc(db, "system_state", "report_certifications"), {
        tech_cert: certData,
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (e) {
      console.warn("Firestore sync tech_cert error:", e);
    }
  }

  alert(`✍️ นายช่าง [${certData.officer}] ได้ลงนามรับรองผลการตรวจเช็กเรียบร้อยแล้ว!\nระบบได้ส่งข้อมูลนี้ไปยังรายงานของผู้บริหารแล้ว`);
  renderTechCertificationUI();
};

window.revokeTechnicianInspection = async function () {
  if (!confirm("ต้องการยกเลิกการลงนามรับรองผลตรวจเพื่อแก้ไขข้อมูลใหม่ใช่ไหม?")) return;
  storageService.remove('pyh_tech_certification');

  if (isFirebaseReady() && db) {
    try {
      await setDoc(doc(db, "system_state", "report_certifications"), {
        tech_cert: null,
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (e) {
      console.warn("Firestore revoke tech_cert error:", e);
    }
  }

  const dateEl = document.getElementById('tech-sign-date-str');
  if (dateEl) dateEl.innerText = 'วันที่ ........ / ........ / ................';
  renderTechCertificationUI();
};

window.renderTechCertificationUI = function () {
  const container = document.getElementById('tech-cert-container');
  const nameEl = document.getElementById('report-display-tech-name');
  const dateEl = document.getElementById('tech-sign-date-str');
  if (!container) return;

  let cert = null;
  try {
    const raw = storageService.get('pyh_tech_certification');
    if (raw) cert = JSON.parse(raw);
  } catch (e) { }

  const defaultTech = getCleanName(document.getElementById('report-author-name')?.value.trim() || "นายสุวิทย์ พวงสมบัติ");

  if (cert && cert.officer) {
    const cleanName = getCleanName(cert.officer) || defaultTech;
    if (nameEl) nameEl.innerHTML = `( ${cleanName} )`;

    // แปลงวันที่ให้เป็นรูปแบบ "วันที่ 8 กันยายน พ.ศ. 2569" เสมอ
    let displayDate = cert.certifiedDateStr;
    if (!displayDate || displayDate.includes('/')) {
      const dt = cert.certifiedAt ? new Date(cert.certifiedAt) : new Date();
      displayDate = formatThaiFullDate(isNaN(dt.getTime()) ? new Date() : dt);
    }
    if (dateEl) dateEl.innerText = displayDate;

    const canRevoke = ((_appContext.getCurrentUserRole()) === 'inspector' || (_appContext.getCurrentUserRole()) === 'admin');

    let sigVisualHtml = '';
    if (cert.signatureImg) {
      sigVisualHtml = `<img src="${cert.signatureImg}" alt="ลายมือชื่อ" style="max-height:48px; max-width:140px; object-fit:contain; display:block; margin:0 auto;">`;
    } else {
      sigVisualHtml = `
        <span style="font-family:'TH Sarabun New', 'Sarabun', 'Cordia New', sans-serif; font-size:16px; font-weight:700; color:#0f172a; letter-spacing:0.5px; font-style:italic; line-height:1.2;">
          ${cleanName}
        </span>
      `;
    }

    // แสดงเฉพาะลายมือชื่อ/ชื่อผู้ลงนามเหนือเส้นประ เหมือนลงนามในเอกสารราชการจริง (ไม่มีกรอบตราประทับ ไม่มีเวลา)
    container.innerHTML = `
      <div style="min-height:36px; display:flex; flex-direction:column; align-items:center; justify-content:flex-end;">
        ${sigVisualHtml}
        ${canRevoke ? `
          <div class="no-print" style="display:flex; gap:6px; margin-top:2px;">
            <button onclick="openSignatureModal('inspector')"
              style="background:none; border:none; color:#0284c7; font-size:9.5px; cursor:pointer; text-decoration:underline; padding:0;">
              (วาด/เปลี่ยนลายเซ็น)
            </button>
            <button onclick="revokeTechnicianInspection()"
              style="background:none; border:none; color:#dc2626; font-size:9.5px; cursor:pointer; text-decoration:underline; padding:0;">
              (ยกเลิก)
            </button>
          </div>
        ` : ''}
      </div>
    `;
  } else {
    if (nameEl) nameEl.innerHTML = `( ${defaultTech} )`;
    if ((_appContext.getCurrentUserRole()) === 'inspector' || (_appContext.getCurrentUserRole()) === 'admin') {
      container.innerHTML = `
        <div class="no-print" style="margin-bottom:4px; display:flex; gap:4px; justify-content:center;">
          <button onclick="openSignatureModal('inspector')" class="btn-sm"
            style="background:linear-gradient(135deg, #0284c7, #0369a1); color:white; font-size:10.5px; padding:3px 10px; font-weight:700; border:none; border-radius:9999px; cursor:pointer; box-shadow:0 2px 5px rgba(2,132,199,0.25);">
            ✍️ วาดลายเซ็น
          </button>
          <button onclick="certifyTechnicianInspection()" class="btn-sm"
            style="background:linear-gradient(135deg, #00897b, #004d40); color:white; font-size:10.5px; padding:3px 10px; font-weight:700; border:none; border-radius:9999px; cursor:pointer; box-shadow:0 2px 5px rgba(0,105,92,0.25);">
            รับรองชื่อ
          </button>
        </div>
        <div class="only-print" style="height:20px;"></div>
      `;
    } else {
      container.innerHTML = `
        <div class="no-print" style="display:inline-block; padding:3px 8px; background:#fffbeb; border:1px dashed #f59e0b; border-radius:6px; font-size:10.5px; color:#b45309;">
          ⏳ รอช่างเทคนิคลงนามรับรองผล
        </div>
        <div class="only-print" style="height:20px;"></div>
      `;
    }
  }
};

// ==========================================
// 13. การรับรองผลการตรวจสอบโดยหัวหน้าผู้ตรวจสอบ (Digital Reviewer / Chef Inspector Certification)
// ==========================================
window.certifyChefInspection = async function () {
  const isChefOrAdmin = ((_appContext.getCurrentUserRole()) === 'chef_inspector' || (_appContext.getCurrentUserRole()) === 'chef inspector' || (_appContext.getCurrentUserRole()) === 'admin');
  if (!isChefOrAdmin) {
    alert("❌ เฉพาะหัวหน้าผู้ตรวจสอบ (Chef Inspector) หรือผู้ดูแลระบบเท่านั้นที่สามารถกดรับรองผลการตรวจสอบได้");
    return;
  }

  const cleanName = getCleanName((_appContext.getCurrentOfficer())) || "นายคมสันต์ ศรีสิงห์";
  const now = new Date();
  const fullThaiDateStr = formatThaiFullDate(now);
  const certData = {
    officer: cleanName,
    role: (_appContext.getCurrentUserRole()),
    certifiedAt: now.toISOString(),
    certifiedDateStr: fullThaiDateStr,
    certifiedTimeStr: now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
  };

  storageService.set('pyh_chef_certification', certData);

  // ซิงก์ขึ้น Firestore กลางทันที เพื่อให้อุปกรณ์เครื่องอื่นเห็นตราประทับตรงกัน
  if (isFirebaseReady() && db) {
    try {
      await setDoc(doc(db, "system_state", "report_certifications"), {
        chef_cert: certData,
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (e) {
      console.warn("Firestore sync chef_cert error:", e);
    }
  }

  alert(`✍️ ผู้ตรวจสอบ [${certData.officer}] ได้ลงนามรับรองผลการตรวจสอบเรียบร้อยแล้ว!\nระบบได้ส่งข้อมูลนี้ไปยังรายงานของผู้บริหารแล้ว`);
  renderChefCertificationUI();
};

window.revokeChefInspection = async function () {
  if (!confirm("ต้องการยกเลิกการลงนามรับรองผลการตรวจสอบเพื่อแก้ไขข้อมูลใหม่ใช่ไหม?")) return;
  storageService.remove('pyh_chef_certification');

  if (isFirebaseReady() && db) {
    try {
      await setDoc(doc(db, "system_state", "report_certifications"), {
        chef_cert: null,
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (e) {
      console.warn("Firestore revoke chef_cert error:", e);
    }
  }

  const dateEl = document.getElementById('chef-sign-date-str');
  if (dateEl) dateEl.innerText = 'วันที่ ........ / ........ / ................';
  renderChefCertificationUI();
};

window.setChefApproval = function(choice) {
  let cert = null;
  try {
    const raw = storageService.get('pyh_chef_certification');
    if (raw) cert = JSON.parse(raw);
  } catch(e) {}

  const prevSig = cert?.signatureImg || null;
  const defaultChef = getCleanName(document.getElementById('report-reviewer-name')?.value.trim() || "นายคมสัน ศรีสิงห์");
  const now = new Date();
  const fullThaiDateStr = formatThaiFullDate(now);

  const certData = {
    officer: cert?.officer || defaultChef,
    role: 'chef_inspector',
    choice: choice, // 'ack' or 'approve'
    signatureImg: prevSig,
    certifiedAt: now.toISOString(),
    certifiedDateStr: fullThaiDateStr,
    certifiedTimeStr: now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
  };

  storageService.set('pyh_chef_certification', certData);
  window.renderChefCertificationUI();
};

window.renderChefCertificationUI = function () {
  const container = document.getElementById('chef-cert-container');
  const memoContainer = document.getElementById('memo-chef-cert-container');
  const nameEl = document.getElementById('report-display-chef-name');
  const dateEl = document.getElementById('chef-sign-date-str');

  let cert = null;
  try {
    const raw = storageService.get('pyh_chef_certification');
    if (raw) cert = JSON.parse(raw);
  } catch (e) { }

  const defaultChef = getCleanName(document.getElementById('report-reviewer-name')?.value.trim() || "นายคมสัน ศรีสิงห์");
  const isChefOrAdmin = ((_appContext.getCurrentUserRole()) === 'chef_inspector' || (_appContext.getCurrentUserRole()) === 'chef inspector' || (_appContext.getCurrentUserRole()) === 'admin');

  // อัปเดตตัวเลือกในกล่องบันทึกข้อความ [ ] โปรดรับทราบ [ ] โปรดพิจารณาอนุมัติ
  const choice = cert?.choice || 'ack';
  const memoAckEl = document.getElementById('memo-chef-opt-ack');
  const memoApproveEl = document.getElementById('memo-chef-opt-approve');
  if (memoAckEl) {
    memoAckEl.innerHTML = (choice === 'ack') ? '<b>[ ✓ ] โปรดรับทราบ</b>' : '[ &nbsp; ] โปรดรับทราบ';
  }
  if (memoApproveEl) {
    memoApproveEl.innerHTML = (choice === 'approve') ? '<b>[ ✓ ] โปรดพิจารณาอนุมัติ</b>' : '[ &nbsp; ] โปรดพิจารณาอนุมัติ';
  }

  const cleanName = cert?.officer ? getCleanName(cert.officer) : defaultChef;

  let sigVisualHtml = '';
  if (cert && cert.signatureImg) {
    sigVisualHtml = `<img src="${cert.signatureImg}" alt="ลายมือชื่อ หน.กลุ่มงาน" style="max-height:48px; max-width:140px; object-fit:contain; display:block; margin:0 auto;">`;
  } else if (cert && cert.officer) {
    sigVisualHtml = `
      <span style="font-family:'TH Sarabun New', 'Sarabun', 'Cordia New', sans-serif; font-size:16px; font-weight:700; color:#0f172a; letter-spacing:0.5px; font-style:italic; line-height:1.2;">
        ${cleanName}
      </span>
    `;
  }

  // เติมลง memoContainer ในบันทึกข้อความ
  if (memoContainer) {
    if (sigVisualHtml) {
      memoContainer.innerHTML = `
        <div style="min-height:36px; display:flex; flex-direction:column; align-items:center; justify-content:flex-end;">
          ${sigVisualHtml}
          ${isChefOrAdmin ? `
            <div class="no-print" style="display:flex; gap:6px; margin-top:2px;">
              <button onclick="openSignatureModal('chef')"
                style="background:none; border:none; color:#4338ca; font-size:9.5px; cursor:pointer; text-decoration:underline; padding:0;">
                (วาด/เปลี่ยนลายเซ็น)
              </button>
              <button onclick="revokeChefInspection()"
                style="background:none; border:none; color:#dc2626; font-size:9.5px; cursor:pointer; text-decoration:underline; padding:0;">
                (ยกเลิก)
              </button>
            </div>
          ` : ''}
        </div>
      `;
    } else {
      memoContainer.innerHTML = `
        <div class="no-print" style="margin-bottom:4px;">
          <button onclick="openSignatureModal('chef')" class="btn-sm"
            style="background:linear-gradient(135deg, #4338ca, #3730a3); color:white; font-size:11px; padding:3px 12px; font-weight:700; border:none; border-radius:9999px; cursor:pointer; box-shadow:0 2px 6px rgba(67,56,202,0.25);">
            ✍️ เซ็นชื่อ หน.กลุ่มงาน
          </button>
        </div>
        <div class="only-print" style="height:20px;"></div>
      `;
    }
  }

  // เติมลง container ของรายงานสถิติละเอียด (Detailed Report)
  if (container) {
    if (nameEl) nameEl.innerHTML = `( ${cleanName} )`;

    let displayDate = cert?.certifiedDateStr;
    if (!displayDate || displayDate.includes('/')) {
      const dt = cert?.certifiedAt ? new Date(cert.certifiedAt) : new Date();
      displayDate = formatThaiFullDate(isNaN(dt.getTime()) ? new Date() : dt);
    }
    if (dateEl) dateEl.innerText = displayDate;

    if (sigVisualHtml) {
      container.innerHTML = `
        <div style="min-height:24px; display:flex; flex-direction:column; align-items:center; justify-content:flex-end;">
          ${sigVisualHtml}
          ${isChefOrAdmin ? `
            <button onclick="revokeChefInspection()" class="no-print"
              style="background:none; border:none; color:#dc2626; font-size:9.5px; cursor:pointer; text-decoration:underline; margin-top:1px; padding:0;">
              (ยกเลิก/ลงนามใหม่)
            </button>
          ` : ''}
        </div>
      `;
    } else {
      if (isChefOrAdmin) {
        container.innerHTML = `
          <div class="no-print" style="margin-bottom:4px;">
            <button onclick="openSignatureModal('chef')" class="btn-sm"
              style="background:linear-gradient(135deg, #4338ca, #3730a3); color:white; font-size:11px; padding:4px 12px; font-weight:700; border:none; border-radius:9999px; cursor:pointer; box-shadow:0 2px 6px rgba(67,56,202,0.25);">
              ✍️ ลงนามรับรองผลตรวจ
            </button>
          </div>
          <div class="only-print" style="height:20px;"></div>
        `;
      } else {
        container.innerHTML = `
          <div class="no-print" style="display:inline-block; padding:3px 8px; background:#fffbeb; border:1px dashed #f59e0b; border-radius:6px; font-size:10.5px; color:#b45309;">
            ⏳ รอผู้ตรวจสอบรับรองผล
          </div>
          <div class="only-print" style="height:20px;"></div>
        `;
      }
    }
  }
};

