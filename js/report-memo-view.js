// js/report-memo-view.js
// โมดูลแสดงผลเอกสารบันทึกข้อความราชการ ปรับแต่งสไตล์แบบไม่ Re-render (No-Flicker) และสั่งพิมพ์

import { storageService } from './storage-service.js';
import { getCleanName } from './constants.js';
import { toThaiNumerals, computeReportStats } from './report-generator.js';

let memoLineSpacing = 1.25;
let memoMargins = { top: 1.5, bottom: 2.0, left: 3.0, right: 2.0 };
let memoExecBoxPosition = 'left';
let memoExecBoxOffset = { x: 0, y: 0 };
let memoExecBoxMarginTop = 16;
let memoChefBoxOffset = { x: 0, y: 0 };

let memoFontConfig = {
  title: 29,
  header: 20,
  body: 16,
  sign: 16
};

export function getMemoViewState() {
  return {
    memoLineSpacing,
    memoMargins,
    memoExecBoxPosition,
    memoExecBoxOffset,
    memoExecBoxMarginTop,
    memoChefBoxOffset,
    memoFontConfig
  };
}

/**
 * ปรับ CSS ของกระดาษบันทึกข้อความโดยตรง (ไม่สั่ง Re-render HTML ใหม่ทั้งฉบับ เพื่อป้องกันหน้าจอกระพริบ)
 */
export function applyMemoStyles() {
  const memoPaper = document.querySelector('.memo-paper');
  if (!memoPaper) return;

  memoPaper.style.paddingTop = `${memoMargins.top}cm`;
  memoPaper.style.paddingBottom = `${memoMargins.bottom}cm`;
  memoPaper.style.paddingLeft = `${memoMargins.left}cm`;
  memoPaper.style.paddingRight = `${memoMargins.right}cm`;

  const inTop = document.getElementById('margin-in-top');
  const inBottom = document.getElementById('margin-in-bottom');
  const inLeft = document.getElementById('margin-in-left');
  const inRight = document.getElementById('margin-in-right');
  if (inTop) inTop.value = memoMargins.top;
  if (inBottom) inBottom.value = memoMargins.bottom;
  if (inLeft) inLeft.value = memoMargins.left;
  if (inRight) inRight.value = memoMargins.right;

  memoPaper.style.lineHeight = memoLineSpacing;

  memoPaper.querySelectorAll('.memo-title-banner h1').forEach(el => {
    el.style.fontSize = `${memoFontConfig.title || 29}pt`;
  });

  memoPaper.querySelectorAll('.memo-info-table td, .memo-info-table td *').forEach(el => {
    el.style.fontSize = `${memoFontConfig.header}pt`;
  });

  memoPaper.querySelectorAll('.memo-section-heading, .memo-para').forEach(el => {
    el.style.fontSize = `${memoFontConfig.body}pt`;
  });

  memoPaper.querySelectorAll('.memo-sign-table, .memo-sign-table td, .memo-sign-table td *, #memo-chef-box-card, #memo-chef-box-card *, #memo-exec-box-card, #memo-exec-box-card *').forEach(el => {
    if (!el.classList.contains('no-print') && !el.closest('.no-print')) {
      el.style.fontSize = `${memoFontConfig.sign}pt`;
    }
  });

  try {
    storageService.set('pyh_memo_margins', memoMargins);
    storageService.set('pyh_memo_fonts', memoFontConfig);
  } catch (e) { }
}

export function updateMemoFontDisplay() {
  const target = document.getElementById('memo-font-target')?.value || 'all';
  const input = document.getElementById('memo-font-size-input');
  const disp = document.getElementById('memo-font-size-display');
  const currentVal = (target === 'all') ? memoFontConfig.body : (memoFontConfig[target] || 16);
  if (input) input.value = currentVal;
  if (disp) disp.innerText = `${currentVal}pt`;
}

export function setMemoFontExact(val) {
  const target = document.getElementById('memo-font-target')?.value || 'all';
  const size = Math.max(8, Math.min(48, parseFloat(val) || 16));

  if (target === 'all') {
    memoFontConfig.header = size;
    memoFontConfig.body = size;
    memoFontConfig.sign = Math.max(8, size - 1);
  } else {
    memoFontConfig[target] = size;
  }

  updateMemoFontDisplay();
  applyMemoStyles();
}

export function adjustTargetMemoFont(delta) {
  const target = document.getElementById('memo-font-target')?.value || 'all';

  if (target === 'all') {
    memoFontConfig.header = Math.max(12, Math.min(22, memoFontConfig.header + delta));
    memoFontConfig.body = Math.max(12, Math.min(22, memoFontConfig.body + delta));
    memoFontConfig.sign = Math.max(11, Math.min(20, memoFontConfig.sign + delta));
  } else if (target === 'title') {
    memoFontConfig.title = Math.max(18, Math.min(48, (memoFontConfig.title || 29) + delta));
  } else if (target === 'header') {
    memoFontConfig.header = Math.max(12, Math.min(22, memoFontConfig.header + delta));
  } else if (target === 'body') {
    memoFontConfig.body = Math.max(12, Math.min(22, memoFontConfig.body + delta));
  } else if (target === 'sign') {
    memoFontConfig.sign = Math.max(11, Math.min(20, memoFontConfig.sign + delta));
  }

  updateMemoFontDisplay();
  applyMemoStyles();
}

export function setMemoMarginExact(side, val) {
  const num = Math.max(0.5, Math.min(5.0, parseFloat(val) || 2.0));
  if (memoMargins[side] !== undefined) {
    memoMargins[side] = parseFloat(num.toFixed(1));
  }
  applyMemoStyles();
}

export function setMemoMarginPresetStandard() {
  memoMargins = { top: 2.0, bottom: 2.0, left: 2.5, right: 2.0 };
  applyMemoStyles();
}

export function adjustMemoMargin(deltaMm) {
  const newLeft = parseFloat((memoMargins.left + (deltaMm / 10)).toFixed(1));
  const newRight = parseFloat((memoMargins.right + (deltaMm / 10)).toFixed(1));
  if (newLeft < 1.0 || newLeft > 4.5) return;
  memoMargins.left = newLeft;
  memoMargins.right = Math.max(1.0, newRight);
  applyMemoStyles();
}

export function adjustMemoSpacing(delta) {
  memoLineSpacing = Math.max(1.15, Math.min(1.85, parseFloat((memoLineSpacing + delta).toFixed(2))));
  applyMemoStyles();
}

export function toggleMemoEditToolbar() {
  const editToolbar = document.getElementById('memo-edit-toolbar');
  if (!editToolbar) return;
  const isHidden = (window.getComputedStyle(editToolbar).display === 'none');
  editToolbar.style.display = isHidden ? 'flex' : 'none';
}

export function setExecBoxPosition(pos, appContext) {
  memoExecBoxPosition = pos;
  memoExecBoxOffset = { x: 0, y: 0 };
  const btnLeft = document.getElementById('btn-exec-pos-left');
  const btnRight = document.getElementById('btn-exec-pos-right');
  if (btnLeft && btnRight) {
    if (pos === 'left') {
      btnLeft.style.background = '#ffffff';
      btnLeft.style.color = '#004d40';
      btnLeft.style.fontWeight = '700';
      btnRight.style.background = 'rgba(255,255,255,0.2)';
      btnRight.style.color = '#ffffff';
      btnRight.style.fontWeight = '600';
    } else {
      btnRight.style.background = '#ffffff';
      btnRight.style.color = '#004d40';
      btnRight.style.fontWeight = '700';
      btnLeft.style.background = 'rgba(255,255,255,0.2)';
      btnLeft.style.color = '#ffffff';
      btnLeft.style.fontWeight = '600';
    }
  }
  renderOfficialMemo(appContext);
}

export function adjustExecBoxMarginTop(delta) {
  memoExecBoxMarginTop = Math.max(-20, Math.min(80, memoExecBoxMarginTop + delta));
  const box = document.getElementById('memo-exec-box-card');
  if (box) box.style.marginTop = `${memoExecBoxMarginTop}px`;
}

// Helper กลางสำหรับ Drag & Drop กล่องข้อความ (ลดโค้ดซ้ำระหว่าง Exec Box และ Chef Box)
function attachBoxDraggable(boxId, handleId, offsetObj, storageKey) {
  const box = document.getElementById(boxId);
  const handle = document.getElementById(handleId);
  if (!box) return;

  const targetEl = handle || box;
  let isDragging = false;
  let startX = 0, startY = 0, origX = 0, origY = 0;

  const onStart = (e) => {
    if (e.target.closest('button') || e.target.closest('input') || e.target.closest('span[onclick]')) return;
    isDragging = true;
    startX = e.touches ? e.touches[0].clientX : e.clientX;
    startY = e.touches ? e.touches[0].clientY : e.clientY;
    origX = offsetObj.x || 0;
    origY = offsetObj.y || 0;

    box.style.cursor = 'grabbing';
    box.style.zIndex = '30';
    box.style.opacity = '0.92';
    box.style.boxShadow = '0 10px 25px rgba(0,0,0,0.15)';
    e.preventDefault();
  };

  const onMove = (e) => {
    if (!isDragging) return;
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const cy = e.touches ? e.touches[0].clientY : e.clientY;
    offsetObj.x = Math.round(origX + (cx - startX));
    offsetObj.y = Math.round(origY + (cy - startY));
    box.style.transform = `translate(${offsetObj.x}px, ${offsetObj.y}px)`;
  };

  const onEnd = () => {
    if (!isDragging) return;
    isDragging = false;
    box.style.cursor = 'grab';
    box.style.zIndex = '1';
    box.style.opacity = '1';
    box.style.boxShadow = 'none';
    try {
      storageService.set(storageKey, offsetObj);
    } catch (e) { }
  };

  targetEl.onmousedown = onStart;
  targetEl.ontouchstart = onStart;
  window.addEventListener('mousemove', onMove);
  window.addEventListener('touchmove', onMove, { passive: false });
  window.addEventListener('mouseup', onEnd);
  window.addEventListener('touchend', onEnd);
}

export function initExecBoxDraggable() {
  attachBoxDraggable('memo-exec-box-card', 'memo-exec-box-drag-handle', memoExecBoxOffset, 'pyh_memo_exec_box_offset');
}

export function initChefBoxDraggable() {
  attachBoxDraggable('memo-chef-box-card', 'memo-chef-box-drag-handle', memoChefBoxOffset, 'pyh_memo_chef_box_offset');
}

export function saveMemoEdits() {
  const paper = document.querySelector('.memo-paper');
  if (!paper) return;

  const data = {
    dept: document.getElementById('memo-dept')?.innerText || '',
    tel: document.getElementById('memo-tel')?.innerText || '',
    docNo: document.getElementById('memo-doc-no')?.innerText || '',
    docDate: document.getElementById('memo-doc-date')?.innerText || '',
    subject: document.getElementById('memo-subject')?.innerText || '',
    to: document.getElementById('memo-to')?.innerText || '',
    authorName: document.getElementById('report-display-tech-name')?.innerText || '',
    authorPos: document.getElementById('report-display-tech-pos')?.innerText || '',
    bgText: document.getElementById('memo-para-bg')?.innerText || '',
    considerText: document.getElementById('memo-para-consider')?.innerText || '',
    proposeText: document.getElementById('memo-para-propose')?.innerText || '',
    savedAt: new Date().toISOString()
  };

  try {
    storageService.set('pyh_custom_memo_data', data);
  } catch (e) { }
}

export function resetMemoContent(appContext) {
  if (confirm("ต้องการคืนค่าข้อความและการจัดหน้าตามระเบียบงานสารบรรณเริ่มต้นใช่ไหม?")) {
    storageService.remove('pyh_custom_memo_data');
    storageService.remove('pyh_memo_exec_box_offset');
    storageService.remove('pyh_memo_chef_box_offset');
    storageService.remove('pyh_memo_margins');
    storageService.remove('pyh_memo_fonts');
    memoFontConfig = { title: 29, header: 20, body: 16, sign: 16 };
    memoMargins = { top: 1.5, bottom: 2.0, left: 3.0, right: 2.0 };
    memoLineSpacing = 1.25;
    memoExecBoxOffset = { x: 0, y: 0 };
    memoChefBoxOffset = { x: 0, y: 0 };
    memoExecBoxPosition = 'left';
    updateMemoFontDisplay();
    renderOfficialMemo(appContext);
  }
}

export function renderOfficialMemo(appContext) {
  const container = document.getElementById('report-content-body');
  if (!container) return;

  const assetsList = appContext.getAssetsList();
  const stats = computeReportStats(assetsList, 'all');
  const { totalAssets, checkedCount, readyCount, issueAssets, issueCount, fe, em } = stats;

  let saved = null;
  try {
    const raw = storageService.get('pyh_custom_memo_data');
    if (raw) saved = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (e) { }

  try {
    const rawMarg = storageService.get('pyh_memo_margins');
    if (rawMarg) memoMargins = Object.assign(memoMargins, typeof rawMarg === 'string' ? JSON.parse(rawMarg) : rawMarg);
    const rawFonts = storageService.get('pyh_memo_fonts');
    if (rawFonts) memoFontConfig = Object.assign(memoFontConfig, typeof rawFonts === 'string' ? JSON.parse(rawFonts) : rawFonts);
  } catch (e) { }

  const authorName = saved?.authorName || "นายพิรุฬห์ บุญเพ็ชร์";
  const authorPos = saved?.authorPos || "พนักงานทั่วไป";

  const deptVal = (saved?.dept && !saved.dept.includes('และงานซ่อมบำรุง') && !saved.dept.includes('อำเภอพยุหะคีรี'))
    ? saved.dept
    : "กลุ่มงานบริหารทั่วไป โรงพยาบาลพยุหะคีรี";
  const docNoVal = saved?.docNo || `นว ๐๐๓๓.๓/พิเศษ`;
  const docDateVal = saved?.docDate || `๒๔   ตุลาคม   ๒๕๖๙`;
  const subjectVal = saved?.subject || `รายงานผลการตรวจสอบความพร้อมอุปกรณ์ความปลอดภัยอัคคีภัยและโคมไฟฉุกเฉิน ประจำเดือนตุลาคม ๒๕๖๙`;
  const toVal = saved?.to || "ผู้อำนวยการโรงพยาบาลพยุหะคีรี";

  const defaultBgText = `ด้วย งานอาคารสถานที่และซ่อมบำรุง กลุ่มงานบริหารทั่วไป โรงพยาบาลพยุหะคีรี มีภารกิจในการดูแล บำรุงรักษา และกำกับความพร้อมใช้งานของระบบความปลอดภัยด้านกายภาพและสิ่งแวดล้อม ตามเกณฑ์ MOIT ๒ ข้อ ๒ (๒.๒) และมาตรฐาน HA ตอนที่ II (ENV 1-4) เพื่อประโยชน์และความปลอดภัยสูงสุดต่อผู้ป่วย ญาติ และบุคลากรผู้ปฏิบัติงาน ให้เป็นไปตามพระราชบัญญัติควบคุมอาคาร และมาตรฐานความปลอดภัยด้านอัคคีภัยในสถานพยาบาลอย่างเคร่งครัด`;

  let defectSummaryThai = "";
  if (issueCount > 0) {
    const issueIds = issueAssets.map(a => a.assetId).join(', ');
    defectSummaryThai = ` ทั้งนี้ ตรวจพบอุปกรณ์ที่มีข้อบกพร่อง/ชำรุดจำนวน ${toThaiNumerals(issueCount)} จุด ได้แก่ ${issueIds} ซึ่งได้ดำเนินการจัดเตรียมถังสำรองเปลี่ยนทดแทน และประสานงานส่งซ่อมแซม/อัดบรรจุสารเคมีใหม่เรียบร้อยแล้ว`;
  } else {
    defectSummaryThai = ` โดยไม่พบความชำรุดเสียหาย อุปกรณ์ทั้งหมดอยู่ในเกณฑ์พร้อมใช้งานตามมาตรฐานความปลอดภัยอย่างครบถ้วน`;
  }

  const defaultConsiderText = `งานอาคารสถานที่และซ่อมบำรุง ขอรายงานผลการตรวจสอบความพร้อมใช้งานของถังดับเพลิงมือถือและโคมไฟส่องสว่างฉุกเฉินทั่วทั้งโรงพยาบาลพยุหะคีรี ครอบคลุมทั้งสิ้น ๖ อาคาร รวม ${toThaiNumerals(totalAssets)} จุดตรวจ (ถังดับเพลิง ${toThaiNumerals(fe.total)} จุด และโคมไฟฉุกเฉิน ${toThaiNumerals(em.total)} จุด) ได้ดำเนินการตรวจเช็กสภาพความสมบูรณ์ แรงดันเกจ์ สลักนิรภัย และแบตเตอรี่สำรองแล้วเสร็จจำนวน ${toThaiNumerals(checkedCount)} จุด (${toThaiNumerals(Math.round((checkedCount / (totalAssets || 1)) * 100))}%) พบอุปกรณ์พร้อมใช้งานสมบูรณ์ ${toThaiNumerals(readyCount)} จุด${defectSummaryThai} เพื่อให้ระบบความปลอดภัยของโรงพยาบาลพยุหะคีรีมีมาตรฐานและความพร้อมใช้งานในระดับสูงสุดตลอด ๒๔ ชั่วโมง`;
  const defaultProposeText = `จึงเรียนมาเพื่อโปรดทราบ และพิจารณาอนุมัติดำเนินการตามมาตรการบำรุงรักษาอุปกรณ์ความปลอดภัยดังกล่าวต่อไป`;

  let bgText = saved?.bgText || defaultBgText;
  if (bgText && bgText.includes('(Environmental and Safety: HA ENV)')) {
    bgText = defaultBgText;
  }
  const considerText = saved?.considerText || defaultConsiderText;
  const proposeText = saved?.proposeText || defaultProposeText;

  const memoHtml = `
    <div class="memo-paper" style="padding-top:${memoMargins.top}cm; padding-bottom:${memoMargins.bottom}cm; padding-left:${memoMargins.left}cm; padding-right:${memoMargins.right}cm; line-height:${memoLineSpacing};" oninput="saveMemoEdits()">
      
      <div class="memo-header-top">
        <img src="assets/garuda.svg" alt="ตราครุฑ" class="memo-garuda-img">
        <div class="memo-title-banner">
          <h1 style="font-size:${memoFontConfig.title || 29}pt;">บันทึกข้อความ</h1>
        </div>
      </div>

      <table class="memo-info-table" style="font-size:${memoFontConfig.header}pt; border-collapse:collapse; width:100%; margin-bottom:8px;">
        <tr>
          <td colspan="2" style="padding-bottom:4px;">
            <div style="display:flex; align-items:flex-start;">
              <span class="memo-label" style="font-size:${memoFontConfig.header}pt; font-weight:700; min-width:95px; flex-shrink:0;">ส่วนราชการ</span>
              <div style="flex:1; line-height:1.25; font-size:16pt; font-weight:normal; margin-left:8px;">
                <span id="memo-dept" class="memo-editable" contenteditable="true" style="font-size:16pt;">${deptVal}</span>
              </div>
            </div>
          </td>
        </tr>
        <tr>
          <td style="width:50%; padding-bottom:4px;">
            <div style="display:flex; align-items:center;">
              <span class="memo-label" style="font-size:${memoFontConfig.header}pt; font-weight:700; min-width:25px; flex-shrink:0;">ที่</span>
              <span id="memo-doc-no" class="memo-editable" contenteditable="true" style="margin-left:8px; min-width:140px; font-size:16pt; font-weight:normal;">${docNoVal}</span>
            </div>
          </td>
          <td style="width:50%; padding-bottom:4px;">
            <div style="display:flex; align-items:center;">
              <span class="memo-label" style="font-size:${memoFontConfig.header}pt; font-weight:700; min-width:45px; flex-shrink:0;">วันที่</span>
              <span id="memo-doc-date" class="memo-editable" contenteditable="true" style="margin-left:8px; min-width:140px; font-size:16pt; font-weight:normal;">${docDateVal}</span>
            </div>
          </td>
        </tr>
        <tr>
          <td colspan="2" style="padding-bottom:4px;">
            <div style="display:flex; align-items:flex-start;">
              <span class="memo-label" style="font-size:${memoFontConfig.header}pt; font-weight:700; min-width:45px; flex-shrink:0;">เรื่อง</span>
              <div style="flex:1; line-height:1.25; font-size:16pt; font-weight:normal; margin-left:8px;">
                <span id="memo-subject" class="memo-editable" contenteditable="true" style="font-size:16pt;">${subjectVal}</span>
              </div>
            </div>
          </td>
        </tr>
        <tr>
          <td colspan="2" style="padding-top:4px; padding-bottom:8px;">
            <div style="display:flex; align-items:center;">
              <span class="memo-label" style="font-size:16pt; font-weight:normal; min-width:45px; flex-shrink:0;">เรียน</span>
              <span id="memo-to" class="memo-editable" contenteditable="true" style="margin-left:8px; font-size:16pt; font-weight:normal;">${toVal}</span>
            </div>
          </td>
        </tr>
      </table>

      <div id="memo-para-bg" class="memo-para memo-editable-block" contenteditable="true" style="font-size:${memoFontConfig.body}pt; text-indent:2.5cm; margin-bottom:8px; text-align:justify;">
        ${bgText}
      </div>

      <div id="memo-para-consider" class="memo-para memo-editable-block" contenteditable="true" style="font-size:${memoFontConfig.body}pt; text-indent:2.5cm; margin-bottom:8px; text-align:justify;">
        ${considerText}
      </div>

      <div id="memo-para-propose" class="memo-para memo-editable-block" contenteditable="true" style="font-size:${memoFontConfig.body}pt; text-indent:2.5cm; margin-top:8px; margin-bottom:18px; text-align:justify;">
        ${proposeText}
      </div>

      <table class="memo-sign-table" style="width:100%; font-size:${memoFontConfig.sign}pt; border-collapse:collapse; margin-top:24px;">
        <tr>
          <td style="width:50%;"></td>
          <td style="width:50%; vertical-align:top; text-align:center;">
            <div style="font-size:${memoFontConfig.sign}pt; margin-bottom:4px;">(ลงชื่อ)</div>
            <div id="tech-cert-container" style="min-height:36px; display:flex; justify-content:center; align-items:center;"></div>
            <div style="font-weight:normal; font-size:${memoFontConfig.sign}pt; margin-top:4px;">( <span id="report-display-tech-name" class="memo-editable" contenteditable="true">${authorName}</span> )</div>
            <div style="font-size:${memoFontConfig.sign}pt; color:#000000; margin-top:2px;">ตำแหน่ง <span id="report-display-tech-pos" class="memo-editable" contenteditable="true">${authorPos}</span></div>
          </td>
        </tr>
      </table>
    </div>
  `;

  container.innerHTML = memoHtml;

  initExecBoxDraggable();
  initChefBoxDraggable();

  if (typeof window.renderTechCertificationUI === 'function') window.renderTechCertificationUI();
  if (typeof window.renderChefCertificationUI === 'function') window.renderChefCertificationUI();
  if (typeof window.renderExecutiveCertificationUI === 'function') window.renderExecutiveCertificationUI();
  if (typeof window.restoreExecutiveApproval === 'function') window.restoreExecutiveApproval();

  applyMemoStyles();
  updateMemoFontDisplay();
}

export function printExecutiveReport() {
  if (typeof window.requireLogin === 'function' && !window.requireLogin('สั่งพิมพ์รายงานสรุปผล')) return;
  const reportContainer = document.getElementById('report-content-body');
  if (!reportContainer || !reportContainer.innerHTML.trim()) {
    if (typeof window.renderSelectedReport === 'function') window.renderSelectedReport();
  }

  const toolbar = document.getElementById('executive-report-toolbar');
  const header = document.querySelector('header');
  const userBar = document.querySelector('.user-bar');
  const navTabs = document.querySelector('.nav-tabs');

  const origToolbarDisplay = toolbar ? toolbar.style.getPropertyValue('display') : '';
  const origHeaderDisplay = header ? header.style.getPropertyValue('display') : '';
  const origUserBarDisplay = userBar ? userBar.style.getPropertyValue('display') : '';
  const origNavTabsDisplay = navTabs ? navTabs.style.getPropertyValue('display') : '';

  if (toolbar) toolbar.style.setProperty('display', 'none', 'important');
  if (header) header.style.setProperty('display', 'none', 'important');
  if (userBar) userBar.style.setProperty('display', 'none', 'important');
  if (navTabs) navTabs.style.setProperty('display', 'none', 'important');

  setTimeout(() => {
    window.print();
    if (toolbar) { if (origToolbarDisplay) toolbar.style.setProperty('display', origToolbarDisplay); else toolbar.style.removeProperty('display'); }
    if (header) { if (origHeaderDisplay) header.style.setProperty('display', origHeaderDisplay); else header.style.removeProperty('display'); }
    if (userBar) { if (origUserBarDisplay) userBar.style.setProperty('display', origUserBarDisplay); else userBar.style.removeProperty('display'); }
    if (navTabs) { if (origNavTabsDisplay) navTabs.style.setProperty('display', origNavTabsDisplay); else navTabs.style.removeProperty('display'); }
  }, 200);
}
