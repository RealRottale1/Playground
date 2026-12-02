const GEMINI_MODEL = "gemini-3.5-flash-lite";

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type !== "ANALYZE_COMMENTS") return false;

  handleAnalyzeComments(msg.condensedComments)
    .then(sendResponse)
    .catch((err) => {
      console.error("[IG-Reel-Bot] Gemini request failed:", err);
      sendResponse({ action: "HEART", reply: "" });
    });

  // Keep the message channel open for the async response
  return true;
});

async function handleAnalyzeComments(condensedComments) {
  const { geminiApiKey } = await chrome.storage.local.get(["geminiApiKey"]);
  if (!geminiApiKey) {
    console.warn("[IG-Reel-Bot] No Gemini API key saved in extension popup.");
    return { action: "HEART", reply: "" };
  }

  const prompt = [
    "You are helping a user reply casually to an Instagram Reel sent in a DM.",
    "Based on the top comments below, write a short, natural, conversational 1-sentence DM reaction.",
    "Match the vibe/humor of the comments without sounding robotic or formal.",
    'Return ONLY valid JSON in this exact format: {"action":"REPLY","reply":"your short message"}',
    'If the comments are completely unreadable or incoherent, return: {"action":"HEART","reply":""}',
    "",
    "Top comments:",
    condensedComments
  ].join("\n");

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(
    geminiApiKey
  )}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.7,
        responseMimeType: "application/json"
      }
    })
  });

  if (!response.ok) {
    throw new Error(`Gemini HTTP ${response.status}`);
  }

  const data = await response.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  const parsed = JSON.parse(rawText);

  return {
    action: parsed.action === "REPLY" ? "REPLY" : "HEART",
    reply: typeof parsed.reply === "string" ? parsed.reply.trim() : ""
  };
}