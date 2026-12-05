// Finds a visible YouTube "Skip" button and asks the background worker to
// click it with a trusted (real) mouse event via the debugger API.

const SKIP_SELECTORS = [
  '.ytp-skip-ad-button',
  '.ytp-ad-skip-button-modern',
  '.ytp-ad-skip-button',
  '.ytp-ad-skip-button-container button'
].join(', ');

let busy = false;

function findSkipButton() {
  for (const btn of document.querySelectorAll(SKIP_SELECTORS)) {
    const rect = btn.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;

    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;

    const style = getComputedStyle(btn);
    if (style.visibility === 'hidden' || parseFloat(style.opacity) < 0.5) continue;

    // Make sure nothing is covering the button at the point we will click.
    const topEl = document.elementFromPoint(x, y);
    if (!topEl || !(btn === topEl || btn.contains(topEl) || topEl.contains(btn))) continue;

    return { x, y };
  }
  return null;
}

function check() {
  if (busy) return;
  if (!document.querySelector('.html5-video-player.ad-showing')) return;

  const point = findSkipButton();
  if (!point) return;

  busy = true;
  chrome.runtime.sendMessage({ type: 'click', x: point.x, y: point.y }, (res) => {
    if (chrome.runtime.lastError || !res?.ok) {
      console.warn('[AutoSkip] click failed:', chrome.runtime.lastError?.message || res?.error);
    } else {
      console.log('[AutoSkip] skipped ad');
    }
    // Short cooldown so we don't spam clicks while the ad UI tears down.
    setTimeout(() => { busy = false; }, 1000);
  });
}

new MutationObserver(check).observe(document.documentElement, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['class', 'style']
});

// Fallback in case the button becomes visible via a CSS transition only.
setInterval(check, 500);
