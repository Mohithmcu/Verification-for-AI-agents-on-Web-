import { randomUUID } from "crypto";
import { sha256, verifySignature } from "./crypto";
import { ActionLogEntry } from "./store";
import { store } from "./store";

const GENESIS = "genesis";

function canonicalEntryString(fields: {
  agentId: string;
  action: string;
  payload: Record<string, unknown>;
  reasoningHash: string;
  timestamp: number;
  prevHash: string;
}): string {
  // Deterministic ordering matters for hashing -- sort payload keys.
  const sortedPayload = Object.keys(fields.payload)
    .sort()
    .reduce((acc, k) => ({ ...acc, [k]: fields.payload[k] }), {} as Record<string, unknown>);
  return JSON.stringify({ ...fields, payload: sortedPayload });
}

export interface SubmitActionInput {
  agentId: string;
  action: string;
  payload: Record<string, unknown>;
  reasoningHash: string;
  signature: string; // signature over the entryHash, produced by the agent's private key
  timestamp?: number;
}

export type SubmitActionResult =
  | { ok: true; entry: ActionLogEntry }
  | { ok: false; error: string };

/** Appends a signed action to an agent's chain. The caller (agent) computes entryHash itself
 * using the same canonical scheme and signs it -- the registry recomputes it independently
 * so it can't be tricked by a mismatched hash. */
export function submitAction(input: SubmitActionInput): SubmitActionResult {
  const agent = store.getAgent(input.agentId);
  if (!agent) return { ok: false, error: "Unknown agent id" };

  const chain = store.getChain(input.agentId);
  const prevHash = chain.length > 0 ? chain[chain.length - 1].entryHash : GENESIS;
  const timestamp = input.timestamp ?? Date.now();

  const canonical = canonicalEntryString({
    agentId: input.agentId,
    action: input.action,
    payload: input.payload,
    reasoningHash: input.reasoningHash,
    timestamp,
    prevHash,
  });
  const entryHash = sha256(canonical);

  const signatureValid = verifySignature(agent.publicKeyPem, entryHash, input.signature);
  if (!signatureValid) {
    return { ok: false, error: "Signature does not verify against the agent's registered public key" };
  }

  const entry: ActionLogEntry = {
    id: randomUUID(),
    agentId: input.agentId,
    action: input.action,
    payload: input.payload,
    reasoningHash: input.reasoningHash,
    timestamp,
    prevHash,
    entryHash,
    signature: input.signature,
  };
  store.appendAction(entry);
  return { ok: true, entry };
}

export interface ChainAuditResult {
  agentId: string;
  length: number;
  valid: boolean;
  brokenAtIndex: number | null;
  reason: string | null;
}

/** Independently re-derives every hash and signature in an agent's chain -- proves tampering
 * would be detected, without trusting anything the store says about itself. */
export function auditChain(agentId: string): ChainAuditResult {
  const agent = store.getAgent(agentId);
  const chain = store.getChain(agentId);
  if (!agent) return { agentId, length: 0, valid: false, brokenAtIndex: null, reason: "Unknown agent" };

  let expectedPrev = GENESIS;
  for (let i = 0; i < chain.length; i++) {
    const e = chain[i];
    if (e.prevHash !== expectedPrev) {
      return { agentId, length: chain.length, valid: false, brokenAtIndex: i, reason: "Chain link broken (prevHash mismatch)" };
    }
    const recomputed = sha256(
      canonicalEntryString({
        agentId: e.agentId,
        action: e.action,
        payload: e.payload,
        reasoningHash: e.reasoningHash,
        timestamp: e.timestamp,
        prevHash: e.prevHash,
      })
    );
    if (recomputed !== e.entryHash) {
      return { agentId, length: chain.length, valid: false, brokenAtIndex: i, reason: "Entry content does not match its stored hash" };
    }
    if (!verifySignature(agent.publicKeyPem, e.entryHash, e.signature)) {
      return { agentId, length: chain.length, valid: false, brokenAtIndex: i, reason: "Signature does not verify" };
    }
    expectedPrev = e.entryHash;
  }
  return { agentId, length: chain.length, valid: true, brokenAtIndex: null, reason: null };
}

export { canonicalEntryString };
