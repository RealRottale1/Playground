const SKIP_SELECTORS = [
  '.ytp-skip-ad-button',
  '.ytp-ad-skip-button-modern',
  '.ytp-ad-skip-button'
].join(', ');

function isActuallyVisible(el) {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;

  const style = window.getComputedStyle(el);
  return (
    style.display !== 'none' &&
    style.visibility !== 'hidden' &&
    style.opacity !== '0' &&
    style.pointerEvents !== 'none'
  );
}

function simulateRealClick(el) {
  const rect = el.getBoundingClientRect();
  const clientX = rect.left + rect.width / 2;
  const clientY = rect.top + rect.height / 2;

  const baseOptions = {
    bubbles: true,
    cancelable: true,
    view: window,
    clientX,
    clientY,
    button: 0
  };

  el.dispatchEvent(new PointerEvent('pointerdown', { ...baseOptions, pointerId: 1, isPrimary: true, buttons: 1 }));
  el.dispatchEvent(new MouseEvent('mousedown', { ...baseOptions, buttons: 1 }));
  el.dispatchEvent(new PointerEvent('pointerup', { ...baseOptions, pointerId: 1, isPrimary: true, buttons: 0 }));
  el.dispatchEvent(new MouseEvent('mouseup', { ...baseOptions, buttons: 0 }));
  el.dispatchEvent(new MouseEvent('click', { ...baseOptions, buttons: 0 }));
}

let lastClickTime = 0;

function tryClickSkip() {
  if (!document.querySelector('.html5-video-player.ad-showing')) return;
  if (Date.now() - lastClickTime < 500) return;

  const buttons = document.querySelectorAll(SKIP_SELECTORS);
  for (const btn of buttons) {
    if (isActuallyVisible(btn)) {
      lastClickTime = Date.now();
      simulateRealClick(btn);
      console.log('Skipped ad:', btn);
      break;
    }
  }
}

const observer = new MutationObserver(tryClickSkip);

observer.observe(document.body, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['style', 'class']
});