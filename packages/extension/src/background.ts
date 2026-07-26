import { generateIdentity, unlockIdentity, localFingerprint, StoredIdentity } from "./shared/crypto-client";
import { prepareSignedAction, nextPrevHash } from "./shared/action-signer";
import { RegistryClient } from "./shared/registry-client";

interface AppState {
  identity: StoredIdentity | null;
  agentId: string | null; // assigned by the registry at registration time
  registryUrl: string;
  name: string;
  owner: string;
  authorizedLimit: number;
}

const DEFAULTS: AppState = {
  identity: null,
  agentId: null,
  registryUrl: "https://verification-for-ai-agents-on-web.onrender.com",
  name: "Unnamed Agent",
  owner: "unknown",
  authorizedLimit: 50,
};

async function loadState(): Promise<AppState> {
  const stored = await chrome.storage.local.get(["identity", "agentId", "registryUrl", "name", "owner", "authorizedLimit"]);
  return {
    identity: stored.identity ?? null,
    agentId: stored.agentId ?? null,
    registryUrl: stored.registryUrl ?? DEFAULTS.registryUrl,
    name: stored.name ?? DEFAULTS.name,
    owner: stored.owner ?? DEFAULTS.owner,
    authorizedLimit: typeof stored.authorizedLimit === "number" ? stored.authorizedLimit : DEFAULTS.authorizedLimit,
  };
}

async function saveState(partial: Partial<AppState>): Promise<void> {
  await chrome.storage.local.set(partial);
}

/** Ensures an identity exists, generating one on first run. Idempotent. */
async function ensureIdentity(): Promise<StoredIdentity> {
  const state = await loadState();
  if (state.identity) return state.identity;
  const unlocked = await generateIdentity();
  const stored: StoredIdentity = {
    privateKeyPkcs8B64: unlocked.privateKeyPkcs8B64,
    publicKeyPem: unlocked.publicKeyPem,
    createdAt: unlocked.createdAt,
  };
  await saveState({ identity: stored });
  return stored;
}

chrome.runtime.onInstalled.addListener(() => {
  ensureIdentity().catch((err) => console.error("[agent-attestation] identity generation failed", err));
});

type Message =
  | { type: "GET_STATUS" }
  | { type: "REGISTER"; registryUrl: string; name: string; owner: string; authorizedLimit: number }
  | { type: "SUBMIT_ACTION"; action: string; description: string; reasoning: string; payload?: Record<string, unknown> }
  | { type: "GET_CHAIN" };

async function handleMessage(msg: Message): Promise<unknown> {
  switch (msg.type) {
    case "GET_STATUS": {
      const identity = await ensureIdentity();
      const state = await loadState();
      const fingerprint = await localFingerprint(identity.publicKeyPem);
      // If we have an agentId stored, verify the registry is actually reachable
      let registered = state.agentId !== null;
      if (registered && state.agentId) {
        try {
          const client = new RegistryClient(state.registryUrl);
          await client.getChain(state.agentId);
        } catch {
          // Registry unreachable or agent gone — reset registration state
          await saveState({ agentId: null });
          registered = false;
        }
      }
      return {
        fingerprint,
        publicKeyPem: identity.publicKeyPem,
        agentId: registered ? state.agentId : null,
        registered,
        registryUrl: state.registryUrl,
        name: state.name,
        owner: state.owner,
        authorizedLimit: state.authorizedLimit,
      };
    }

    case "REGISTER": {
      const identity = await ensureIdentity();
      const client = new RegistryClient(msg.registryUrl);
      const agent = await client.registerAgent({
        name: msg.name,
        owner: msg.owner,
        publicKeyPem: identity.publicKeyPem,
        authorizedLimit: msg.authorizedLimit,
      });
      await saveState({
        agentId: agent.id,
        registryUrl: msg.registryUrl,
        name: msg.name,
        owner: msg.owner,
        authorizedLimit: msg.authorizedLimit,
      });
      return { agent };
    }

    case "SUBMIT_ACTION": {
      const state = await loadState();
      if (!state.identity || !state.agentId) {
        throw new Error("Agent is not registered yet — register with a registry first.");
      }
      const unlocked = await unlockIdentity(state.identity);
      const client = new RegistryClient(state.registryUrl);

      const chainResult = (await client.getChain(state.agentId)) as { chain: Array<{ entryHash: string }> };
      const prevHash = nextPrevHash(chainResult.chain);

      const signed = await prepareSignedAction(unlocked.privateKey, {
        agentId: state.agentId,
        action: msg.action,
        payload: { description: msg.description, ...(msg.payload ?? {}) },
        reasoning: msg.reasoning,
        prevHash,
      });

      const result = await client.submitAction(state.agentId, signed);
      return result;
    }

    case "GET_CHAIN": {
      const state = await loadState();
      if (!state.agentId) return { chain: [], audit: null };
      const client = new RegistryClient(state.registryUrl);
      try {
        return await client.getChain(state.agentId);
      } catch (err) {
        // If the agent no longer exists in registry (e.g. after a DB reset), clear stale state
        console.warn("[agent-attestation] registry unreachable or agent not found, clearing agentId:", err);
        await saveState({ agentId: null });
        return { chain: [], audit: null };
      }
    }

    default:
      throw new Error(`Unknown message type: ${(msg as { type: string }).type}`);
  }
}

chrome.runtime.onMessage.addListener((msg: Message, _sender, sendResponse) => {
  handleMessage(msg)
    .then((result) => sendResponse({ ok: true, result }))
    .catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
  return true; // keep the message channel open for the async response
});
