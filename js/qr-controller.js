// js/qr-controller.js
// โมดูลจัดการ QR Code Modal, ดาวน์โหลดรูป, และพิมพ์สติกเกอร์ QR Code

import { getAssetDirectUrl } from './constants.js';

let _qrModalAsset = null;

let _ctx = {
  getAssetsList: () => []
};

export function initQrController(ctx) {
  _ctx = { ..._ctx, ...ctx };
}

export function showQRModal(assetId) {
  const asset = _ctx.getAssetsList().find(a => a.assetId === assetId);
  if (!asset) return;
  _qrModalAsset = asset;

  const modal = document.getElementById('qr-modal');
  const title = document.getElementById('qr-modal-title');
  const canvas = document.getElementById('qr-modal-canvas');
  const label = document.getElementById('qr-modal-label');

  title.textContent = `QR Code — ${asset.assetId}`;
  label.innerHTML = `<b>${asset.assetId}</b><br>${asset.type || ''}<br>${asset.building || ''} ${asset.location ? '— ' + asset.location : ''}`;
  canvas.innerHTML = '';

  new QRCode(canvas, {
    text: getAssetDirectUrl(asset.assetId),
    width: 200,
    height: 200,
    colorDark: '#000000',
    colorLight: '#ffffff'
  });

  // ซ่อนปุ่มพิมพ์และบันทึกภาพสำหรับ Guest
  const isGuest = (!currentUserRole || currentUserRole === 'guest');
  const printBtn = document.getElementById('qr-modal-print-btn');
  const downloadBtn = document.getElementById('qr-modal-download-btn');
  if (printBtn) printBtn.style.display = isGuest ? 'none' : 'inline-block';
  if (downloadBtn) downloadBtn.style.display = isGuest ? 'none' : 'inline-block';

  modal.style.display = 'flex';
};

export function closeQRModal() {
  document.getElementById('qr-modal').style.display = 'none';
  _qrModalAsset = null;
};

export async function downloadQR() {
  if (!_qrModalAsset) return;
  const cardEl = document.getElementById('qr-tag-card-preview');
  
  // หากมี html2canvas ให้จับภาพทั้งป้ายสติ๊กเกอร์ (Sticker Tag Card)
  if (typeof window.html2canvas === 'function' && cardEl) {
    try {
      const origCanvasInTag = cardEl.querySelector('#qr-modal-canvas canvas');
      const origImgInTag = cardEl.querySelector('#qr-modal-canvas img');
      // ซ่อน duplicate canvas ให้เหลือเฉพาะรูป img เพื่อความคมชัด
      if (origCanvasInTag && origImgInTag) {
        origCanvasInTag.style.display = 'none';
      }
      const renderedCanvas = await window.html2canvas(cardEl, {
        scale: 2, // ความคมชัดสูง 2 เท่า
        useCORS: true,
        backgroundColor: '#ffffff'
      });
      if (origCanvasInTag && origImgInTag) {
        origCanvasInTag.style.display = '';
      }
      const link = document.createElement('a');
      link.download = `TAG-${_qrModalAsset.assetId}.png`;
      link.href = renderedCanvas.toDataURL('image/png');
      link.click();
      return;
    } catch (err) {
      console.warn('html2canvas capture failed, fallback to raw QR code image', err);
    }
  }

  // Fallback กรณีไม่มี html2canvas
  const canvas = document.querySelector('#qr-modal-canvas canvas') || document.querySelector('#qr-modal-canvas img');
  if (!canvas) return;
  const link = document.createElement('a');
  link.download = `QR-${_qrModalAsset.assetId}.png`;
  link.href = (canvas.tagName.toLowerCase() === 'img') ? canvas.src : canvas.toDataURL('image/png');
  link.click();
};

export function printQRModal() {
  if (!requireLogin('สั่งพิมพ์ QR Code')) return;
  const canvas = document.querySelector('#qr-modal-canvas canvas');
  const imgEl = document.querySelector('#qr-modal-canvas img');
  if ((!canvas && !imgEl) || !_qrModalAsset) return;
  const a = _qrModalAsset;
  const qrDataUrl = canvas ? canvas.toDataURL() : (imgEl ? imgEl.src : '');

  const win = window.open('', '_blank');
  win.document.write(`
    <!DOCTYPE html>
    <html><head><meta charset="UTF-8"><title>SAFETY TAG - ${a.assetId}</title>
    <style>
      @page {
        size: auto;
        margin: 4mm;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        padding: 4px;
        font-family: 'Sarabun', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        display: flex;
        justify-content: flex-start;
        align-items: flex-start;
        background: #fff;
      }
      .sticker-tag {
        width: 80mm;
        border: 2px solid #0f172a;
        border-radius: 6px;
        padding: 8px 10px;
        text-align: center;
        background: #fff;
        page-break-inside: avoid;
      }
      .tag-header {
        border-bottom: 2px solid #004d40;
        padding-bottom: 4px;
        margin-bottom: 6px;
      }
      .tag-title {
        font-size: 13px;
        font-weight: 700;
        color: #004d40;
        line-height: 1.2;
      }
      .tag-sub {
        font-size: 10px;
        color: #475569;
        font-weight: 600;
      }
      .tag-qr {
        margin: 6px auto;
        display: flex;
        justify-content: center;
        align-items: center;
      }
      .tag-qr img {
        width: 130px;
        height: 130px;
        display: block;
      }
      .tag-id {
        font-size: 15px;
        font-weight: 800;
        color: #0f172a;
        margin: 4px 0 2px;
        letter-spacing: 0.5px;
      }
      .tag-type {
        font-size: 11px;
        font-weight: 600;
        color: #004d40;
        margin-bottom: 2px;
      }
      .tag-loc {
        font-size: 10px;
        color: #334155;
        line-height: 1.3;
      }
      .tag-footer {
        border-top: 1px dashed #94a3b8;
        margin-top: 6px;
        padding-top: 4px;
        font-size: 9px;
        color: #64748b;
      }
      @media print {
        body { padding: 0; }
        .sticker-tag { box-shadow: none; }
      }
    </style></head><body>
      <div class="sticker-tag">
        <div class="tag-header">
          <div class="tag-title">🏥 โรงพยาบาลพยุหะคีรี</div>
          <div class="tag-sub">FIRE & SAFETY INSPECTION TAG</div>
        </div>
        <div class="tag-qr">
          <img src="${qrDataUrl}">
        </div>
        <div class="tag-id">${a.assetId}</div>
        <div class="tag-type">${a.type || 'อุปกรณ์ความปลอดภัย'}</div>
        <div class="tag-loc">${a.building || ''} ${a.location ? '— ' + a.location : ''}</div>
        <div class="tag-footer">📷 สแกนผ่าน LINE / กล้องมือถือ เพื่อตรวจ & ดูประวัติ</div>
      </div>
      <script>
        window.onload = () => {
          setTimeout(() => {
            window.print();
            window.close();
          }, 300);
        };
      <\/script>
    </body></html>`);
  win.document.close();
};

export function printAllQR() {
  if (!requireLogin('สั่งพิมพ์ QR Code')) return;
  const keyword = (document.getElementById('asset-search')?.value || '').toLowerCase();
  const filtered = _ctx.getAssetsList().filter(a =>
    a.isDeleted !== true && a.status !== 'DECOMMISSIONED' && (
      !keyword ||
    a.assetId?.toLowerCase().includes(keyword) ||
    a.type?.toLowerCase().includes(keyword) ||
    a.location?.toLowerCase().includes(keyword)
    )
  );
  if (filtered.length === 0) { alert('ไม่พบอุปกรณ์ในรายการ'); return; }

  const win = window.open('', '_blank');
  const items = filtered.map(a => `
    <div class="qr-item">
      <div class="tag-header">
        <div class="tag-title">🏥 รพ.พยุหะคีรี</div>
        <div class="tag-sub">SAFETY TAG</div>
      </div>
      <div class="qr-canvas-holder" id="qr-${a.assetId.replace(/[^a-zA-Z0-9]/g, '-')}"></div>
      <b class="tag-id">${a.assetId}</b>
      <div class="tag-type">${a.type || ''}</div>
      <div class="tag-loc">${a.building || ''} ${a.location ? '— ' + a.location : ''}</div>
      <div class="tag-footer">📷 สแกนผ่าน LINE / กล้อง เพื่อตรวจ</div>
    </div>`).join('');

  win.document.write(`
    <!DOCTYPE html>
    <html><head><meta charset="UTF-8"><title>SAFETY TAGS ทั้งหมด (${filtered.length} รายการ)</title>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"><\/script>
    <style>
      @page {
        size: A4;
        margin: 8mm;
      }
      * { box-sizing: border-box; }
      body {
        font-family: 'Sarabun', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        margin: 0;
        padding: 4px;
        background: #fff;
      }
      .grid {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        justify-content: flex-start;
      }
      .qr-item {
        border: 1.5px solid #0f172a;
        border-radius: 6px;
        padding: 6px;
        text-align: center;
        width: 175px;
        font-size: 0.72rem;
        break-inside: avoid;
        background: #fff;
      }
      .tag-header {
        border-bottom: 1.5px solid #004d40;
        padding-bottom: 2px;
        margin-bottom: 4px;
      }
      .tag-title {
        font-size: 11px;
        font-weight: 700;
        color: #004d40;
        line-height: 1.2;
      }
      .tag-sub {
        font-size: 8px;
        color: #64748b;
        font-weight: 600;
      }
      /* ซ่อน Canvas ที่ duplicate จาก qrcodejs ให้แสดงเฉพาะภาพ img */
      .qr-canvas-holder canvas {
        display: none !important;
      }
      .qr-canvas-holder img {
        margin: 4px auto !important;
        display: block !important;
        width: 100px !important;
        height: 100px !important;
      }
      .tag-id {
        font-size: 12px;
        font-weight: 800;
        display: block;
        margin: 4px 0 1px;
        color: #0f172a;
      }
      .tag-type {
        font-size: 9.5px;
        font-weight: 600;
        color: #004d40;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .tag-loc {
        font-size: 8.5px;
        color: #475569;
        line-height: 1.2;
        height: 22px;
        overflow: hidden;
      }
      .tag-footer {
        border-top: 1px dashed #cbd5e1;
        margin-top: 4px;
        padding-top: 3px;
        font-size: 7.5px;
        color: #64748b;
      }
      @media print {
        body { margin: 0; padding: 0; }
        .grid { gap: 6px; }
      }
    </style></head>
    <body>
      <div class="grid">${items}</div>
      <script>
        const assets = ${JSON.stringify(filtered)};
        const baseUrl = ${JSON.stringify(getAssetDirectUrl('__ID__'))};
        assets.forEach(a => {
          const el = document.getElementById('qr-' + a.assetId.replace(/[^a-zA-Z0-9]/g,'-'));
          const directUrl = baseUrl.replace('__ID__', encodeURIComponent(a.assetId));
          if (el) {
            new QRCode(el, {
              text: directUrl,
              width: 100,
              height: 100,
              correctLevel: QRCode.CorrectLevel.M
            });
          }
        });
        setTimeout(() => {
          window.print();
        }, 1200);
      <\/script>
    </body></html>`);
  win.document.close();
};

