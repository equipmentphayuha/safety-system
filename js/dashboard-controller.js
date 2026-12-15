// js/dashboard-controller.js
// จัดการการแสดงผล Dashboard, ตารางประวัติ, ตัวเลือกอาคาร, และรายการเดินตรวจ

import { floorConfigs, BUILDING_OPTIONS, isAssetActive } from './constants.js';

let ctx = {
  getAssetsList: () => [],
  getInspectionLogs: () => [],
  getCurrentMapMode: () => 'building_er_lower',
  getMap: () => null,
  getMarkers: () => []
};

export function initDashboardController(context) {
  ctx = { ...ctx, ...context };
}

export function renderHistoryTable() {
  const tbody = document.getElementById('history-rows');
  if (!tbody) return;
  tbody.innerHTML = "";

  const filterStatus = document.getElementById('history-filter-status')?.value || '';
  const keyword = (document.getElementById('history-search')?.value || '').toLowerCase();

  let logs = [...ctx.getInspectionLogs()];

  if (filterStatus) logs = logs.filter(l => l.status === filterStatus);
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
      <td data-label="สถานะ"><span class="badge ${isPass ? 'badge-ready' : 'badge-issue'}">${isPass ? '✓ ปกติ' : '! ชำรุด'}</span></td>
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

export function updateDashboardUI() {
  const activeAssets = ctx.getAssetsList().filter(isAssetActive);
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

  const analytics = generateExecutiveRiskAnalytics(activeAssets, ctx.getInspectionLogs());
  renderExecutiveRiskUI(analytics);
}

export function renderTechRoutingList() {
  const listEl = document.getElementById('tech-routing-list');
  if (!listEl) return;

  const currentMapMode = ctx.getCurrentMapMode();
  const assetsList = ctx.getAssetsList();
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
    <div style="background:linear-gradient(135deg, #f0fdfa 0%, #f8fafc 100%); border:1px solid #ccfbf1; border-radius:14px; padding:14px 18px; margin-bottom:16px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; box-shadow:0 2px 8px rgba(15, 118, 110, 0.05);">
      <div style="display:flex; align-items:center; gap:10px;">
        <span style="background:#0f766e; color:#fff; width:34px; height:34px; border-radius:10px; display:inline-flex; align-items:center; justify-content:center; font-size:1rem;">📋</span>
        <div>
          <div style="font-size:0.95rem; font-weight:700; color:#0f172a;">
            เส้นทางเดินตรวจ: ${bldgName}
          </div>
          <div style="font-size:0.78rem; color:#64748b;">
            เรียงลำดับตามจุดใกล้เคียง • ทั้งหมด ${currentAssets.length} จุด
          </div>
        </div>
      </div>
      <span style="background:#ffffff; color:#0f766e; border:1px solid #99f6e4; font-size:0.78rem; font-weight:700; padding:5px 12px; border-radius:999px;">
        ${currentAssets.length} รายการ
      </span>
    </div>
    <div style="display:flex; flex-direction:column; gap:12px;">
  `;

  currentAssets.forEach((item, idx) => {
    const isReady = item.status === 'READY';
    const accentColor = isReady ? '#10b981' : '#ef4444';
    const statusBadge = isReady
      ? '<span style="background:#ecfdf5; color:#047857; border:1px solid #a7f3d0; font-size:0.74rem; font-weight:700; padding:3px 10px; border-radius:999px;">✅ ปกติ</span>'
      : '<span style="background:#fef2f2; color:#b91c1c; border:1px solid #fecaca; font-size:0.74rem; font-weight:700; padding:3px 10px; border-radius:999px;">⚠️ ชำรุด/รอตรวจ</span>';

    const lastCheckedStr = item.lastChecked
      ? new Date(item.lastChecked).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })
      : 'ยังไม่เคยตรวจ';

    html += `
      <div style="background:#ffffff; border:1px solid #e2e8f0; border-left:4px solid ${accentColor}; border-radius:12px; padding:14px 18px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; box-shadow:0 4px 12px rgba(15, 23, 42, 0.04);">
        <div style="display:flex; align-items:center; gap:14px;">
          <span style="background:#f1f5f9; color:#0f766e; border:1px solid #cbd5e1; font-size:0.82rem; font-weight:800; padding:6px 10px; border-radius:10px; min-width:36px; text-align:center;">
            #${idx + 1}
          </span>
          <div style="display:flex; flex-direction:column; gap:4px;">
            <div style="font-size:0.96rem; font-weight:700; color:#0f172a; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span>${item.assetId}</span>
              ${statusBadge}
            </div>
            <div style="font-size:0.82rem; color:#475569;">
              ${item.type || '-'} &nbsp;•&nbsp; 📍 ${item.location || '-'}
            </div>
            <div style="font-size:0.75rem; color:#94a3b8;">
              ตรวจล่าสุด: ${lastCheckedStr}${item.lastInspector ? ' โดย ' + item.lastInspector : ''}
            </div>
          </div>
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
          <button type="button" class="btn-sm" onclick="showAssetHistoryModal('${item.assetId}')"
            style="background:#f8fafc; color:#334155; border:1px solid #cbd5e1; border-radius:8px; padding:7px 12px; font-size:0.8rem; font-weight:600; cursor:pointer;">
            📜 ดูประวัติ
          </button>
          <button type="button" class="btn-sm" onclick="openInspectionForm('${item.assetId}')"
            style="background:#00695c; color:#fff; border:none; border-radius:8px; padding:7px 14px; font-size:0.8rem; font-weight:700; cursor:pointer; box-shadow:0 2px 6px rgba(0, 105, 92, 0.25);">
            📝 ตรวจเช็ก
          </button>
        </div>
      </div>
    `;
  });

  html += '</div>';
  listEl.innerHTML = html;
}

export function renderDashboardAssetChips() {
  const chipsContainer = document.getElementById('dashboard-asset-chips');
  const countEl = document.getElementById('dashboard-zone-count');
  if (!chipsContainer) return;

  const currentMapMode = ctx.getCurrentMapMode();
  const assetsList = ctx.getAssetsList();
  const currentAssets = currentMapMode === 'campus'
    ? assetsList.filter(a => isAssetActive(a) && a.campusCoord)
    : assetsList.filter(a => isAssetActive(a) && a.buildingId === currentMapMode);

  if (countEl) countEl.innerText = currentAssets.length;
  chipsContainer.innerHTML = '';

  if (currentAssets.length === 0) {
    chipsContainer.innerHTML = '<span style="font-size:0.82rem; color:#94a3b8;">ยังไม่มีอุปกรณ์ที่ระบุพิกัดในอาคารนี้</span>';
    return;
  }

  const markers = ctx.getMarkers();
  const map = ctx.getMap();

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

/**
 * คำนวณความพร้อมใช้งาน (Availability KPI) แยกตามหน่วยงาน/อาคาร
 * และจัดอันดับจุดเสี่ยงจากประวัติการซ่อม
 * @param {Array} assets - รายการครุภัณฑ์ทั้งหมด
 * @param {Array} repairTickets - ประวัติใบแจ้งซ่อมทั้งหมด
 */
export function generateExecutiveRiskAnalytics(assets = [], repairTickets = []) {
  const deptStats = {};
  const assetRepairCount = {};
  const brokenStatuses = ['ชำรุด', 'รอซ่อม', 'ไม่พร้อมใช้งาน', 'broken', 'repair', 'repairing', 'issue'];

  repairTickets.forEach(ticket => {
    if (!ticket.assetId) return;
    assetRepairCount[ticket.assetId] = (assetRepairCount[ticket.assetId] || 0) + 1;
  });

  let totalAll = 0;
  let totalReady = 0;

  assets.forEach(asset => {
    const dept = asset.department || asset.zone || asset.floorplan || 'ไม่ระบุหน่วยงาน';
    if (!deptStats[dept]) {
      deptStats[dept] = { department: dept, total: 0, ready: 0, broken: 0, warning: 0 };
    }

    const isBroken = asset.status && brokenStatuses.includes(String(asset.status).toLowerCase());
    deptStats[dept].total++;
    totalAll++;

    if (isBroken) {
      deptStats[dept].broken++;
    } else {
      deptStats[dept].ready++;
      totalReady++;
    }

    if (!isBroken && asset.nextInspectionDate) {
      const nextDate = asset.nextInspectionDate.toDate
        ? asset.nextInspectionDate.toDate()
        : new Date(asset.nextInspectionDate);
      const daysLeft = Math.ceil((nextDate - new Date()) / (1000 * 60 * 60 * 24));
      if (daysLeft <= 30) deptStats[dept].warning++;
    }
  });

  const departmentKPIs = Object.values(deptStats).map(item => ({
    ...item,
    availabilityRate: item.total > 0 ? Number(((item.ready / item.total) * 100).toFixed(1)) : 100
  })).sort((a, b) => a.availabilityRate - b.availabilityRate);

  const highRiskAssets = assets.map(asset => {
    const id = asset.assetId || asset.id;
    const repairs = assetRepairCount[id] || 0;
    const isBroken = asset.status && brokenStatuses.includes(String(asset.status).toLowerCase());
    const riskScore = (isBroken ? 50 : 0) + (repairs * 15);
    return {
      id,
      name: asset.name || id,
      location: asset.location || asset.zone || asset.floorplan || '-',
      repairs,
      status: asset.status || 'ปกติ',
      riskScore
    };
  })
    .filter(a => a.riskScore > 0)
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, 5);

  const overallAvailability = totalAll > 0 ? Number(((totalReady / totalAll) * 100).toFixed(2)) : 100;

  return {
    overallAvailability,
    totalAssets: totalAll,
    totalReady,
    totalBroken: totalAll - totalReady,
    departmentKPIs,
    highRiskAssets
  };
}

/**
 * เรนเดอร์ตาราง KPI และรายการจุดเสี่ยงลงหน้าเว็บ
 */
export function renderExecutiveRiskUI(analyticsData) {
  const tbody = document.getElementById('deptKpiTableBody');
  if (tbody && analyticsData?.departmentKPIs) {
    tbody.innerHTML = analyticsData.departmentKPIs.map(d => {
      const badgeClass = d.availabilityRate >= 98 ? 'kpi-pass'
        : d.availabilityRate >= 90 ? 'kpi-warn' : 'kpi-fail';
      return `
        <tr>
          <td>${d.department}</td>
          <td style="text-align:center;">${d.total}</td>
          <td style="text-align:center; color:#f87171;">${d.broken}</td>
          <td style="text-align:center; color:#fbbf24;">${d.warning}</td>
          <td style="text-align:right;">
            <span class="kpi-badge ${badgeClass}">${d.availabilityRate}%</span>
          </td>
        </tr>
      `;
    }).join('');
  }

  const riskContainer = document.getElementById('highRiskListContainer');
  if (riskContainer && analyticsData?.highRiskAssets) {
    if (analyticsData.highRiskAssets.length === 0) {
      riskContainer.innerHTML = '<p style="color:#94a3b8; font-size:13px;">ไม่พบอุปกรณ์ที่มีความเสี่ยงซ้ำซากในรอบนี้</p>';
    } else {
      riskContainer.innerHTML = analyticsData.highRiskAssets.map((item, idx) => `
        <div class="risk-item">
          <div>
            <strong>#${idx + 1} ${item.name}</strong> (${item.id})<br>
            <span style="color:#94a3b8; font-size:12px;">จุดติดตั้ง: ${item.location} | สถานะ: ${item.status}</span>
          </div>
          <div style="text-align:right;">
            <span style="color:#f87171; font-weight:bold;">เสีย ${item.repairs} ครั้ง</span><br>
            <span style="font-size:11px; color:#cbd5e1;">Risk Score: ${item.riskScore}</span>
          </div>
        </div>
      `).join('');
    }
  }
}
