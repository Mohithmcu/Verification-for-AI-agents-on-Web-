import { randomUUID } from "crypto";
import { verifySignature } from "./crypto";
import { store } from "./store";

export interface VerifyRequest {
  agentId: string;
  message: string;
  signature: string;
  requestedAmount?: number;
}

export interface VerifyResponse {
  outcome: "verified" | "unverified" | "spoof_attempt" | "revoked";
  agentId: string | null;
  agentName: string | null;
  owner: string | null;
  authorizedLimit: number | null;
  withinAuthorization: boolean | null;
  message: string;
}

export function verify(request: VerifyRequest): VerifyResponse {
  const agent = store.getAgent(request.agentId);

  if (!agent) {
    const response: VerifyResponse = {
      outcome: "unverified", agentId: null, agentName: null, owner: null,
      authorizedLimit: null, withinAuthorization: null,
      message: `No agent registered with id "${request.agentId}"`,
    };
    store.recordVerification({ id: randomUUID(), agentId: null, outcome: "unverified", message: response.message, timestamp: Date.now() });
    return response;
  }

  // Check revocation first
  if (agent.revoked) {
    const response: VerifyResponse = {
      outcome: "revoked", agentId: agent.id, agentName: agent.name, owner: agent.owner,
      authorizedLimit: agent.authorizedLimit, withinAuthorization: null,
      message: `Agent "${agent.name}" has been revoked and should not be trusted`,
    };
    store.recordVerification({ id: randomUUID(), agentId: agent.id, outcome: "unverified", message: response.message, timestamp: Date.now() });
    return response;
  }

  const valid = verifySignature(agent.publicKeyPem, request.message, request.signature);
  if (!valid) {
    const response: VerifyResponse = {
      outcome: "spoof_attempt", agentId: agent.id, agentName: agent.name, owner: agent.owner,
      authorizedLimit: agent.authorizedLimit, withinAuthorization: null,
      message: `Signature does not match agent "${agent.name}"'s registered public key — treat as spoofed`,
    };
    store.recordVerification({ id: randomUUID(), agentId: agent.id, outcome: "spoof_attempt", message: response.message, timestamp: Date.now() });
    return response;
  }

  const withinAuthorization = request.requestedAmount === undefined ? null : request.requestedAmount <= agent.authorizedLimit;
  const response: VerifyResponse = {
    outcome: "verified", agentId: agent.id, agentName: agent.name, owner: agent.owner,
    authorizedLimit: agent.authorizedLimit, withinAuthorization,
    message: withinAuthorization === false
      ? `Verified agent "${agent.name}" but requested amount exceeds $${agent.authorizedLimit} authorization`
      : `Verified agent "${agent.name}", acting for ${agent.owner}, authorized up to $${agent.authorizedLimit}`,
  };
  store.recordVerification({ id: randomUUID(), agentId: agent.id, outcome: "verified", message: response.message, timestamp: Date.now() });
  return response;
}
