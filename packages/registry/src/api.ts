import express, { Router } from "express";
import { randomUUID } from "crypto";
import { randomBytes } from "crypto";
import { generateIdentity, signMessage } from "./crypto";
import { store } from "./store";
import { submitAction, auditChain } from "./ledger";
import { verify } from "./verifier";
import { generateApiKey, hashApiKey, requireApiKey, requireApiKeyInProd } from "./apiKeys";
import { dispatchWebhook } from "./webhooks";

export function buildApiRouter(): Router {
  const router = Router();
  router.use(express.json());

  // ── Agents ───────────────────────────────────────────────────────────────

  /** Register an agent. Agent generates its own keypair, sends only the public key. */
  router.post("/agents/register", (req, res) => {
    const { name, owner, publicKeyPem, authorizedLimit } = req.body ?? {};
    if (!name || !owner || !publicKeyPem || typeof authorizedLimit !== "number") {
      return res.status(400).json({ error: "name, owner, publicKeyPem, authorizedLimit are required" });
    }
    const agent = {
      id: randomUUID(),
      name,
      owner,
      publicKeyPem,
      authorizedLimit,
      revoked: false,
      createdAt: Date.now(),
    };
    store.addAgent(agent);
    dispatchWebhook(agent.id, "agent.registered", { name, owner });
    res.status(201).json({ agent });
  });

  /** List all agents */
  router.get("/agents", (_req, res) => {
    res.json({ agents: store.listAgents() });
  });

  /** Get a single agent */
  router.get("/agents/:id", (req, res) => {
    const agent = store.getAgent(req.params.id);
    if (!agent) return res.status(404).json({ error: "Agent not found" });
    res.json({ agent });
  });

  /** Get an agent's full action chain */
  router.get("/agents/:id/chain", (req, res) => {
    const chain = store.getChain(req.params.id);
    const audit = auditChain(req.params.id);
    res.json({ chain, audit });
  });

  /** Submit a signed action */
  router.post("/agents/:id/actions", async (req, res) => {
    const { action, payload, reasoningHash, signature, timestamp } = req.body ?? {};
    if (!action || !reasoningHash || !signature) {
      return res.status(400).json({ error: "action, reasoningHash, signature are required" });
    }
    const result = submitAction({
      agentId: req.params.id,
      action,
      payload: payload ?? {},
      reasoningHash,
      signature,
      timestamp,
    });
    if (!result.ok) return res.status(400).json({ error: result.error });
    dispatchWebhook(req.params.id, "action.submitted", { action, entryHash: result.entry.entryHash });
    res.status(201).json({ entry: result.entry });
  });

  /** Revoke an agent's identity (marks as compromised) */
  router.post("/agents/:id/revoke", requireApiKeyInProd, (req, res) => {
    const ok = store.revokeAgent(req.params.id);
    if (!ok) return res.status(404).json({ error: "Agent not found or already revoked" });
    dispatchWebhook(req.params.id, "agent.revoked", {});
    res.json({ ok: true, message: "Agent identity revoked" });
  });

  /** Rotate an agent's public key */
  router.post("/agents/:id/rotate", requireApiKeyInProd, (req, res) => {
    const { newPublicKeyPem } = req.body ?? {};
    if (!newPublicKeyPem) return res.status(400).json({ error: "newPublicKeyPem is required" });
    const ok = store.rotateAgentKey(req.params.id, newPublicKeyPem);
    if (!ok) return res.status(404).json({ error: "Agent not found or revoked" });
    dispatchWebhook(req.params.id, "agent.key_rotated", {});
    res.json({ ok: true, message: "Public key rotated successfully" });
  });

  // ── Verifier ─────────────────────────────────────────────────────────────

  /** The core trust check any third-party site calls */
  router.post("/verify", (req, res) => {
    const { agentId, message, signature, requestedAmount } = req.body ?? {};
    if (!agentId || !message || !signature) {
      return res.status(400).json({ error: "agentId, message, signature are required" });
    }
    const result = verify({ agentId, message, signature, requestedAmount });
    res.json(result);
  });

  // ── API Keys ──────────────────────────────────────────────────────────────

  /** Create a new API key (admin only) */
  router.post("/api-keys", requireApiKey, (req, res) => {
    const { label, owner } = req.body ?? {};
    if (!label || !owner) return res.status(400).json({ error: "label and owner are required" });
    const { raw, hash } = generateApiKey();
    const key = { id: randomUUID(), keyHash: hash, label, owner, createdAt: Date.now(), revoked: false };
    store.addApiKey(key);
    res.status(201).json({ id: key.id, label, owner, key: raw, note: "Save this key — it will not be shown again." });
  });

  /** List all API keys (hashes only, not raw) */
  router.get("/api-keys", requireApiKey, (_req, res) => {
    const keys = store.listApiKeys().map(k => ({ ...k, keyHash: undefined }));
    res.json({ keys });
  });

  /** Revoke an API key */
  router.delete("/api-keys/:id", requireApiKey, (req, res) => {
    const ok = store.revokeApiKey(req.params.id);
    if (!ok) return res.status(404).json({ error: "API key not found" });
    res.json({ ok: true });
  });

  // ── Webhooks ──────────────────────────────────────────────────────────────

  /** Register a webhook endpoint */
  router.post("/webhooks", (req, res) => {
    const { agentId, url, events } = req.body ?? {};
    if (!url || !Array.isArray(events) || events.length === 0) {
      return res.status(400).json({ error: "url and events[] are required" });
    }
    const secret = randomBytes(32).toString("hex");
    const hook = {
      id: randomUUID(),
      agentId: agentId ?? undefined,
      url,
      secret,
      events,
      createdAt: Date.now(),
      active: true,
    };
    store.addWebhook(hook);
    res.status(201).json({ id: hook.id, secret, note: "Use the secret to verify X-Attestation-Signature on incoming requests." });
  });

  /** List webhooks */
  router.get("/webhooks", (req, res) => {
    const hooks = store.listWebhooks(req.query.agentId as string | undefined)
      .map(h => ({ ...h, secret: undefined })); // don't expose secret
    res.json({ hooks });
  });

  /** Delete a webhook */
  router.delete("/webhooks/:id", (req, res) => {
    const ok = store.deleteWebhook(req.params.id);
    if (!ok) return res.status(404).json({ error: "Webhook not found" });
    res.json({ ok: true });
  });

  // ── Federation ────────────────────────────────────────────────────────────

  /** Register a peer registry */
  router.post("/federation/peers", requireApiKeyInProd, (req, res) => {
    const { name, url, publicKey } = req.body ?? {};
    if (!name || !url) return res.status(400).json({ error: "name and url are required" });
    const peer = { id: randomUUID(), name, url, publicKey, createdAt: Date.now() };
    store.addPeer(peer);
    res.status(201).json({ peer });
  });

  /** List known peer registries */
  router.get("/federation/peers", (_req, res) => {
    res.json({ peers: store.listPeers() });
  });

  /**
   * Cross-registry verification: ask a peer registry to verify an agent.
   * Enables trust across multiple registries without centralization.
   */
  router.post("/federation/verify", async (req, res) => {
    const { registryUrl, agentId, message, signature, requestedAmount } = req.body ?? {};
    if (!registryUrl || !agentId || !message || !signature) {
      return res.status(400).json({ error: "registryUrl, agentId, message, signature are required" });
    }
    try {
      const response = await fetch(`${registryUrl}/api/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId, message, signature, requestedAmount }),
      });
      const result = await response.json();
      // Update peer last-seen
      const peers = store.listPeers();
      const peer = peers.find(p => p.url === registryUrl);
      if (peer) store.updatePeerLastSeen(peer.id);
      res.json({ ...result, verifiedBy: registryUrl });
    } catch (err) {
      res.status(502).json({ error: `Could not reach peer registry: ${(err as Error).message}` });
    }
  });

  // ── Stats ─────────────────────────────────────────────────────────────────

  router.get("/stats", (_req, res) => {
    res.json({ ...store.stats(), recentVerifications: store.listVerifications(25) });
  });

  // ── Demo helpers (dev only) ────────────────────────────────────────────────

  router.post("/demo/mint-agent", (req, res) => {
    if (process.env.NODE_ENV === "production") {
      return res.status(403).json({ error: "Demo endpoints disabled in production" });
    }
    const { name, owner, authorizedLimit } = req.body ?? {};
    const identity = generateIdentity();
    const agent = {
      id: randomUUID(),
      name: name || "Unnamed Agent",
      owner: owner || "unknown",
      publicKeyPem: identity.publicKeyPem,
      authorizedLimit: typeof authorizedLimit === "number" ? authorizedLimit : 50,
      revoked: false,
      createdAt: Date.now(),
    };
    store.addAgent(agent);
    res.status(201).json({ agent, privateKeyPem: identity.privateKeyPem });
  });

  router.post("/demo/sign", (req, res) => {
    if (process.env.NODE_ENV === "production") {
      return res.status(403).json({ error: "Demo endpoints disabled in production" });
    }
    const { privateKeyPem, message } = req.body ?? {};
    if (!privateKeyPem || !message) return res.status(400).json({ error: "privateKeyPem, message required" });
    res.json({ signature: signMessage(privateKeyPem, message) });
  });

  return router;
}
