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
// REEL DETECTION & BUTTON INJECTION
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
    const nextSibling = reelCard.nextElementSibling;
    const alreadyHasButton =
      injectedReels.has(reelCard) && nextSibling && nextSibling.classList.contains("VHRButton");

    if (alreadyHasButton) continue;

    const btn = createAutoReplyButton();
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      handleGenerateReply(btn, reelCard);
    });

    reelCard.insertAdjacentElement("afterend", btn);
    injectedReels.add(reelCard);
  }
}

function createAutoReplyButton() {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = "Auto Generate Reply";
  btn.classList.add("VHRButton");
  Object.assign(btn.style, {
    display: "inline-block",
    position: "absolute",
    bottom: "0",
    right: "0",
    marginTop: "6px",
    padding: "5px 10px",
    fontSize: "12px",
    fontWeight: "600",
    color: "#ffffff",
    backgroundColor: "#0095f6",
    border: "none",
    borderRadius: "8px",
    cursor: "pointer"
  });
  return btn;
}

// ============================================================
// CLICK HANDLER: SCRAPE COMMENTS & DRAFT REPLY (NO AUTO-SEND)
// ============================================================
async function handleGenerateReply(btn, reelCard) {
  if (!isActive || isGeneratingAutoReply) return;

  isGeneratingAutoReply = true;
  btn.disabled = true;
  btn.textContent = "Opening Reel...";

  try {
    const clickTarget = reelCard.querySelector('div[role="button"], button') || reelCard;
    clickTarget.click();

    const dialog = await waitForElement(SELECTORS.dialog, 6000);
    if (!dialog) {
      await insertDraftReply("❤️");
      await resetButtonAfterStatus(btn, "Couldn't open — drafted ❤️");
      return;
    }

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

        await closeReelModal();
        await halt(500);

        if (decision.action === "REPLY" && decision.reply) {
          await insertDraftReply(decision.reply);
          await resetButtonAfterStatus(btn, "Drafted!");
          return;
        }
      }
    }

    await closeReelModal();
    await halt(500);
    await insertDraftReply("❤️");
    await resetButtonAfterStatus(btn, "Few comments — drafted ❤️");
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
      ? `[GIF: ${gifImg.alt && img.alt !== "GIF" ? gifImg.alt : "reaction gif"}]`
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