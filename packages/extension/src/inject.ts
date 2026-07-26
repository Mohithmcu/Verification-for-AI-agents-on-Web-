/**
 * Runs in the page's own JS context (MV3 "world": "MAIN"), so an
 * automation script or agent framework running in this tab can call
 * window.agentAttestation.* directly. It never touches chrome.* APIs
 * itself (those aren't available in MAIN world) — every call is
 * relayed through window.postMessage to content-script.ts, which is
 * the isolated-world script that actually talks to the extension.
 */

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

export {};

const CHANNEL = "agent-attestation";
const pending = new Map<string, PendingRequest>();

function call(type: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    pending.set(requestId, { resolve, reject });
    window.postMessage({ channel: CHANNEL, direction: "request", requestId, type, ...args }, "*");
  });
}

window.addEventListener("message", (event: MessageEvent) => {
  const data = event.data;
  if (!data || data.channel !== CHANNEL || data.direction !== "response") return;
  const p = pending.get(data.requestId);
  if (!p) return;
  pending.delete(data.requestId);
  if (data.ok) p.resolve(data.result);
  else p.reject(new Error(data.error));
});

declare global {
  interface Window {
    agentAttestation: {
      getStatus: () => Promise<unknown>;
      submitAction: (input: {
        action: string;
        description: string;
        reasoning: string;
        payload?: Record<string, unknown>;
      }) => Promise<unknown>;
      getChain: () => Promise<unknown>;
    };
  }
}

window.agentAttestation = {
  getStatus: () => call("GET_STATUS"),
  submitAction: (input) => call("SUBMIT_ACTION", input),
  getChain: () => call("GET_CHAIN"),
};
