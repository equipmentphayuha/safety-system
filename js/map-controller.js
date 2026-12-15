// js/map-controller.js
// โมดูลจัดการแผนที่ Leaflet (Campus GPS + 9 Floor Plans), หมุดอุปกรณ์, และการเพิ่ม/ย้ายจุดติดตั้ง

import { floorConfigs } from './constants.js';
import { storageService } from './storage-service.js';

let map = null;
let currentTileLayer = null;
let currentOverlayLayer = null;
let markers = [];
let currentMapMode = 'building_er_lower';

let activeRelocateAssetId = null;
let isAddingAssetOnDashboard = false;
let quickAddFloorCoord = [280, 500];
let quickAddCampusCoord = { lat: 15.4544, lng: 100.1347 };

const buildingZoneMap = {
  building_er_lower: 'ER1',
  building_er_upper: 'ER2',
  building_hpc: 'HPC',
  building_ipd: 'IPD',
  building_nisit: 'NSK',
  building_opd_dm: 'OPD',
  building_pharma_rehab: 'PRC',
  building_thai_med: 'TTM',
  building_canteen: 'CAN'
};

let _ctx = {
  getAssetsList: () => [],
  setAssetsList: () => {},
  getCurrentUserRole: () => 'guest',
  getCurrentOfficer: () => '',
  isFirebaseReady: () => false,
  db: null,
  doc: null,
  setDoc: null,
  updateDoc: null,
  serverTimestamp: null,
  deduplicateAssets: (list) => list,
  requireLogin: () => false,
  updateDashboardUI: () => {},
  renderDashboardAssetChips: () => {},
  renderTechRoutingList: () => {}
};

export function initMapController(ctx) {
  _ctx = { ..._ctx, ...ctx };
}

export function getMap() {
  return map;
}

export function getCurrentMapMode() {
  return currentMapMode;
}

export function initMap() {
  const mapElem = document.getElementById('floor-map');
  if (!mapElem) return;
  if (map) return;

  map = L.map('floor-map', {
    crs: L.CRS.Simple,
    minZoom: -1,
    maxZoom: 2,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
    wheelPxPerZoomLevel: 120
  });
  window.map = map;

  changeMapLevel();
}

export function selectBuildingFloor(buildingId) {
  const select = document.getElementById('map-mode-select');
  if (select) {
    select.value = buildingId;
    changeMapLevel();
  }
}

export function updateBuildingButtonStates(activeMode) {
  const buttons = document.querySelectorAll('.bldg-nav-btn');
  buttons.forEach(btn => {
    const isActive = btn.getAttribute('onclick')?.includes(`'${activeMode}'`);
    if (isActive) {
      btn.style.background = '#0284c7';
      btn.style.color = '#ffffff';
      btn.style.borderColor = '#0284c7';
      btn.style.boxShadow = '0 2px 5px rgba(2,132,199,0.35)';
    } else {
      btn.style.background = '#ffffff';
      btn.style.color = '#0f766e';
      btn.style.borderColor = '#cbd5e1';
      btn.style.boxShadow = 'none';
    }
  });
}

export function changeMapLevel() {
  const selectEl = document.getElementById('map-mode-select');
  if (!selectEl) return;
  const selectedMode = selectEl.value;
  currentMapMode = selectedMode;
  updateBuildingButtonStates(selectedMode);

  const targetCRS = (selectedMode === 'campus') ? L.CRS.EPSG3857 : L.CRS.Simple;

  if (map && map.options.crs !== targetCRS) {
    if (currentTileLayer && map.hasLayer(currentTileLayer)) map.removeLayer(currentTileLayer);
    if (currentOverlayLayer && map.hasLayer(currentOverlayLayer)) map.removeLayer(currentOverlayLayer);
    markers.forEach(m => { if (map.hasLayer(m)) map.removeLayer(m); });
    markers = [];
    map.remove();
    map = null;
  }

  if (!map) {
    const isCampus = (selectedMode === 'campus');
    map = L.map('floor-map', {
      crs: targetCRS,
      minZoom: isCampus ? 16 : -1,
      maxZoom: isCampus ? 20 : 4,
      zoomSnap: isCampus ? 1 : 0.25,
      zoomDelta: isCampus ? 1 : 0.5,
      wheelPxPerZoomLevel: 120
    });
    window.map = map;
  } else {
    map.setMaxBounds(null);
    if (currentTileLayer && map.hasLayer(currentTileLayer)) map.removeLayer(currentTileLayer);
    if (currentOverlayLayer && map.hasLayer(currentOverlayLayer)) map.removeLayer(currentOverlayLayer);
    markers.forEach(m => { if (map.hasLayer(m)) map.removeLayer(m); });
    markers = [];
  }

  if (selectedMode === 'campus') {
    map.options.maxBoundsViscosity = 0.8;
    const hospitalBounds = L.latLngBounds(
      [15.4750, 100.1355],
      [15.4795, 100.1400]
    );

    map.setMaxBounds(hospitalBounds);
    map.setMinZoom(16);
    map.setMaxZoom(20);

    currentTileLayer = L.tileLayer('https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
      subdomains: ['0', '1', '2', '3'],
      minZoom: 16,
      maxZoom: 20,
      bounds: hospitalBounds,
      attribution: '© Google Maps Satellite - โรงพยาบาลพยุหะคีรี'
    }).addTo(map);

    map.setView([15.47712, 100.13777], 18);
  } else {
    const cfg = floorConfigs[selectedMode];
    if (!cfg) return;

    currentOverlayLayer = L.imageOverlay(cfg.imageUrl, cfg.bounds).addTo(map);
    map.options.maxBoundsViscosity = 1.0;
    map.setMaxBounds(cfg.bounds);
    map.setMaxZoom(4);

    map.fitBounds(cfg.bounds);
    const fitZoom = map.getBoundsZoom(cfg.bounds);
    map.setMinZoom(fitZoom);
  }

  setTimeout(() => {
    if (map) map.invalidateSize();
  }, 100);

  renderMapPins();
}

export function showMapToast(msg) {
  let toast = document.getElementById('map-toast-notification');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'map-toast-notification';
    toast.className = 'map-toast';
    document.body.appendChild(toast);
  }
  toast.innerText = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 3500);
}

export function startRelocatePin(assetId) {
  const assetsList = _ctx.getAssetsList();
  const item = assetsList.find(a => a.assetId === assetId);
  if (!item) return;

  activeRelocateAssetId = assetId;
  if (map) map.closePopup();

  let relocateBanner = document.getElementById('map-relocate-banner');
  if (!relocateBanner) {
    relocateBanner = document.createElement('div');
    relocateBanner.id = 'map-relocate-banner';
    relocateBanner.style.cssText = 'background:#0284c7; color:white; padding:10px 16px; border-radius:8px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; font-weight:600; font-size:13px; box-shadow:0 2px 8px rgba(0,0,0,0.2);';
    const floorMapElem = document.getElementById('floor-map');
    if (floorMapElem && floorMapElem.parentNode) {
      floorMapElem.parentNode.insertBefore(relocateBanner, floorMapElem);
    }
  }

  relocateBanner.innerHTML = `
    <div>📍 <b>กำลังย้ายจุด [${escapeHtml(item.assetId)}]:</b> กรุณาคลิกบนแผนที่ ณ จุดติดตั้งใหม่ที่ต้องการ</div>
    <button onclick="cancelRelocatePin()" class="btn-sm" style="background:#ffffff; color:#0284c7; border:none; padding:4px 12px; font-weight:700; border-radius:6px; cursor:pointer;">✕ ยกเลิก</button>
  `;
  relocateBanner.style.display = 'flex';

  if (map) {
    map.getContainer().style.cursor = 'crosshair';
    map.once('click', function (e) {
      if (!activeRelocateAssetId) return;

      if (currentMapMode === 'campus') {
        item.campusCoord = { lat: e.latlng.lat, lng: e.latlng.lng };
      } else {
        item.floorCoord = [Math.round(e.latlng.lat), Math.round(e.latlng.lng)];
      }

      storageService.set('pyh_assets_data', assetsList);
      if (_ctx.isFirebaseReady() && _ctx.db && item.firestoreId) {
        const updateData = (currentMapMode === 'campus') ? { campusCoord: item.campusCoord } : { floorCoord: item.floorCoord };
        _ctx.updateDoc(_ctx.doc(_ctx.db, 'assets', item.firestoreId), updateData).catch(err => {
          console.warn('Firestore relocate update error:', err);
          showMapToast('⚠️ บันทึกพิกัดลงคลาวด์ไม่สำเร็จ (บันทึกในเครื่องแล้ว)');
        });
      }

      cancelRelocatePin();
      renderMapPins();
      showMapToast('📍 ย้ายตำแหน่ง [' + item.assetId + '] เรียบร้อยแล้ว');
    });
  }
}

export function cancelRelocatePin() {
  activeRelocateAssetId = null;
  const relocateBanner = document.getElementById('map-relocate-banner');
  if (relocateBanner) relocateBanner.style.display = 'none';
  if (map) map.getContainer().style.cursor = '';
}

export function startAddAssetOnDashboard() {
  if (_ctx.getCurrentUserRole() !== 'admin') {
    alert('ขออภัย: ฟังก์ชันนี้เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น');
    return;
  }

  isAddingAssetOnDashboard = true;
  if (map) map.closePopup();

  let addBanner = document.getElementById('map-add-asset-banner');
  if (!addBanner) {
    addBanner = document.createElement('div');
    addBanner.id = 'map-add-asset-banner';
    const floorMapElem = document.getElementById('floor-map');
    if (floorMapElem && floorMapElem.parentNode) {
      floorMapElem.parentNode.insertBefore(addBanner, floorMapElem);
    }
  }

  const currentBuildingName = (currentMapMode === 'campus')
    ? 'ภาพรวมวิทยาเขต (GPS)'
    : (floorConfigs[currentMapMode]?.name || 'ผังอาคารปัจจุบัน');

  addBanner.style.cssText = 'background:linear-gradient(135deg, #059669, #10b981); color:white; padding:12px 16px; border-radius:8px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; font-weight:600; font-size:13px; box-shadow:0 3px 10px rgba(0,0,0,0.2);';
  addBanner.innerHTML = `
    <div>➕ <b>โหมดเพิ่มอุปกรณ์ [${escapeHtml(currentBuildingName)}]:</b> กรุณาคลิกบนตำแหน่งที่ต้องการติดตั้งบนผัง</div>
    <button onclick="cancelAddAssetOnDashboard()" class="btn-sm" style="background:#ffffff; color:#059669; border:none; padding:4px 12px; font-weight:700; border-radius:6px; cursor:pointer;">✕ ยกเลิก</button>
  `;
  addBanner.style.display = 'flex';

  if (map) {
    map.getContainer().style.cursor = 'crosshair';
    map.once('click', function (e) {
      if (!isAddingAssetOnDashboard) return;

      if (currentMapMode === 'campus') {
        quickAddCampusCoord = { lat: e.latlng.lat, lng: e.latlng.lng };
        quickAddFloorCoord = [280, 500];
      } else {
        quickAddFloorCoord = [Math.round(e.latlng.lat), Math.round(e.latlng.lng)];
        quickAddCampusCoord = { lat: 15.47712, lng: 100.13777 };
      }

      cancelAddAssetOnDashboard();
      openQuickAddModal();
    });
  }
}

export function cancelAddAssetOnDashboard() {
  isAddingAssetOnDashboard = false;
  const addBanner = document.getElementById('map-add-asset-banner');
  if (addBanner) addBanner.style.display = 'none';
  if (map) map.getContainer().style.cursor = '';
}

export function openQuickAddModal() {
  const modal = document.getElementById('quick-add-modal');
  if (!modal) return;

  const currentBuildingName = (currentMapMode === 'campus')
    ? 'อาคารอุบัติเหตุ (ชั้นล่าง)'
    : (floorConfigs[currentMapMode]?.name || 'อาคารอุบัติเหตุ (ชั้นล่าง)');

  const buildingLabel = document.getElementById('quick-add-building-label');
  if (buildingLabel) buildingLabel.innerText = currentBuildingName;

  const coordLabel = document.getElementById('quick-add-coord-label');
  if (coordLabel) {
    if (currentMapMode === 'campus') {
      coordLabel.innerText = `GPS: ${quickAddCampusCoord.lat.toFixed(5)}, ${quickAddCampusCoord.lng.toFixed(5)}`;
    } else {
      coordLabel.innerText = `ผังชั้น: Y: ${quickAddFloorCoord[0]}, X: ${quickAddFloorCoord[1]}`;
    }
  }

  autoSuggestQuickAddId();
  modal.classList.remove('hidden');
}

export function closeQuickAddModal() {
  const modal = document.getElementById('quick-add-modal');
  if (modal) modal.classList.add('hidden');
  isAddingAssetOnDashboard = false;
}

export function getNextAssetId(buildingId, typeName) {
  const zone = buildingZoneMap[buildingId] || 'ER1';
  const typeStr = (typeName || '').toLowerCase();
  const isFE = typeStr.includes('ถังดับเพลิง') || typeStr.includes('clean') || typeStr.includes('co2') || typeStr.includes('dry') || typeStr.includes('fe') || typeStr.includes('เคมี');
  const typeCode = isFE ? 'FE' : 'EM';
  const prefix = `PYH-${typeCode}-${zone}-`;

  let maxNum = 0;
  const assetsList = _ctx.getAssetsList();
  if (Array.isArray(assetsList)) {
    assetsList.forEach(a => {
      if (!a.assetId) return;
      const id = a.assetId.trim().toUpperCase();
      if (id.startsWith(prefix)) {
        const numPart = id.slice(prefix.length);
        const n = parseInt(numPart, 10);
        if (!isNaN(n) && n > maxNum) maxNum = n;
      }
    });
  }

  const nextSeq = String(maxNum + 1).padStart(2, '0');
  return `${prefix}${nextSeq}`;
}

export function autoSuggestQuickAddId() {
  const typeSelect = document.getElementById('quick-add-type');
  const idInput = document.getElementById('quick-add-id');
  if (!idInput) return;

  const targetBuildingId = (currentMapMode === 'campus') ? 'building_er_lower' : currentMapMode;
  const type = typeSelect ? typeSelect.value : '';
  const nextId = getNextAssetId(targetBuildingId, type);
  idInput.value = nextId;

  const quickBadge = document.getElementById('quick-add-id-auto-badge');
  if (quickBadge) {
    quickBadge.innerText = `⚡ รันต่ออัตโนมัติ: ${nextId}`;
  }
}

export function autoSuggestRegisterId() {
  const regIdInput = document.getElementById('reg-id');
  const buildingSelect = document.getElementById('reg-building-select');
  const typeSelect = document.getElementById('reg-type');
  if (!regIdInput || !buildingSelect || !typeSelect) return;

  const nextId = getNextAssetId(buildingSelect.value, typeSelect.value);
  regIdInput.value = nextId;

  const autoBadge = document.getElementById('reg-id-auto-badge');
  if (autoBadge) {
    autoBadge.innerText = `⚡ รันต่ออัตโนมัติ: ${nextId}`;
  }
}

export async function submitQuickAddAsset() {
  if (!_ctx.requireLogin('เพิ่มอุปกรณ์ใหม่')) return;
  const idInput = document.getElementById('quick-add-id');
  const typeSelect = document.getElementById('quick-add-type');
  const locationInput = document.getElementById('quick-add-location');

  const assetId = idInput ? idInput.value.trim() : '';
  const type = typeSelect ? typeSelect.value : 'ถังดับเพลิง ผงเคมีแห้ง (Dry Chemical)';
  const location = locationInput ? locationInput.value.trim() : 'บริเวณจุดติดตั้งใหม่';

  if (!assetId) {
    alert('กรุณาระบุรหัสประจำอุปกรณ์');
    return;
  }

  let assetsList = _ctx.getAssetsList();
  if (assetsList.some(a => a.assetId.toUpperCase() === assetId.toUpperCase())) {
    alert(`ขออภัย: รหัสอุปกรณ์ "${assetId}" มีอยู่ในระบบแล้ว กรุณาใช้รหัสอื่น`);
    return;
  }

  const targetBuildingId = (currentMapMode === 'campus') ? 'building_er_lower' : currentMapMode;
  const targetBuildingName = floorConfigs[targetBuildingId]?.name || 'อาคารอุบัติเหตุ (ชั้นล่าง)';

  const newAsset = {
    assetId,
    type,
    building: targetBuildingName,
    buildingId: targetBuildingId,
    floor: 1,
    location,
    status: 'READY',
    lastChecked: new Date().toISOString(),
    lastInspector: _ctx.getCurrentOfficer(),
    notes: 'ติดตั้งใหม่โดยผู้ดูแลระบบ',
    floorCoord: [quickAddFloorCoord[0], quickAddFloorCoord[1]],
    campusCoord: { lat: quickAddCampusCoord.lat, lng: quickAddCampusCoord.lng }
  };

  assetsList.push(newAsset);
  assetsList = _ctx.deduplicateAssets(assetsList);
  _ctx.setAssetsList(assetsList);
  storageService.set('pyh_assets_data', assetsList);

  if (_ctx.isFirebaseReady() && _ctx.db) {
    try {
      const docId = assetId.replace(/[^a-zA-Z0-9]/g, '_');
      await _ctx.setDoc(_ctx.doc(_ctx.db, 'assets', docId), {
        ...newAsset,
        createdAt: _ctx.serverTimestamp()
      });
      newAsset.firestoreId = docId;
    } catch (err) {
      console.warn('Firestore save asset error:', err);
      showMapToast('⚠️ บันทึกอุปกรณ์ลงคลาวด์ไม่สำเร็จ (บันทึกในเครื่องแล้ว)');
    }
  }

  closeQuickAddModal();
  _ctx.updateDashboardUI();
  renderMapPins();
  showMapToast(`✅ บันทึกอุปกรณ์ [${assetId}] บนผังเรียบร้อยแล้ว!`);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildAssetPopupHtml(item, index, { isAdmin, isGuest, color, isCampus }) {
  const safeId = escapeHtml(item.assetId);
  const safeType = escapeHtml(item.type);
  const safeLocation = escapeHtml(item.location);
  const safeBuilding = escapeHtml(item.building);
  const isReady = item.status === 'READY';
  const statusText = isReady ? '✅ พร้อมใช้งาน' : item.status === 'REPAIRING' ? '🛠️ อยู่ระหว่างส่งซ่อม' : '⚠️ ชำรุด/แจ้งซ่อม';

  const adminPopupHtml = isAdmin ? `
    <div style="margin:8px 0; padding:8px 10px; background:#f0fdf4; border:1px solid #86efac; border-radius:6px; text-align:left;">
      <div style="font-size:12px; color:#166534; font-weight:700; margin-bottom:3px;">🛠️ สิทธิ์แอดมิน: ย้ายจุดติดตั้ง</div>
      <div style="font-size:11px; color:#15803d; line-height:1.3;">• คลิกลากหมุด <b>⠿</b> บนแผนที่ หรือ</div>
      <button onclick="startRelocatePin('${safeId}')" class="btn-sm" style="margin-top:5px; width:100%; background:#0284c7; color:white; font-size:11.5px; padding:6px 10px; font-weight:600; border:none; border-radius:5px; cursor:pointer;">
        📍 คลิกที่นี่เพื่อย้ายตำแหน่งจุดนี้
      </button>
    </div>
  ` : '';

  const headerHtml = isCampus
    ? `<b>${safeId}</b><br>${safeType}<br>${safeBuilding} (${safeLocation})<br>สถานะ: <b style="color:${color}">${statusText}</b><br>`
    : `<strong style="color: #0284c7;">${safeId}</strong><br><b>ประเภท:</b> ${safeType}<br><b>จุดติดตั้ง:</b> ${safeLocation}<br><b>สถานะ:</b> <span style="color:${color}; font-weight:bold;">${statusText}</span><br>`;

  const repairBtnLabel = isCampus ? '✅ ซ่อมเสร็จแล้ว' : '✅ ซ่อมเสร็จแล้ว (คืนสถานะปกติ)';
  const checkBtnLabel = isCampus ? 'ตรวจเช็กจุดนี้' : 'บันทึกตรวจเช็กจุดนี้';

  return `
    <div style="font-size: 13px;">
      <div style="display:inline-block; background:#e0f2fe; color:#0369a1; font-weight:bold; padding:2px 8px; border-radius:4px; font-size:11px; margin-bottom:4px;">ลำดับที่ ${index + 1}</div><br>
      ${headerHtml}
      ${adminPopupHtml}
      ${(!isGuest && item.status === 'ISSUE') ? `<button onclick="markAssetRepairing('${safeId}')" class="btn-sm" style="margin-top:6px; width:100%; background:#f59e0b; color:white;">🔧 ส่งซ่อมบำรุง</button>` : ''}
      ${(!isGuest && item.status === 'REPAIRING') ? `<button onclick="openRepairCompleteModal('${safeId}')" class="btn-sm" style="margin-top:6px; width:100%; background:#10b981; color:white;">${repairBtnLabel}</button>` : ''}
      ${!isGuest ? `<button onclick="handleScanned('${safeId}')" class="btn-sm" style="margin-top:6px; width:100%; background:#00695c; color:white;">${checkBtnLabel}</button>` : ''}
      <button onclick="showAssetHistoryModal('${safeId}')" class="btn-sm" style="margin-top:6px; width:100%; background:#2563eb; color:white;">📜 ดูประวัติ</button>
    </div>
  `;
}

function saveCampusLandmarkCoord(bldgId, newLat, newLng) {
  let saved = [];
  try {
    const raw = storageService.get('pyh_campus_landmarks');
    if (raw) saved = JSON.parse(raw);
  } catch (e) { }
  const idx = saved.findIndex(s => s.id === bldgId);
  if (idx >= 0) {
    saved[idx].lat = newLat;
    saved[idx].lng = newLng;
  } else {
    saved.push({ id: bldgId, lat: newLat, lng: newLng });
  }
  storageService.set('pyh_campus_landmarks', saved);
  if (_ctx.isFirebaseReady() && _ctx.db) {
    _ctx.setDoc(_ctx.doc(_ctx.db, 'system_settings', 'campus_landmarks'), { landmarks: saved }, { merge: true }).catch(err => {
      console.warn('Firestore landmark save error:', err);
      showMapToast('⚠️ บันทึกตำแหน่งป้ายลงคลาวด์ไม่สำเร็จ (บันทึกในเครื่องแล้ว)');
    });
  }
}

export function renderMapPins() {
  if (!map) return;
  markers.forEach(m => { if (map.hasLayer(m)) map.removeLayer(m); });
  markers = [];

  const assetsList = _ctx.getAssetsList();
  const currentUserRole = _ctx.getCurrentUserRole();
  const isAdmin = currentUserRole === 'admin';
  const isGuest = (!currentUserRole || currentUserRole === 'guest');

  if (currentMapMode === 'campus') {
    const defaultLandmarks = [
      { id: 'building_er_lower', name: '🏢 ตึกอุบัติเหตุ (ชั้นล่าง)', sub: 'ER 1', lat: 15.47715, lng: 100.13780 },
      { id: 'building_er_upper', name: '🏢 ตึกอุบัติเหตุ (ชั้นบน)', sub: 'ห้องบริหารทั่วไป', lat: 15.47732, lng: 100.13780 },
      { id: 'building_hpc', name: '🏥 ส่งเสริมสุขภาพ (HPC)', sub: 'ตรวจสุขภาพ & ทันตกรรม', lat: 15.47675, lng: 100.13735 },
      { id: 'building_ipd', name: '🛏️ ผู้ป่วยใน (IPD)', sub: 'หอผู้ป่วยใน', lat: 15.47738, lng: 100.13825 },
      { id: 'building_nisit', name: '🩺 ตึกนิสิตคุณากร', sub: 'Covid-19 / ARI Clinic', lat: 15.47648, lng: 100.13752 },
      { id: 'building_opd_dm', name: '🏥 ตึกแก้วกัลยา (OPD)', sub: 'อาคารผู้ป่วยนอก', lat: 15.47762, lng: 100.13798 },
      { id: 'building_pharma_rehab', name: '💊 เวชศาสตร์ฯ-โภชนาการ-คลังยา', sub: 'เวชศาสตร์ฟื้นฟู-คลังยา-จ่ายกลาง', lat: 15.47690, lng: 100.13845 },
      { id: 'building_thai_med', name: '🌿 อาคารแพทย์แผนไทย', sub: 'แพทย์แผนไทยและแพทย์ทางเลือก', lat: 15.47660, lng: 100.13815 },
      { id: 'building_canteen', name: '🍲 อาคารโรงอาหาร', sub: 'ศูนย์อาหารและร้านค้า', lat: 15.47635, lng: 100.13785 }
    ];

    let campusLandmarks = defaultLandmarks;
    try {
      const savedLandmarks = storageService.get('pyh_campus_landmarks');
      if (savedLandmarks) {
        const parsed = JSON.parse(savedLandmarks);
        campusLandmarks = defaultLandmarks.map(def => {
          const found = parsed.find(p => p.id === def.id);
          return found ? { ...def, lat: found.lat, lng: found.lng } : def;
        });
      }
    } catch (e) { }

    campusLandmarks.forEach(bldg => {
      const bldgIcon = L.divIcon({
        html: `
          <div style="background:linear-gradient(135deg, #0284c7, #0369a1); color:white; padding:4px 8px; border-radius:14px; font-size:11px; font-weight:bold; white-space:nowrap; border:2px solid #ffffff; box-shadow:0 3px 8px rgba(0,0,0,0.4); display:flex; align-items:center; gap:4px; cursor:${isAdmin ? 'grab' : 'pointer'};">
            ${isAdmin ? '<span style="opacity:0.8;">⠿</span>' : ''}<span>${bldg.name}</span>
          </div>
        `,
        className: 'campus-building-label',
        iconAnchor: [50, 15]
      });

      const bldgMarker = L.marker([bldg.lat, bldg.lng], {
        icon: bldgIcon,
        zIndexOffset: 500,
        draggable: isAdmin
      }).addTo(map);

      if (isAdmin) {
        bldgMarker.on('dragstart', function () {
          bldgMarker.closePopup();
          if (map) map.dragging.disable();
        });

        bldgMarker.on('dragend', function (e) {
          if (map) map.dragging.enable();
          const newPos = e.target.getLatLng();
          bldg.lat = newPos.lat;
          bldg.lng = newPos.lng;
          saveCampusLandmarkCoord(bldg.id, newPos.lat, newPos.lng);
          showMapToast(`📍 ย้ายตำแหน่งป้าย [${bldg.name}] เรียบร้อยแล้ว`);
        });
      }

      bldgMarker.bindPopup(`
        <div style="font-size:13px; text-align:center; min-width:180px; padding:4px;">
          <b style="color:#0284c7; font-size:14px;">${bldg.name}</b><br>
          <span style="color:#64748b; font-size:11.5px;">${bldg.sub}</span>
          ${isAdmin ? `
            <div style="margin-top:6px; font-size:10.5px; color:#16a34a; background:#f0fdf4; border:1px solid #bbf7d0; border-radius:4px; padding:3px 6px;">
              🛠️ <b>สิทธิ์แอดมิน:</b> คลิกลากป้ายเพื่อขยับจุดได้ทันที
            </div>
          ` : ''}
          <div style="margin-top:8px;">
            <button onclick="selectBuildingFloor('${bldg.id}')" class="btn-sm" style="width:100%; background:#0284c7; color:white; border:none; padding:8px 12px; font-weight:700; border-radius:6px; cursor:pointer;">
              🗺️ คลิกเปิดดูผังอาคารนี้
            </button>
          </div>
        </div>
      `);
      markers.push(bldgMarker);
    });

    const campusAssets = assetsList.filter(a => a.campusCoord && a.isDeleted !== true && a.status !== 'DECOMMISSIONED');
    campusAssets.forEach((item, index) => {
      const isReady = item.status === 'READY';
      const color = isReady ? '#16a34a' : '#dc2626';

      let marker;
      if (isAdmin) {
        const pinIcon = L.divIcon({
          html: '<div class="admin-draggable-pin" style="background:' + color + '; border:2.5px solid #ffffff; box-shadow:0 0 10px rgba(0,0,0,0.6); width:24px; height:24px; border-radius:50%; display:flex; align-items:center; justify-content:center; color:white; font-size:12px; font-weight:bold; cursor:grab;"><span style="pointer-events:none;">⠿</span></div>',
          className: 'custom-pin-container',
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });

        marker = L.marker([item.campusCoord.lat, item.campusCoord.lng], {
          icon: pinIcon,
          draggable: true,
          title: '[แอดมิน] คลิกลากเพื่อย้าย ' + item.assetId
        }).addTo(map);

        marker.on('dragstart', function () {
          marker.closePopup();
          if (map) map.dragging.disable();
        });

        marker.on('dragend', function (e) {
          if (map) map.dragging.enable();
          const newLatLng = e.target.getLatLng();
          item.campusCoord = { lat: newLatLng.lat, lng: newLatLng.lng };
          storageService.set('pyh_assets_data', assetsList);
          if (_ctx.isFirebaseReady() && _ctx.db && item.firestoreId) {
            _ctx.updateDoc(_ctx.doc(_ctx.db, 'assets', item.firestoreId), { campusCoord: item.campusCoord }).catch(err => {
              console.warn('Firestore campus drag update error:', err);
              showMapToast('⚠️ บันทึกพิกัดดาวเทียมลงคลาวด์ไม่สำเร็จ (บันทึกในเครื่องแล้ว)');
            });
          }
          showMapToast('📍 ย้ายพิกัดดาวเทียมของ [' + item.assetId + '] เรียบร้อยแล้ว');
        });
      } else {
        marker = L.circleMarker([item.campusCoord.lat, item.campusCoord.lng], {
          color: '#ffffff',
          fillColor: color,
          fillOpacity: 0.9,
          weight: 2,
          radius: 8
        }).addTo(map);
      }

      marker.bindPopup(buildAssetPopupHtml(item, index, { isAdmin, isGuest, color, isCampus: true }));
      markers.push(marker);
    });
  } else {
    const buildingAssets = assetsList.filter(a => a.buildingId === currentMapMode && a.isDeleted !== true && a.status !== 'DECOMMISSIONED');
    buildingAssets.forEach((item, index) => {
      if (!item.floorCoord) return;
      const isReady = item.status === 'READY';
      const pinColor = isReady ? '#16a34a' : '#dc2626';

      let marker;
      if (isAdmin) {
        const pinIcon = L.divIcon({
          html: '<div class="admin-draggable-pin" style="background:' + pinColor + '; border:2.5px solid #ffffff; box-shadow:0 0 10px rgba(0,0,0,0.6); width:24px; height:24px; border-radius:50%; display:flex; align-items:center; justify-content:center; color:white; font-size:12px; font-weight:bold; cursor:grab;"><span style="pointer-events:none;">⠿</span></div>',
          className: 'custom-pin-container',
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });

        marker = L.marker(item.floorCoord, {
          icon: pinIcon,
          draggable: true,
          title: '[แอดมิน] คลิกลากเพื่อย้าย ' + item.assetId
        }).addTo(map);

        marker.on('dragstart', function () {
          marker.closePopup();
          if (map) map.dragging.disable();
        });

        marker.on('dragend', function (e) {
          if (map) map.dragging.enable();
          const newLatLng = e.target.getLatLng();
          const newY = Math.round(newLatLng.lat);
          const newX = Math.round(newLatLng.lng);
          item.floorCoord = [newY, newX];
          storageService.set('pyh_assets_data', assetsList);
          if (_ctx.isFirebaseReady() && _ctx.db && item.firestoreId) {
            _ctx.updateDoc(_ctx.doc(_ctx.db, 'assets', item.firestoreId), { floorCoord: [newY, newX] }).catch(err => {
              console.warn('Firestore floor drag update error:', err);
              showMapToast('⚠️ บันทึกพิกัดผังอาคารลงคลาวด์ไม่สำเร็จ (บันทึกในเครื่องแล้ว)');
            });
          }
          showMapToast('📍 ย้ายตำแหน่ง [' + item.assetId + '] ไปยังพิกัด [Y: ' + newY + ', X: ' + newX + '] เรียบร้อยแล้ว');
        });
      } else {
        marker = L.circleMarker(item.floorCoord, {
          radius: 9,
          fillColor: pinColor,
          color: '#ffffff',
          weight: 2,
          opacity: 1,
          fillOpacity: 0.95
        }).addTo(map);
      }

      marker.bindPopup(buildAssetPopupHtml(item, index, { isAdmin, isGuest, color: pinColor, isCampus: false }));
      markers.push(marker);
    });
  }

  _ctx.renderDashboardAssetChips();
  _ctx.renderTechRoutingList();
}

/**
 * ประเมินสถานะของอุปกรณ์เพื่อกำหนดสีหมุดบนแผนผัง
 * @param {Object} asset - ข้อมูลครุภัณฑ์
 * @returns {Object} { level: 'normal'|'warning'|'critical', className: string, label: string }
 */
export function evaluatePinStatus(asset) {
  const brokenStatuses = ['ชำรุด', 'รอซ่อม', 'ไม่พร้อมใช้งาน', 'broken', 'repair', 'repairing', 'issue'];
  if (asset?.status && brokenStatuses.includes(String(asset.status).toLowerCase())) {
    return {
      level: 'critical',
      className: 'pin-critical',
      label: 'ชำรุด / รอซ่อม'
    };
  }

  if (asset?.nextInspectionDate) {
    const nextDate = asset.nextInspectionDate.toDate
      ? asset.nextInspectionDate.toDate()
      : new Date(asset.nextInspectionDate);

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    nextDate.setHours(0, 0, 0, 0);

    const diffTime = nextDate - today;
    const daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (daysRemaining < 0) {
      return {
        level: 'critical',
        className: 'pin-critical',
        label: `เกินกำหนดตรวจ ${Math.abs(daysRemaining)} วัน`
      };
    }

    if (daysRemaining <= 30) {
      return {
        level: 'warning',
        className: 'pin-warning',
        label: `ใกล้ถึงรอบตรวจ (อีก ${daysRemaining} วัน)`
      };
    }
  }

  return {
    level: 'normal',
    className: 'pin-normal',
    label: 'ปกติ / พร้อมใช้งาน'
  };
}

export function updateMapLegendCount(summary) {
  const elNormal = document.getElementById('legend-count-normal');
  const elWarning = document.getElementById('legend-count-warning');
  const elCritical = document.getElementById('legend-count-critical');

  if (elNormal) elNormal.textContent = summary.normal;
  if (elWarning) elWarning.textContent = summary.warning;
  if (elCritical) elCritical.textContent = summary.critical;
}

/**
 * สร้างวงรัศมี Heatmap บนแผนผังอาคารสำหรับจุดที่มีประวัติเสียบ่อย
 * @param {HTMLElement} mapContainer - กล่องแสดงรูปแผนผัง
 * @param {Array} assetsWithCoords - รายการอุปกรณ์ที่มี posX, posY และ repairCount
 */
export function renderSafetyHeatmapLayer(mapContainer, assetsWithCoords) {
  if (!mapContainer) return;
  mapContainer.querySelectorAll('.heatmap-blob').forEach(el => el.remove());

  (assetsWithCoords || []).forEach(asset => {
    const repairs = asset.repairCount || 0;
    if (repairs === 0 || asset.posX == null || asset.posY == null) return;

    const blob = document.createElement('div');
    blob.className = 'heatmap-blob';
    blob.style.position = 'absolute';
    blob.style.left = `${asset.posX}%`;
    blob.style.top = `${asset.posY}%`;
    blob.style.transform = 'translate(-50%, -50%)';
    blob.style.pointerEvents = 'none';
    blob.style.borderRadius = '50%';
    blob.style.zIndex = '5';

    const size = Math.min(140, 50 + (repairs * 20));
    blob.style.width = `${size}px`;
    blob.style.height = `${size}px`;
    blob.style.background = repairs >= 3
      ? 'radial-gradient(circle, rgba(239,68,68,0.55) 0%, rgba(239,68,68,0) 70%)'
      : 'radial-gradient(circle, rgba(245,158,11,0.45) 0%, rgba(245,158,11,0) 70%)';

    mapContainer.appendChild(blob);
  });
}
