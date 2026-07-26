import { db } from "./db";

export interface Agent {
  id: string;
  name: string;
  owner: string;
  publicKeyPem: string;
  authorizedLimit: number;
  revoked: boolean;
  revokedAt?: number;
  createdAt: number;
}

export interface ActionLogEntry {
  id: string;
  agentId: string;
  action: string;
  payload: Record<string, unknown>;
  reasoningHash: string;
  timestamp: number;
  prevHash: string;
  entryHash: string;
  signature: string;
}

export interface VerificationEvent {
  id: string;
  agentId: string | null;
  outcome: "verified" | "unverified" | "spoof_attempt";
  message: string;
  timestamp: number;
}

export interface ApiKey {
  id: string;
  keyHash: string;
  label: string;
  owner: string;
  createdAt: number;
  lastUsed?: number;
  revoked: boolean;
}

export interface Webhook {
  id: string;
  agentId?: string;
  url: string;
  secret: string;
  events: string[];
  createdAt: number;
  active: boolean;
}

export interface FederationPeer {
  id: string;
  name: string;
  url: string;
  publicKey?: string;
  createdAt: number;
  lastSeen?: number;
}

// ─── Agents ──────────────────────────────────────────────────────────────────

function rowToAgent(row: any): Agent {
  return {
    id: row.id,
    name: row.name,
    owner: row.owner,
    publicKeyPem: row.public_key_pem,
    authorizedLimit: row.authorized_limit,
    revoked: row.revoked === 1,
    revokedAt: row.revoked_at ?? undefined,
    createdAt: row.created_at,
  };
}

export const store = {
  // ── Agents ────────────────────────────────────────────────────────────────
  addAgent(agent: Agent) {
    db.prepare(`
      INSERT INTO agents (id, name, owner, public_key_pem, authorized_limit, revoked, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?)
    `).run(agent.id, agent.name, agent.owner, agent.publicKeyPem, agent.authorizedLimit, agent.createdAt);
  },

  getAgent(id: string): Agent | undefined {
    const row = db.prepare("SELECT * FROM agents WHERE id = ?").get(id) as any;
    return row ? rowToAgent(row) : undefined;
  },

  listAgents(): Agent[] {
    return (db.prepare("SELECT * FROM agents ORDER BY created_at DESC").all() as any[]).map(rowToAgent);
  },

  revokeAgent(id: string): boolean {
    const result = db.prepare("UPDATE agents SET revoked = 1, revoked_at = ? WHERE id = ? AND revoked = 0")
      .run(Date.now(), id);
    return result.changes > 0;
  },

  rotateAgentKey(id: string, newPublicKeyPem: string): boolean {
    const result = db.prepare("UPDATE agents SET public_key_pem = ? WHERE id = ? AND revoked = 0")
      .run(newPublicKeyPem, id);
    return result.changes > 0;
  },

  // ── Action Logs ───────────────────────────────────────────────────────────
  appendAction(entry: ActionLogEntry) {
    db.prepare(`
      INSERT INTO action_logs (id, agent_id, action, payload, reasoning_hash, timestamp, prev_hash, entry_hash, signature)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      entry.id, entry.agentId, entry.action,
      JSON.stringify(entry.payload), entry.reasoningHash,
      entry.timestamp, entry.prevHash, entry.entryHash, entry.signature
    );
  },

  getChain(agentId: string): ActionLogEntry[] {
    const rows = db.prepare("SELECT * FROM action_logs WHERE agent_id = ? ORDER BY timestamp ASC").all(agentId) as any[];
    return rows.map(r => ({
      id: r.id, agentId: r.agent_id, action: r.action,
      payload: JSON.parse(r.payload), reasoningHash: r.reasoning_hash,
      timestamp: r.timestamp, prevHash: r.prev_hash,
      entryHash: r.entry_hash, signature: r.signature,
    }));
  },

  // ── Verification Events ───────────────────────────────────────────────────
  recordVerification(event: VerificationEvent) {
    db.prepare(`
      INSERT INTO verification_events (id, agent_id, outcome, message, timestamp)
      VALUES (?, ?, ?, ?, ?)
    `).run(event.id, event.agentId ?? null, event.outcome, event.message, event.timestamp);
  },

  listVerifications(limit = 25): VerificationEvent[] {
    return (db.prepare("SELECT * FROM verification_events ORDER BY timestamp DESC LIMIT ?").all(limit) as any[])
      .map(r => ({ id: r.id, agentId: r.agent_id, outcome: r.outcome, message: r.message, timestamp: r.timestamp }));
  },

  // ── API Keys ──────────────────────────────────────────────────────────────
  addApiKey(key: ApiKey) {
    db.prepare(`
      INSERT INTO api_keys (id, key_hash, label, owner, created_at, revoked)
      VALUES (?, ?, ?, ?, ?, 0)
    `).run(key.id, key.keyHash, key.label, key.owner, key.createdAt);
  },

  getApiKeyByHash(hash: string): ApiKey | undefined {
    const row = db.prepare("SELECT * FROM api_keys WHERE key_hash = ? AND revoked = 0").get(hash) as any;
    if (!row) return undefined;
    db.prepare("UPDATE api_keys SET last_used = ? WHERE id = ?").run(Date.now(), row.id);
    return { id: row.id, keyHash: row.key_hash, label: row.label, owner: row.owner, createdAt: row.created_at, revoked: false };
  },

  listApiKeys(): ApiKey[] {
    return (db.prepare("SELECT * FROM api_keys ORDER BY created_at DESC").all() as any[]).map(r => ({
      id: r.id, keyHash: r.key_hash, label: r.label, owner: r.owner,
      createdAt: r.created_at, lastUsed: r.last_used ?? undefined, revoked: r.revoked === 1,
    }));
  },

  revokeApiKey(id: string): boolean {
    return db.prepare("UPDATE api_keys SET revoked = 1 WHERE id = ?").run(id).changes > 0;
  },

  // ── Webhooks ──────────────────────────────────────────────────────────────
  addWebhook(w: Webhook) {
    db.prepare(`
      INSERT INTO webhooks (id, agent_id, url, secret, events, created_at, active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `).run(w.id, w.agentId ?? null, w.url, w.secret, JSON.stringify(w.events), w.createdAt);
  },

  listWebhooks(agentId?: string): Webhook[] {
    const rows = agentId
      ? db.prepare("SELECT * FROM webhooks WHERE (agent_id = ? OR agent_id IS NULL) AND active = 1").all(agentId) as any[]
      : db.prepare("SELECT * FROM webhooks WHERE active = 1").all() as any[];
    return rows.map(r => ({ id: r.id, agentId: r.agent_id ?? undefined, url: r.url, secret: r.secret, events: JSON.parse(r.events), createdAt: r.created_at, active: true }));
  },

  deleteWebhook(id: string): boolean {
    return db.prepare("UPDATE webhooks SET active = 0 WHERE id = ?").run(id).changes > 0;
  },

  // ── Federation Peers ──────────────────────────────────────────────────────
  addPeer(peer: FederationPeer) {
    db.prepare(`
      INSERT OR REPLACE INTO federation_peers (id, name, url, public_key, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(peer.id, peer.name, peer.url, peer.publicKey ?? null, peer.createdAt);
  },

  listPeers(): FederationPeer[] {
    return (db.prepare("SELECT * FROM federation_peers ORDER BY created_at DESC").all() as any[]).map(r => ({
      id: r.id, name: r.name, url: r.url, publicKey: r.public_key ?? undefined,
      createdAt: r.created_at, lastSeen: r.last_seen ?? undefined,
    }));
  },

  updatePeerLastSeen(id: string) {
    db.prepare("UPDATE federation_peers SET last_seen = ? WHERE id = ?").run(Date.now(), id);
  },

  // ── Stats ─────────────────────────────────────────────────────────────────
  stats() {
    const agentCount = (db.prepare("SELECT COUNT(*) as c FROM agents").get() as any).c;
    const totalActions = (db.prepare("SELECT COUNT(*) as c FROM action_logs").get() as any).c;
    const spoofAttempts = (db.prepare("SELECT COUNT(*) as c FROM verification_events WHERE outcome = 'spoof_attempt'").get() as any).c;

    const leaderboard = (db.prepare(`
      SELECT a.*, COUNT(al.id) as action_count
      FROM agents a
      LEFT JOIN action_logs al ON a.id = al.agent_id
      GROUP BY a.id
      ORDER BY action_count DESC
    `).all() as any[]).map(r => ({ agent: rowToAgent(r), actionCount: r.action_count }));

    return { agentCount, totalActions, spoofAttempts, leaderboard };
  },
};
