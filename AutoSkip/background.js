// Receives click requests from content.js and performs a real mouse click
// using the Chrome DevTools Protocol, so YouTube sees a trusted event.

async function trustedClick(tabId, x, y) {
  const target = { tabId };
  await chrome.debugger.attach(target, '1.3');
  try {
    const base = { x, y, button: 'left', clickCount: 1 };
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', { ...base, type: 'mouseMoved', button: 'none', clickCount: 0 });
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', { ...base, type: 'mousePressed' });
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', { ...base, type: 'mouseReleased' });
  } finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== 'click' || !sender.tab?.id) return;

  trustedClick(sender.tab.id, msg.x, msg.y)
    .then(() => sendResponse({ ok: true }))
    .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));

  return true; // keep the message channel open for the async response
});
