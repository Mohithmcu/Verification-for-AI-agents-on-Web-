/**
 * Isolated-world content script. This is the only piece with access to
 * both the page's window (via postMessage) and chrome.runtime — it's the
 * bridge between the two. See inject.ts for the page-facing API this
 * relays for, and background.ts for the message types it forwards.
 */

const CHANNEL = "agent-attestation";

export {};

window.addEventListener("message", (event: MessageEvent) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data || data.channel !== CHANNEL || data.direction !== "request") return;

  const { requestId, type, ...args } = data;

  chrome.runtime.sendMessage({ type, ...args }, (response) => {
    window.postMessage(
      {
        channel: CHANNEL,
        direction: "response",
        requestId,
        ok: response?.ok ?? false,
        result: response?.result,
        error: response?.error ?? chrome.runtime.lastError?.message,
      },
      "*"
    );
  });
});
