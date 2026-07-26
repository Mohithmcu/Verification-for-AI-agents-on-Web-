import { createHmac } from "crypto";
import { store, Webhook } from "./store";

/** Fire-and-forget webhook delivery for a given event */
export async function dispatchWebhook(
  agentId: string,
  event: string,
  payload: Record<string, unknown>
): Promise<void> {
  const hooks = store.listWebhooks(agentId).filter(w => w.events.includes(event) || w.events.includes("*"));
  if (hooks.length === 0) return;

  const body = JSON.stringify({ event, agentId, timestamp: Date.now(), payload });

  for (const hook of hooks) {
    const sig = createHmac("sha256", hook.secret).update(body).digest("hex");
    fetch(hook.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Attestation-Event": event,
        "X-Attestation-Signature": `sha256=${sig}`,
      },
      body,
    }).catch(err => {
      console.error(`[webhook] Failed delivery to ${hook.url}:`, err.message);
    });
  }
}
