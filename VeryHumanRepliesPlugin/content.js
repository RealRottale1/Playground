// ============================================================
// CONFIG & STATE
// ============================================================
const SELECTORS = {
  messagePane: 'div[role="main"], [data-pagelet="IGDMessagesList"]',
  articleCard: '[role="article"]',
  dialog: 'div[role="dialog"]',
  commentButton: 'svg[aria-label="Comment"], button[aria-label*="Comment"]',
  closeButton: 'svg[aria-label="Close"], button[aria-label="Close"]',
  messageInput: 'div[role="textbox"][contenteditable="true"]'
};

let isActive = true;
let isGeneratingAutoReply = false;
let observer = null;
const injectedReels = new WeakSet();

const halt = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (...args) => console.log("[IG-Reel-Bot]", ...args);

// ============================================================
// INITIALIZATION & STORAGE SYNC
// ============================================================
(async function initContentScript() {
  log("Content script loaded on Instagram.");
  const stored = await chrome.storage.local.get(["isActive"]);
  isActive = stored.isActive !== undefined ? stored.isActive : true;

  setupNavigationAndDomWatchers();
  if (isActive) {
    scanAndInjectButtons();
  }
})();

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes.isActive) return;

  isActive = Boolean(changes.isActive.newValue);
  if (isActive) {
    log("Auto-Reply buttons enabled.");
    scanAndInjectButtons();
  } else {
    log("Auto-Reply buttons disabled — removing injected buttons.");
    removeAllInjectedButtons();
  }
});

// ============================================================
// URL CHANGE & DOM WATCHERS
// ============================================================
function isOnDirectMessages() {
  return window.location.pathname.startsWith("/direct/");
}

function setupNavigationAndDomWatchers() {
  // Catch SPA URL transitions (switching chats or entering/leaving DMs)
  if (window.navigation) {
    window.navigation.addEventListener("navigatesuccess", () => {
      if (!isActive) return;
      if (isOnDirectMessages()) {
        setTimeout(scanAndInjectButtons, 400);
      } else {
        removeAllInjectedButtons();
      }
    });
  }

  // Catch lazy-loaded messages when scrolling or opening a thread
  let scanScheduled = false;
  observer = new MutationObserver(() => {
    if (!isActive || !isOnDirectMessages() || scanScheduled) return;

    scanScheduled = true;
    requestAnimationFrame(() => {
      scanScheduled = false;
      scanAndInjectButtons();
    });
  });

  observer.observe(document.body, { childList: true, subtree: true });
}

function removeAllInjectedButtons() {
  document.querySelectorAll(".VHRButton").forEach((btn) => btn.remove());
}

// ============================================================
// REEL DETECTION & OVERLAID BUTTON INJECTION
// ============================================================
function hasClipOrReelIcon(card) {
  const labeledIcon = card.querySelector(
    'svg[aria-label*="Clip" i], svg[aria-label*="Reel" i], [aria-label*="Clip" i], [aria-label*="Reel" i]'
  );
  if (labeledIcon) return true;

  const svgTitles = Array.from(card.querySelectorAll("svg title"));
  return svgTitles.some((titleEl) => /clip|reel/i.test((titleEl.textContent || "").trim()));
}

function scanAndInjectButtons() {
  if (!isActive || !isOnDirectMessages()) return;

  const pane = document.querySelector(SELECTORS.messagePane) || document.body;
  const articles = Array.from(pane.querySelectorAll(SELECTORS.articleCard));

  // Filter for Reel cards and deduplicate nested role="article" wrappers
  const reelCards = articles
    .filter(hasClipOrReelIcon)
    .filter((card, _, all) => !all.some((other) => other !== card && card.contains(other)));

  for (const reelCard of reelCards) {
    if (injectedReels.has(reelCard) && reelCard.querySelector(".VHRButton")) {
      continue;
    }

    if (window.getComputedStyle(reelCard).position === "static") {
      reelCard.style.position = "relative";
    }

    const btn = createAutoReplyButton();
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      handleGenerateReply(btn, reelCard);
    });

    reelCard.appendChild(btn);
    injectedReels.add(reelCard);
  }
}

function createAutoReplyButton() {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = "Auto Generate Reply";
  btn.classList.add("VHRButton");
  Object.assign(btn.style, {
    position: "absolute",
    bottom: "8px",
    right: "8px",
    zIndex: "10",
    padding: "5px 10px",
    fontSize: "12px",
    fontWeight: "600",
    color: "#ffffff",
    backgroundColor: "rgba(0, 149, 246, 0.92)",
    border: "none",
    borderRadius: "8px",
    boxShadow: "0 2px 6px rgba(0, 0, 0, 0.35)",
    cursor: "pointer"
  });
  return btn;
}

// ============================================================
// CLICK HANDLER: ALWAYS HEART + SCRAPE COMMENTS & DRAFT REPLY
// ============================================================
async function handleGenerateReply(btn, reelCard) {
  if (!isActive || isGeneratingAutoReply) return;

  isGeneratingAutoReply = true;
  btn.disabled = true;
  btn.textContent = "Opening Reel...";

  let draftReply = "";

  try {
    const clickTarget = reelCard.querySelector('div[role="button"], button') || reelCard;
    clickTarget.click();

    const dialog = await waitForElement(SELECTORS.dialog, 6000);
    if (dialog) {
      await halt(800);
      btn.textContent = "Reading comments...";

      const commentTrigger = dialog.querySelector(SELECTORS.commentButton);
      if (commentTrigger) {
        const clickable = commentTrigger.closest('button, div[role="button"]') || commentTrigger;
        clickable.click();
        await halt(600 + Math.random() * 800);
      }

      const dialogText = (dialog.innerText || "").toLowerCase();
      const commentsDisabled =
        dialogText.includes("comments on this post have been limited") ||
        dialogText.includes("comments are turned off") ||
        dialogText.includes("no comments yet");

      if (!commentsDisabled) {
        const comments = extractTopComments(dialog, 15);
        log(`Extracted ${comments.length} comment(s):`, comments);

        if (comments.length >= 3) {
          btn.textContent = "Generating reply...";
          const condensedComments = comments.map((c, idx) => `${idx + 1}. ${c}`).join("\n");

          const decision = await new Promise((resolve) => {
            chrome.runtime.sendMessage(
              { type: "ANALYZE_COMMENTS", condensedComments },
              (res) => resolve(res || { action: "HEART", reply: "" })
            );
          });

          if (decision.action === "REPLY" && decision.reply) {
            draftReply = decision.reply;
          }
        }
      }

      await closeReelModal();
      await halt(450);
    }

    // Always heart the Reel via the hover reaction menu
    btn.textContent = "Hearting Reel...";
    const hearted = await heartReel(reelCard);

    if (draftReply) {
      await insertDraftReply(draftReply);
      await resetButtonAfterStatus(btn, hearted ? "Hearted & drafted!" : "Drafted!");
    } else {
      await resetButtonAfterStatus(btn, hearted ? "Hearted ❤️!" : "Could not heart");
    }
  } catch (err) {
    console.error("[IG-Reel-Bot] Error generating reply:", err);
    await closeReelModal();
    await resetButtonAfterStatus(btn, "Error — try again");
  } finally {
    isGeneratingAutoReply = false;
    btn.disabled = false;
  }
}

async function resetButtonAfterStatus(btn, statusText) {
  btn.textContent = statusText;
  await halt(2000);
  if (document.contains(btn)) {
    btn.textContent = "Auto Generate Reply";
  }
}

// ============================================================
// HOVER REACTION MENU HEART HELPER
// ============================================================
function triggerDesktopHover(el) {
  const rect = el.getBoundingClientRect();
  const coords = {
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
    bubbles: true,
    cancelable: true,
    view: window
  };

  // Walk from the Reel card up to its message row so non-bubbling enter events hit React listeners
  const targets = [];
  let cur = el;
  for (let depth = 0; depth < 6 && cur && cur !== document.body; depth++) {
    targets.push(cur);
    if (cur.getAttribute("role") === "row") break;
    cur = cur.parentElement;
  }

  for (const target of targets) {
    target.dispatchEvent(new PointerEvent("pointerover", { ...coords, pointerType: "mouse" }));
    target.dispatchEvent(
      new PointerEvent("pointerenter", { ...coords, bubbles: false, pointerType: "mouse" })
    );
    target.dispatchEvent(new MouseEvent("mouseover", coords));
    target.dispatchEvent(new MouseEvent("mouseenter", { ...coords, bubbles: false }));
    target.dispatchEvent(new MouseEvent("mousemove", coords));
  }
}

function findReactButton(row, reelEl) {
  const isReactEl = (el) => {
    const label = el.getAttribute("aria-label") || "";
    if (/react|emoji/i.test(label) && !/remove|choose an emoji/i.test(label)) return true;
    const svg = el.querySelector("svg[aria-label]");
    return Boolean(svg && /react|emoji/i.test(svg.getAttribute("aria-label") || ""));
  };

  // 1. Check inside the message row first
  const rowButtons = Array.from(row.querySelectorAll('button, div[role="button"]')).filter(
    (btn) => !btn.classList.contains("VHRButton") && btn.offsetParent !== null && isReactEl(btn)
  );
  if (rowButtons.length > 0) return rowButtons[0];

  // 2. Fallback: check visible React buttons aligned vertically with the Reel
  const reelRect = reelEl.getBoundingClientRect();
  const pane = document.querySelector(SELECTORS.messagePane) || document.body;
  const globalButtons = Array.from(pane.querySelectorAll('button, div[role="button"]')).filter(
    (btn) => {
      if (btn.classList.contains("VHRButton") || btn.offsetParent === null || !isReactEl(btn)) {
        return false;
      }
      const r = btn.getBoundingClientRect();
      return r.top >= reelRect.top - 40 && r.bottom <= reelRect.bottom + 40;
    }
  );

  return globalButtons[0] || null;
}

function isHeartButton(el) {
  if (el.offsetParent === null) return false;
  const label = (el.getAttribute("aria-label") || "").trim();
  const text = (el.textContent || "").trim();
  const img = el.querySelector("img");
  const imgAlt = (img?.getAttribute("alt") || "").trim();

  return (
    label === "❤️" ||
    label === "❤" ||
    /red heart/i.test(label) ||
    text === "❤️" ||
    text === "❤" ||
    imgAlt === "❤️" ||
    imgAlt === "❤"
  );
}

function hasExistingHeart(row, reelCard) {
  if (!row) return false;
  const candidates = Array.from(row.querySelectorAll('img[alt="❤️"], img[alt="❤"], span, div'));
  return candidates.some((el) => {
    if (reelCard.contains(el) || el.closest(".VHRButton")) return false;
    if (el.tagName === "IMG") return true;
    const txt = (el.textContent || "").trim();
    return el.children.length === 0 && (txt === "❤️" || txt === "❤");
  });
}

async function heartReel(reelCard) {
  if (!reelCard || !document.contains(reelCard)) {
    console.warn("[IG-Reel-Bot] Cannot heart: Reel element is no longer in DOM.");
    return false;
  }

  const row = reelCard.closest('div[role="row"], div[role="gridcell"]') || reelCard;

  // Avoid toggling off an existing ❤️ if the user clicks the button more than once
  if (hasExistingHeart(row, reelCard)) {
    log("Reel already has a ❤️ reaction.");
    return true;
  }

  // Step 1: Hover message row and poll for the React (smiley) button
  let reactBtn = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    triggerDesktopHover(reelCard);
    await halt(220);
    reactBtn = findReactButton(row, reelCard);
    if (reactBtn) break;
  }

  if (!reactBtn) {
    console.warn("[IG-Reel-Bot] Hover reaction button did not appear.");
    return false;
  }

  // Snapshot existing heart buttons before opening the quick-reaction picker
  const existingHeartBtns = new Set(
    Array.from(document.querySelectorAll('button, div[role="button"]')).filter(isHeartButton)
  );

  // Step 2: Click React button to open the emoji popover
  reactBtn.click();

  let heartBtn = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    await halt(220);
    const allCandidates = Array.from(document.querySelectorAll('button, div[role="button"]')).filter(
      (btn) => !existingHeartBtns.has(btn) && isHeartButton(btn)
    );

    heartBtn =
      allCandidates.find((btn) => btn.closest('[role="dialog"], [role="menu"], [role="listbox"]')) ||
      allCandidates[0] ||
      null;

    if (heartBtn) break;
  }

  if (!heartBtn) {
    console.warn("[IG-Reel-Bot] Heart emoji button did not appear in reaction menu.");
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })
    );
    return false;
  }

  // Step 3: Click ❤️ and verify it registered
  heartBtn.click();
  await halt(500);

  const registered = hasExistingHeart(row, reelCard);
  if (registered) {
    log("Hearted Reel via hover reaction menu.");
  } else {
    console.warn("[IG-Reel-Bot] Clicked ❤️ in hover menu, but could not verify reaction pill.");
  }

  return registered;
}

// ============================================================
// COMMENT SCRAPING & MODAL / TEXTBOX HELPERS
// ============================================================
function extractTopComments(dialogEl, maxCount = 15) {
  const nodes = Array.from(dialogEl.querySelectorAll("ul li, div[role='button']"));
  const results = [];

  for (const node of nodes) {
    if (results.length >= maxCount) break;

    const lines = (node.innerText || "")
      .split("\n")
      .map((l) => l.trim())
      .filter(
        (l) =>
          l &&
          !/^(reply|see translation|view replies.*|\d+\s*(like|likes)|like|\d+[smhdw])$/i.test(l)
      );

    const commentBody = lines.length >= 2 ? lines.slice(1).join(" ").slice(0, 180) : "";

    const gifImg = Array.from(node.querySelectorAll("img")).find((img) => {
      const alt = (img.alt || "").toLowerCase();
      const isAvatar = alt.includes("profile picture") || img.width <= 44;
      return !isAvatar && (img.src.includes("giphy") || img.width > 60);
    });

    const gifText = gifImg
      ? `[GIF: ${gifImg.alt && gifImg.alt !== "GIF" ? gifImg.alt : "reaction gif"}]`
      : "";

    const combined = `${commentBody} ${gifText}`.trim();
    if (combined && !results.includes(combined)) {
      results.push(combined);
    }
  }

  return results;
}

async function closeReelModal() {
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true })
  );
  await halt(500);

  const closeIcon = document.querySelector(SELECTORS.closeButton);
  if (closeIcon) {
    const btn = closeIcon.closest('button, div[role="button"]') || closeIcon;
    btn.click();
    await halt(500);
  }
}

async function insertDraftReply(replyText) {
  const textbox = document.querySelector(SELECTORS.messageInput);
  if (!textbox) {
    log("Message input box not found; could not insert draft.");
    return;
  }

  textbox.focus();
  await halt(150);

  document.execCommand("selectAll", false, null);
  document.execCommand("insertText", false, replyText);
  textbox.dispatchEvent(new Event("input", { bubbles: true }));
  log(`Drafted reply in DM box (not sent): "${replyText}"`);
}

async function waitForElement(selector, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = document.querySelector(selector);
    if (el) return el;
    await halt(250);
  }
  return null;
}