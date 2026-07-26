import { sha256Hex, signMessage } from "./crypto-client";

/**
 * Mirrors packages/registry/src/ledger.ts's `canonicalEntryString` and
 * `submitAction` exactly. The registry recomputes entryHash server-side
 * from these same fields (with its own authoritative prevHash) and checks
 * the submitted signature against it — so the client must reproduce this
 * canonicalization byte-for-byte or a legitimate signature will fail to
 * verify. If the registry's canonicalization ever changes, this must
 * change with it (see packages/extension/test/shared.test.ts, which
 * exercises this against a live registry instance).
 */
function canonicalEntryString(fields: {
  agentId: string;
  action: string;
  payload: Record<string, unknown>;
  reasoningHash: string;
  timestamp: number;
  prevHash: string;
}): string {
  const sortedPayload = Object.keys(fields.payload)
    .sort()
    .reduce((acc, k) => ({ ...acc, [k]: fields.payload[k] }), {} as Record<string, unknown>);
  return JSON.stringify({ ...fields, payload: sortedPayload });
}

export const GENESIS = "genesis";

/** Given the entries already on an agent's chain (from GET /agents/:id/chain),
 *  returns the prevHash the next entry must build on. */
export function nextPrevHash(chain: Array<{ entryHash: string }>): string {
  return chain.length > 0 ? chain[chain.length - 1].entryHash : GENESIS;
}

export interface PrepareActionInput {
  agentId: string;
  action: string;
  payload?: Record<string, unknown>;
  /** Raw reasoning text. Hashed here and never sent in plaintext to the registry. */
  reasoning: string;
  prevHash: string;
}

export interface SignedActionSubmission {
  action: string;
  payload: Record<string, unknown>;
  reasoningHash: string;
  signature: string;
  timestamp: number;
}

/** Produces exactly the body the registry's POST /agents/:id/actions expects,
 *  signed with the given private key. */
export async function prepareSignedAction(
  privateKey: CryptoKey,
  input: PrepareActionInput
): Promise<SignedActionSubmission> {
  const timestamp = Date.now();
  const payload = input.payload ?? {};
  const reasoningHash = await sha256Hex(input.reasoning);
  const canonical = canonicalEntryString({
    agentId: input.agentId,
    action: input.action,
    payload,
    reasoningHash,
    timestamp,
    prevHash: input.prevHash,
  });
  const entryHash = await sha256Hex(canonical);
  const signature = await signMessage(privateKey, entryHash);
  return { action: input.action, payload, reasoningHash, signature, timestamp };
}
