const apiKeyInput = document.getElementById("apiKey");
const saveKeyBtn = document.getElementById("saveKeyBtn");
const startBtn = document.getElementById("startBtn");
const statusEl = document.getElementById("status");

let isToggling = false;

function updateToggleUI(isActive) {
  startBtn.textContent = isActive ? "Disable Auto-Reply Buttons" : "Enable Auto-Reply Buttons";
  statusEl.textContent = isActive ? "Active on Instagram DMs." : "Paused.";
}

async function initPopup() {
  const { geminiApiKey, isActive = true } = await chrome.storage.local.get([
    "geminiApiKey",
    "isActive"
  ]);

  if (geminiApiKey) {
    apiKeyInput.value = geminiApiKey;
  }

  // Persist default true on first run if unset
  await chrome.storage.local.set({ isActive });
  updateToggleUI(isActive);
}

saveKeyBtn.addEventListener("click", async () => {
  const key = apiKeyInput.value.trim();
  await chrome.storage.local.set({ geminiApiKey: key });
  statusEl.textContent = key ? "API key saved." : "API key cleared.";
});

startBtn.addEventListener("click", async () => {
  if (isToggling) return;
  isToggling = true;

  try {
    const { isActive = true } = await chrome.storage.local.get(["isActive"]);
    const nextState = !isActive;
    await chrome.storage.local.set({ isActive: nextState });
    updateToggleUI(nextState);
  } finally {
    isToggling = false;
  }
});

initPopup();