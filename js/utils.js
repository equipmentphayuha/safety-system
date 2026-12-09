// js/utils.js
// ฟังก์ชันช่วยเหลือทั่วไป (Pure Utilities & Browser Helpers)

import { normalizeAssetRecord } from './constants.js';

// ฟังก์ชันแปลงวันที่ให้เป็นรูปแบบภาษาไทยทางการ เช่น "8 กันยายน พ.ศ. 2569"
export function formatThaiFullDate(dateObj = new Date()) {
  const thaiMonths = [
    "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
    "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"
  ];
  const d = dateObj.getDate();
  const m = thaiMonths[dateObj.getMonth()];
  const y = dateObj.getFullYear() + 543;
  return `วันที่ ${d} ${m} พ.ศ. ${y}`;
}

// ฟังก์ชันช่วยจัดการ Inline Form Validation
export function validateForm(formElement) {
  if (!formElement) return true;
  let isValid = true;

  // 1. ล้างสถานะ Error เดิม
  formElement.querySelectorAll('.field-error-msg').forEach(el => el.textContent = '');
  formElement.querySelectorAll('input, select, textarea').forEach(el => {
    el.classList.remove('input-error-border');
  });

  // 2. ตรวจสอบช่องบังคับกรอก (data-required)
  const requiredInputs = formElement.querySelectorAll('[data-required]');
  requiredInputs.forEach(input => {
    const errorEl = document.getElementById(`${input.id}-error`);
    const val = input.value.trim();

    if (!val) {
      isValid = false;
      input.classList.add('input-error-border');
      if (errorEl) errorEl.textContent = input.getAttribute('data-required') || 'กรุณากรอกข้อมูลในช่องนี้';
      return;
    }

    // 3. ตรวจสอบ Pattern เพิ่มเติม (data-pattern)
    const pattern = input.getAttribute('data-pattern');
    if (pattern) {
      const regex = new RegExp(pattern);
      if (!regex.test(val)) {
        isValid = false;
        input.classList.add('input-error-border');
        if (errorEl) {
          errorEl.textContent = input.getAttribute('data-pattern-msg') || 'รูปแบบข้อมูลไม่ถูกต้อง';
        }
      }
    }
  });

  // 4. ลบขอบแดงทันทีเมื่อผู้ใช้เริ่มพิมพ์แก้ไข
  requiredInputs.forEach(input => {
    if (!input.dataset.validationBound) {
      input.dataset.validationBound = 'true';
      input.addEventListener('input', () => {
        input.classList.remove('input-error-border');
        const err = document.getElementById(`${input.id}-error`);
        if (err) err.textContent = '';
      });
    }
  });

  return isValid;
}

// ฟังก์ชันคัดกรองข้อมูลอุปกรณ์ที่ซ้ำซ้อน และปรับปรุงชื่อประเภทให้อยู่ในมาตรฐานเดียวกัน
export function deduplicateAssets(list) {
  if (!Array.isArray(list)) return [];
  const map = new Map();
  for (const rawItem of list) {
    const item = normalizeAssetRecord(rawItem);
    if (!item || !item.assetId) continue;
    const key = item.assetId.trim().toUpperCase();
    if (!map.has(key)) {
      map.set(key, item);
    } else {
      // หากพบซ้ำ ให้เลือกล่าสุดหรือที่มีข้อมูลสมบูรณ์กว่า
      const existing = map.get(key);
      const chosen = (item.lastChecked && (!existing.lastChecked || item.lastChecked > existing.lastChecked)) ? item : existing;
      map.set(key, chosen);
    }
  }
  return Array.from(map.values());
}

// บีบอัดภาพก่อนจัดเก็บ เพื่อความรวดเร็วและป้องกัน LocalStorage / Memory ล้น
export function compressImageFile(file, maxWidth = 1024, quality = 0.75) {
  return new Promise((resolve) => {
    if (!file || !file.type.startsWith('image/')) {
      resolve(file);
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (blob) {
              const compressedFile = new File([blob], file.name.replace(/\.[^/.]+$/, "") + ".jpg", {
                type: 'image/jpeg',
                lastModified: Date.now()
              });
              resolve(compressedFile);
            } else {
              resolve(file);
            }
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => resolve(file);
      img.src = e.target.result;
    };
    reader.onerror = () => resolve(file);
    reader.readAsDataURL(file);
  });
}

export function readFileAsDataURL(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.readAsDataURL(file);
  });
}
