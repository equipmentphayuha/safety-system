// js/report-generator.js
// โมดูลคำนวณสถิติและสร้างรายงานสรุปผลละเอียดเสนอผู้บริหาร (Calculation Engine & Detailed Report)

import { storageService } from './storage-service.js';
import {
  db, isFirebaseReady,
  doc, setDoc, collection, addDoc
} from '../firebase-config.js';
import { reportBuildingMetadata } from './report-constants.js';
import { getCleanName } from './constants.js';

/**
 * แปลงเลขอารบิกเป็นเลขไทยสำหรับหนังสือราชการ
 */
export function toThaiNumerals(num) {
  if (num === null || num === undefined) return '';
  const thaiDigits = ['๐', '๑', '๒', '๓', '๔', '๕', '๖', '๗', '๘', '๙'];
  return String(num).replace(/[0-9]/g, d => thaiDigits[d]);
}

const DEFAULT_BUILDING_ORDER = [
  'building_er_lower',
  'building_er_upper',
  'building_hpc',
  'building_ipd',
  'building_nisit',
  'building_opd_dm'
];

/**
 * คำนวณสถิติภาพรวมและรายอาคารจากรายการอุปกรณ์ (Pure Function สำหรับทดสอบและใช้งานร่วมกัน)
 */
export function computeReportStats(assetsList = [], buildingFilter = 'all') {
  const safeList = Array.isArray(assetsList) ? assetsList : [];
  const rawTargetAssets = (buildingFilter === 'all')
    ? [...safeList]
    : safeList.filter(a => a.buildingId === buildingFilter);

  const targetAssets = rawTargetAssets.sort((a, b) => {
    const bIdxA = DEFAULT_BUILDING_ORDER.indexOf(a.buildingId);
    const bIdxB = DEFAULT_BUILDING_ORDER.indexOf(b.buildingId);
    const orderA = bIdxA !== -1 ? bIdxA : 999;
    const orderB = bIdxB !== -1 ? bIdxB : 999;
    if (orderA !== orderB) return orderA - orderB;

    const floorA = a.floor || 1;
    const floorB = b.floor || 1;
    if (floorA !== floorB) return floorA - floorB;

    const idComp = (a.assetId || '').localeCompare(b.assetId || '', undefined, { numeric: true, sensitivity: 'base' });
    if (idComp !== 0) return idComp;

    return (a.location || '').localeCompare(b.location || '', 'th');
  });

  const totalAssets = targetAssets.length;
  const checkedAssets = targetAssets.filter(a => a.lastChecked);
  const checkedCount = checkedAssets.length;
  const readyCount = targetAssets.filter(a => a.status === 'READY' && a.lastChecked).length;
  const issueAssets = targetAssets.filter(a => a.status === 'ISSUE');
  const issueCount = issueAssets.length;
  const uninspectedCount = totalAssets - checkedCount;

  const coverageRate = totalAssets > 0 ? Math.round((checkedCount / totalAssets) * 100) : 0;
  const readinessRate = checkedCount > 0 ? Math.round((readyCount / checkedCount) * 100) : 0;

  const feAssets = targetAssets.filter(a => (a.assetId || '').startsWith('PYH-FE') || (a.type || '').includes('ถังดับเพลิง'));
  const feChecked = feAssets.filter(a => a.lastChecked).length;
  const feReady = feAssets.filter(a => a.status === 'READY' && a.lastChecked).length;
  const feIssue = feAssets.filter(a => a.status === 'ISSUE').length;

  const emAssets = targetAssets.filter(a => (a.assetId || '').startsWith('PYH-EM') || (a.type || '').includes('ไฟฉุกเฉิน'));
  const emChecked = emAssets.filter(a => a.lastChecked).length;
  const emReady = emAssets.filter(a => a.status === 'READY' && a.lastChecked).length;
  const emIssue = emAssets.filter(a => a.status === 'ISSUE').length;

  return {
    targetAssets,
    totalAssets,
    checkedCount,
    readyCount,
    issueAssets,
    issueCount,
    uninspectedCount,
    coverageRate,
    readinessRate,
    fe: { total: feAssets.length, checked: feChecked, ready: feReady, issue: feIssue },
    em: { total: emAssets.length, checked: emChecked, ready: emReady, issue: emIssue }
  };
}

/**
 * สร้างรายงานสรุปผลแบบละเอียดเสนอผู้บริหาร (Executive Detailed Report)
 */
export function generateExecutiveReport(appContext) {
  const container = document.getElementById('report-content-body');
  if (!container) return;

  const assetsList = appContext.getAssetsList();
  const period = document.getElementById('report-period')?.value || "กันยายน 2569";
  const buildingFilter = document.getElementById('report-building-filter')?.value || "all";

  const authorName = getCleanName(document.getElementById('report-author-name')?.value.trim() || "นายพิรุฬห์ บุญเพ็ชร์");
  const authorPos = document.getElementById('report-author-pos')?.value.trim() || "พนักงานทั่วไป";
  const reviewerName = getCleanName(document.getElementById('report-reviewer-name')?.value.trim() || "นายคมสันต์ ศรีสิงห์");
  const reviewerPos = document.getElementById('report-reviewer-pos')?.value.trim() || "นักเทคนิคการแพทย์ปฏิบัติการ รักษาราชการแทน หัวหน้าฝ่ายบริหารทั่วไป";
  const approverName = getCleanName(document.getElementById('report-approver-name')?.value.trim() || "นางสาวศิริพรรณ ชมพูภู่");
  const approverPos = document.getElementById('report-approver-pos')?.value.trim() || "ผู้อำนวยการโรงพยาบาลพยุหะคีรี";

  const includeAllItems = document.getElementById('report-include-all-items')?.checked ?? true;

  const stats = computeReportStats(assetsList, buildingFilter);
  const {
    targetAssets, totalAssets, checkedCount, readyCount,
    issueAssets, issueCount, uninspectedCount, coverageRate, readinessRate,
    fe, em
  } = stats;

  const filterName = (buildingFilter === 'all')
    ? 'ทุกอาคารทั่วทั้งโรงพยาบาลพยุหะคีรี (6 อาคาร 48 จุดตรวจ)'
    : (reportBuildingMetadata[buildingFilter]?.name || buildingFilter);

  const reportDate = new Date().toLocaleDateString('th-TH', {
    year: 'numeric', month: 'long', day: 'numeric'
  });

  // สร้างแถวตารางวิเคราะห์รายอาคาร
  let buildingRowsHtml = '';
  const buildingKeys = (buildingFilter === 'all')
    ? Object.keys(reportBuildingMetadata)
    : [buildingFilter];

  buildingKeys.forEach((bId, idx) => {
    const meta = reportBuildingMetadata[bId] || { name: bId };
    const bAssets = assetsList.filter(a => a.buildingId === bId);
    const bTotal = bAssets.length;
    const bChecked = bAssets.filter(a => a.lastChecked).length;
    const bReady = bAssets.filter(a => a.status === 'READY' && a.lastChecked).length;
    const bIssue = bAssets.filter(a => a.status === 'ISSUE').length;
    const bRate = bChecked > 0 ? Math.round((bReady / bChecked) * 100) : 0;

    let statusBadge = '';
    if (bIssue > 0) {
      statusBadge = `<span class="badge badge-issue">พบชำรุด ${bIssue} จุด</span>`;
    } else if (bChecked === bTotal && bTotal > 0) {
      statusBadge = `<span class="badge badge-ready">พร้อมใช้งาน 100%</span>`;
    } else {
      statusBadge = `<span style="color:#d97706; font-size:12px; font-weight:600;">ตรวจแล้ว ${bChecked}/${bTotal} จุด</span>`;
    }

    buildingRowsHtml += `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td><b>${meta.name}</b></td>
        <td style="text-align:center;">${bTotal}</td>
        <td style="text-align:center;">${bChecked}</td>
        <td style="text-align:center; color:#15803d; font-weight:bold;">${bReady}</td>
        <td style="text-align:center; color:#dc2626; font-weight:bold;">${bIssue}</td>
        <td style="text-align:center;"><b>${bRate}%</b></td>
        <td style="text-align:center;">${statusBadge}</td>
      </tr>
    `;
  });

  // ตารางรายการอุปกรณ์ที่พบปัญหา
  let issueSectionHtml = '';
  if (issueCount > 0) {
    const issueRows = issueAssets.map((a, idx) => `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td><b>${a.assetId}</b></td>
        <td>${a.type}</td>
        <td>${a.building} (${a.location})</td>
        <td style="color:#dc2626; font-weight:600;">${a.urgency || 'แจ้งซ่อม/ตรวจสอบด่วน'}</td>
        <td>${a.lastInspector || '-'}</td>
      </tr>
    `).join('');

    issueSectionHtml = `
      <div class="report-section">
        <div class="report-section-title" style="color:#b91c1c; border-color:#ef4444;">
          ⚠️ 3. รายการอุปกรณ์ที่พบปัญหา / ชำรุด (Action Required)
        </div>
        <table class="report-table">
          <thead>
            <tr>
              <th style="width:40px; text-align:center;">ลำดับ</th>
              <th>รหัสอุปกรณ์</th>
              <th>ประเภท</th>
              <th>อาคาร / จุดติดตั้ง</th>
              <th>อาการ / ความเร่งด่วน</th>
              <th>ผู้ตรวจพบ</th>
            </tr>
          </thead>
          <tbody>${issueRows}</tbody>
        </table>
      </div>
    `;
  } else {
    issueSectionHtml = `
      <div class="report-section">
        <div class="report-section-title">✅ 3. รายการอุปกรณ์ที่พบปัญหา / ชำรุด</div>
        <div style="background:#f0fdf4; border:1px solid #bbf7d0; color:#166534; padding:12px 16px; border-radius:6px; font-size:13.5px;">
          <b>ไม่พบอุปกรณ์ชำรุดหรือบกพร่อง:</b> อุปกรณ์ความปลอดภัยทั้งหมดที่ได้รับการตรวจเช็กอยู่ในสภาพสมบูรณ์ พร้อมใช้งาน 100% ตามเกณฑ์มาตรฐาน HA และกรมสวัสดิการและคุ้มครองแรงงาน
        </div>
      </div>
    `;
  }

  // ตารางรายละเอียดครบทุกจุดตรวจ (ถ้าติ๊กเลือก)
  let fullListHtml = '';
  if (includeAllItems) {
    const allRows = targetAssets.map((a, idx) => {
      const statusText = a.lastChecked
        ? (a.status === 'READY' ? '<span style="color:#15803d; font-weight:bold;">✅ ปกติ</span>' : '<span style="color:#dc2626; font-weight:bold;">⚠️ ชำรุด</span>')
        : '<span style="color:#94a3b8;">⏳ ยังไม่ตรวจ</span>';
      const dateStr = a.lastChecked ? new Date(a.lastChecked).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : '-';
      return `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td><b>${a.assetId}</b></td>
          <td>${a.type}</td>
          <td>${a.building}</td>
          <td>${a.location}</td>
          <td style="text-align:center;">${statusText}</td>
          <td style="text-align:center;">${dateStr}</td>
        </tr>
      `;
    }).join('');

    fullListHtml = `
      <div class="report-section">
        <div class="report-section-title">📋 4. บัญชีรายละเอียดผลการตรวจเช็กประจำจุดทั้งหมด (${totalAssets} รายการ)</div>
        <table class="report-table">
          <thead>
            <tr>
              <th style="width:40px; text-align:center;">ลำดับ</th>
              <th>รหัสอุปกรณ์</th>
              <th>ประเภท</th>
              <th>อาคาร</th>
              <th>จุดติดตั้ง</th>
              <th style="text-align:center;">ผลการตรวจ</th>
              <th style="text-align:center;">วันที่ตรวจล่าสุด</th>
            </tr>
          </thead>
          <tbody>${allRows}</tbody>
        </table>
      </div>
    `;
  }

  // สรุปข้อเสนอแนะเชิงบริหาร
  const recommendationText = issueCount > 0
    ? `พบอุปกรณ์ชำรุดจำนวน ${issueCount} จุด ขอเสนอผู้อำนวยการพิจารณาอนุมัติจัดซื้อ/ซ่อมแซมทดแทนโดยเร่งด่วน เพื่อรักษามาตรฐานความปลอดภัยของผู้ป่วยและบุคลากร (HA ENV 1-4)`
    : (checkedCount < totalAssets
      ? `อยู่ระหว่างดำเนินการตรวจเช็กให้ครบทั้ง 100% (คงเหลืออีก ${uninspectedCount} จุด) ส่วนที่ตรวจแล้วมีความพร้อมใช้งาน ${readinessRate}%`
      : `ผลการตรวจเช็กครบถ้วน 100% และอุปกรณ์ทุกจุดมีความพร้อมใช้งานสมบูรณ์ตามเกณฑ์มาตรฐานความปลอดภัยในโรงพยาบาล`);

  const html = `
    <div class="report-paper">
      <div class="report-header-banner">
        <img src="moph_logo.svg" alt="ตราสำนักงานปลัดกระทรวงสาธารณสุข" class="report-moph-logo">
        <div class="report-header-text">
          <h2>รายงานผลการตรวจสอบความพร้อมใช้งานระบบความปลอดภัยและอุปกรณ์ดับเพลิง</h2>
          <p class="hosp-name">โรงพยาบาลพยุหะคีรี จังหวัดนครสวรรค์ (Phayuha Khiri Hospital)</p>
          <p class="report-meta-line">
            ประจำงวด: <b>${period}</b> &nbsp;|&nbsp; ขอบเขต: <b>${filterName}</b> &nbsp;|&nbsp; วันที่ออกรายงาน: <b>${reportDate}</b>
          </p>
        </div>
      </div>

      <div class="report-section">
        <div class="report-section-title">📊 1. สรุปภาพรวมความพร้อมใช้งาน (Executive KPIs)</div>
        <div class="report-kpi-grid">
          <div class="report-kpi-box">
            <h5>จำนวนอุปกรณ์ทั้งหมด</h5>
            <div class="val">${totalAssets} <span style="font-size:13px; font-weight:normal;">จุด</span></div>
          </div>
          <div class="report-kpi-box">
            <h5>ตรวจเช็กแล้ว</h5>
            <div class="val" style="color:#0284c7;">${checkedCount} <span style="font-size:13px; font-weight:normal;">(${coverageRate}%)</span></div>
          </div>
          <div class="report-kpi-box">
            <h5>พร้อมใช้งาน (Ready)</h5>
            <div class="val" style="color:#15803d;">${readyCount} <span style="font-size:13px; font-weight:normal;">(${readinessRate}%)</span></div>
          </div>
          <div class="report-kpi-box">
            <h5>ชำรุด / แจ้งซ่อม</h5>
            <div class="val" style="color:${issueCount > 0 ? '#dc2626' : '#15803d'};">${issueCount} <span style="font-size:13px; font-weight:normal;">จุด</span></div>
          </div>
        </div>

        <table class="report-table">
          <thead>
            <tr>
              <th>ประเภทอุปกรณ์ความปลอดภัย</th>
              <th style="text-align:center;">จำนวนทั้งหมด</th>
              <th style="text-align:center;">ตรวจเช็กแล้ว</th>
              <th style="text-align:center;">พร้อมใช้งาน (ปกติ)</th>
              <th style="text-align:center;">ชำรุด / ต้องแก้ไข</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><b>🧯 ถังดับเพลิง (สีแดง Dry Chemical / สีเขียว CO2)</b></td>
              <td style="text-align:center;">${fe.total}</td>
              <td style="text-align:center;">${fe.checked}</td>
              <td style="text-align:center; color:#15803d; font-weight:bold;">${fe.ready}</td>
              <td style="text-align:center; color:#dc2626; font-weight:bold;">${fe.issue}</td>
            </tr>
            <tr>
              <td><b>💡 โคมไฟฉุกเฉิน (Emergency Light)</b></td>
              <td style="text-align:center;">${em.total}</td>
              <td style="text-align:center;">${em.checked}</td>
              <td style="text-align:center; color:#15803d; font-weight:bold;">${em.ready}</td>
              <td style="text-align:center; color:#dc2626; font-weight:bold;">${em.issue}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="report-section">
        <div class="report-section-title">🏢 2. สรุปความพร้อมแยกตามอาคาร / หน่วยงาน</div>
        <table class="report-table">
          <thead>
            <tr>
              <th style="width:40px; text-align:center;">ลำดับ</th>
              <th>อาคาร / โซน</th>
              <th style="text-align:center;">ทั้งหมด</th>
              <th style="text-align:center;">ตรวจแล้ว</th>
              <th style="text-align:center;">พร้อมใช้</th>
              <th style="text-align:center;">ชำรุด</th>
              <th style="text-align:center;">ความพร้อม (%)</th>
              <th style="text-align:center;">สถานะประเมิน</th>
            </tr>
          </thead>
          <tbody>${buildingRowsHtml}</tbody>
        </table>
      </div>

      ${issueSectionHtml}
      ${fullListHtml}

      <div class="report-section">
        <div class="report-section-title">💡 5. สรุปผลการประเมินและข้อเสนอแนะเพื่อพิจารณา</div>
        <div style="background:#f8fafc; border:1px solid #cbd5e1; padding:12px 16px; border-radius:6px; font-size:13.5px; line-height:1.6;">
          ${recommendationText}
        </div>
      </div>

      <div class="report-signature-grid">
        <div class="report-sig-box">
          <div style="font-weight:bold; color:#004d40; margin-bottom:6px; font-size:13px;">๑. ผู้จัดทำและเสนอรายงาน</div>
          <div id="tech-cert-container" style="margin:6px 0;"></div>
          <div class="sig-line">
            ( ${authorName} )<br>
            ตำแหน่ง: ${authorPos}<br>
            วันที่: ${reportDate}
          </div>
        </div>

        <div class="report-sig-box">
          <div style="font-weight:bold; color:#004d40; margin-bottom:6px; font-size:13px;">๒. ผู้ตรวจสอบ (หัวหน้าเจ้าหน้าที่)</div>
          <div id="chef-cert-container" style="margin:6px 0;"></div>
          <div class="sig-line">
            ( ${reviewerName} )<br>
            ตำแหน่ง: ${reviewerPos}<br>
            วันที่: ${reportDate}
          </div>
        </div>

        <div class="report-sig-box">
          <div style="font-weight:bold; color:#004d40; margin-bottom:6px; font-size:13px;">๓. คำสั่งการผู้อำนวยการ</div>
          <div id="exec-approval-interactive-container" style="margin-top:6px;">
            <div class="exec-approval-box">
              <div class="exec-decision-row no-print">
                <label class="exec-radio-label" id="lbl-appr-ack">
                  <input type="radio" name="exec-decision" id="rad-appr-ack" value="ack" onchange="setExecutiveApproval('ack')"> ✅ ทราบ / อนุมัติ
                </label>
                <label class="exec-radio-label" id="lbl-appr-repair">
                  <input type="radio" name="exec-decision" id="rad-appr-repair" value="repair" onchange="setExecutiveApproval('repair')"> 🛠️ สั่งการซ่อมแซม
                </label>
              </div>
              <div class="print-only-decision">
                <span id="print-appr-ack">☐</span> ทราบ / อนุมัติ &nbsp;&nbsp;
                <span id="print-appr-repair">☐</span> สั่งการซ่อมแซม
              </div>
              <input type="text" id="exec-comment-input" class="exec-comment-input no-print" placeholder="ความเห็นเพิ่มเติมของ ผอ...." oninput="setExecutiveApproval(null)">
              <div id="exec-comment-print" class="print-only-comment" style="display:none; font-size:12px; color:#0f172a; margin-top:4px;"></div>
            </div>
          </div>
          <div id="exec-cert-container" style="margin:6px 0;"></div>
          <div class="sig-line" style="margin-top:16px;">
            ( ${approverName} )<br>
            ตำแหน่ง: ${approverPos}<br>
            วันที่: ${reportDate}
          </div>
        </div>
      </div>

      <div style="margin-top:20px; text-align:center; font-size:11px; color:#94a3b8; border-top:1px dashed #e2e8f0; padding-top:8px;">
        เอกสารฉบับนี้ออกโดยระบบบริหารจัดการความปลอดภัยอัจฉริยะ (Phayuha Hospital Safety Cloud) • ตรวจสอบความถูกต้องผ่านระบบ QR Code
      </div>
    </div>
  `;

  container.innerHTML = html;

  if (typeof window.renderTechCertificationUI === 'function') window.renderTechCertificationUI();
  if (typeof window.renderChefCertificationUI === 'function') window.renderChefCertificationUI();
  if (typeof window.renderExecutiveCertificationUI === 'function') window.renderExecutiveCertificationUI();
  if (typeof window.restoreExecutiveApproval === 'function') window.restoreExecutiveApproval();
}

/**
 * จำลองผลการตรวจเช็กประจำเดือนครบ 100%
 */
export async function simulateFullInspection(appContext) {
  if (typeof window.requireLogin === 'function' && !window.requireLogin('จำลองผลตรวจ 100%')) return;
  const assetsList = appContext.getAssetsList();
  if (!assetsList || assetsList.length === 0) {
    alert("ไม่พบข้อมูลอุปกรณ์ในระบบ กรุณารอสักครู่หรือรีเฟรชหน้าเว็บ");
    return;
  }

  if (!confirm(`⚡ ยืนยันการจำลองผลการตรวจเช็กครบ 100% สำหรับอุปกรณ์ทั้งหมด ${assetsList.length} จุด (ช่วงวันที่ 19 - 22 ตุลาคม 2569) ใช่หรือไม่?\n\n(ระบบจะสร้างประวัติการตรวจของช่าง "นายสุวิทย์ พวงสมบัติ" ให้ครบทุกจุดและพร้อมออกรายงานทันที)`)) {
    return;
  }

  const inspectorName = "นายสุวิทย์ พวงสมบัติ";
  const inspectorRole = "นายช่างเทคนิค";
  const logs = [];

  const now = new Date();
  const baseDate = new Date(now.getFullYear(), 9, 19, 8, 30, 0);

  assetsList.forEach((asset, idx) => {
    const dayOffset = idx % 4;
    const hourOffset = Math.floor(idx / 4) % 7;
    const minOffset = (idx * 7) % 60;
    const checkDate = new Date(baseDate.getTime() + dayOffset * 86400000 + hourOffset * 3600000 + minOffset * 60000);
    const isoStr = checkDate.toISOString();
    const thaiDateStr = checkDate.toLocaleString('th-TH', {
      year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    }) + " น.";

    asset.status = "READY";
    asset.lastChecked = isoStr;
    asset.lastInspector = inspectorName;
    asset.urgency = "ปกติ";

    const isFe = (asset.assetId || '').startsWith('PYH-FE') || (asset.type || '').includes('ถังดับเพลิง');
    const details = isFe
      ? { pressure: "ปกติ (เข็มอยู่โซนสีเขียว)", nozzle: "ปกติ (สายไม่แตกร้าว)", pin: "ปกติ (สลักและซีลสมบูรณ์)", body: "ปกติ (ตัวถังไม่เป็นสนิม)", location: "ปกติ (ไม่กีดขวางทางเดิน)" }
      : { battery: "ปกติ (สำรองไฟได้ > 2 ชม.)", bulb: "ปกติ (หลอดติดสว่างทั้ง 2 ดวง)", plug: "ปกติ (เสียบปลั๊กไฟชาร์จตลอดเวลา)", testBtn: "ปกติ (ทดสอบปุ่ม Test ไฟติด)" };

    logs.push({
      id: `sim_${asset.assetId}_${Date.now()}_${idx}`,
      assetId: asset.assetId,
      assetType: asset.type || (isFe ? "ถังดับเพลิงสีแดง" : "ไฟฉุกเฉิน"),
      building: asset.building || "",
      location: asset.location || "",
      inspector: `${inspectorName} (${inspectorRole})`,
      status: "READY",
      urgency: "ปกติ",
      notes: "ตรวจเช็กประจำเดือนตุลาคม ๒๕๖๙ สภาพสมบูรณ์พร้อมใช้งาน 100%",
      details,
      photoURL: "",
      timestampISO: isoStr,
      timestampStr: thaiDateStr
    });
  });

  storageService.set('pyh_assets_data', assetsList);
  storageService.set('pyh_inspection_logs', logs);

  try {
    let memoData = storageService.get('pyh_custom_memo_data');
    if (memoData) {
      memoData = typeof memoData === 'string' ? JSON.parse(memoData) : memoData;
      delete memoData.considerText;
      storageService.set('pyh_custom_memo_data', memoData);
    }
  } catch (e) { }

  let cloudSynced = false;
  if (isFirebaseReady() && db) {
    try {
      const assetPromises = assetsList.map(async (asset) => {
        const docId = asset.assetId.replace(/[^a-zA-Z0-9]/g, '_');
        await setDoc(doc(db, "assets", docId), {
          status: "READY",
          lastChecked: asset.lastChecked,
          lastInspector: inspectorName,
          urgency: "ปกติ"
        }, { merge: true });
      });

      const logPromises = logs.slice(0, 48).map(async (logItem) => {
        await addDoc(collection(db, "inspection_logs"), logItem);
      });

      await Promise.all([...assetPromises, ...logPromises]);
      cloudSynced = true;
    } catch (e) {
      console.warn("Simulate Cloud Sync Warning:", e.message);
    }
  }

  appContext.updateDashboardUI();
  appContext.renderMapPins();
  appContext.renderHistoryTable();
  if (typeof window.renderSelectedReport === 'function') window.renderSelectedReport();

  const cloudNotice = cloudSynced ? "\n☁️ บันทึกซิงก์ขึ้นระบบ Firebase Cloud สำเร็จเรียบร้อย!" : "\n💾 บันทึกในระบบเครื่องเรียบร้อย";
  alert(`⚡ จำลองผลการตรวจเช็กประจำเดือนตุลาคม ๒๕๖๙ เสร็จสิ้นครบ 100% (${assetsList.length} จุดตรวจ)\n• ช่วงวันที่ตรวจ: 19 - 22 ตุลาคม 2569\n• ผลการตรวจ: พร้อมใช้งานสมบูรณ์ครบ 100% ทั้งหมด ${assetsList.length} จุด (ไม่มีชำรุด)${cloudNotice}`);
}
