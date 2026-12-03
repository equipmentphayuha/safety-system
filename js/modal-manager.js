// js/modal-manager.js
// โมดูลจัดการ Custom App Modal และ Override window.alert

let _modalResolveCallback = null;

export function showAppModal(title, message, type = 'info') {
  return new Promise((resolve) => {
    _modalResolveCallback = resolve;
    const overlay = document.getElementById('custom-app-modal');
    const titleEl = document.getElementById('app-modal-title');
    const msgEl = document.getElementById('app-modal-msg');
    const iconEl = document.getElementById('app-modal-icon');

    if (!overlay || !titleEl || !msgEl || !iconEl) {
      window._nativeAlert(`${title}\n\n${message}`);
      resolve();
      return;
    }

    titleEl.textContent = title;
    msgEl.textContent = message;

    iconEl.className = `app-modal-icon ${type}`;
    if (type === 'success') iconEl.innerHTML = '✓';
    else if (type === 'error') iconEl.innerHTML = '✕';
    else if (type === 'warning') iconEl.innerHTML = '⚠️';
    else iconEl.innerHTML = 'ℹ️';

    overlay.classList.add('active');
  });
}

export function closeAppModal() {
  const overlay = document.getElementById('custom-app-modal');
  if (overlay) overlay.classList.remove('active');
  if (typeof _modalResolveCallback === 'function') {
    const cb = _modalResolveCallback;
    _modalResolveCallback = null;
    cb();
  }
}

export function initModalManager() {
  window.showAppModal = showAppModal;
  window.closeAppModal = closeAppModal;

  document.addEventListener('click', (e) => {
    const overlay = document.getElementById('custom-app-modal');
    if (overlay && e.target === overlay) {
      closeAppModal();
    }
  });

  if (!window._nativeAlert) {
    window._nativeAlert = window.alert;
  }
  window.alert = function (message) {
    let title = 'แจ้งเตือนจากระบบ';
    let type = 'info';
    const str = String(message || '');

    if (str.includes('สำเร็จ') || str.includes('เรียบร้อย') || str.includes('✅') || str.includes('🎉')) {
      title = 'ดำเนินการสำเร็จ';
      type = 'success';
    } else if (str.includes('ผิดพลาด') || str.includes('ไม่สำเร็จ') || str.includes('ล้มเหลว') || str.includes('❌') || str.includes('ไม่ถูกต้อง')) {
      title = 'เกิดข้อผิดพลาด';
      type = 'error';
    } else if (str.includes('คำเตือน') || str.includes('⚠️') || str.includes('กรุณา') || str.includes('🔒') || str.includes('⏰')) {
      title = 'ข้อความแจ้งเตือน';
      type = 'warning';
    }

    return showAppModal(title, str, type);
  };
}
