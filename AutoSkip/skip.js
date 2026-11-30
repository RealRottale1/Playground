const observer = new MutationObserver(() => {
  const skipBtn = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button');
  if (skipBtn) {skipBtn.click();}
});
observer.observe(document.body, {childList: true, subtree: true});