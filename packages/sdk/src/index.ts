/**
 * @agent-attestation/sdk
 *
 * Drop-in client for any AI agent (Node.js or browser) to:
 *  1. Generate a persistent Ed25519 identity
 *  2. Register with an Agent Attestation registry
 *  3. Sign and submit actions to the registry's tamper-proof ledger
 *  4. Ask the registry to verify another agent
 *
 * Usage:
 *   import { AttestationClient } from '@agent-attestation/sdk';
 *   const client = new AttestationClient({ registryUrl: 'https://your-registry.com' });
 *   await client.init();
 *   await client.register({ name: 'MyAgent', owner: 'alice@example.com', authorizedLimit: 100 });
 *   await client.submitAction({ action: 'purchase', description: 'Bought X', reasoning: 'Because Y' });
 */

// ─── Crypto helpers (Web Crypto API — works in Node 18+ and all modern browsers) ───

async function generateKeyPair(): Promise<{ privateKey: CryptoKey; publicKey: CryptoKey }> {
  return crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]) as Promise<any>;
}

async function exportPrivateKey(key: CryptoKey): Promise<string> {
  const buf = await crypto.subtle.exportKey("pkcs8", key);
  return `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(buf)))}\n-----END PRIVATE KEY-----`;
}

async function exportPublicKey(key: CryptoKey): Promise<string> {
  const buf = await crypto.subtle.exportKey("spki", key);
  return `-----BEGIN PUBLIC KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(buf)))}\n-----END PUBLIC KEY-----`;
}

async function importPrivateKey(pem: string): Promise<CryptoKey> {
  const b64 = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const buf = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", buf, { name: "Ed25519" }, false, ["sign"]);
}

async function sha256Hex(data: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
}

async function signData(privateKey: CryptoKey, data: string): Promise<string> {
  const buf = await crypto.subtle.sign("Ed25519", privateKey, new TextEncoder().encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(buf)));
}

// ─── Types ───────────────────────────────────────────────────────────────────

export interface Identity {
  privateKeyPem: string;
  publicKeyPem: string;
  agentId: string | null;
  registryUrl: string;
}

export interface RegisterOptions {
  name: string;
  owner: string;
  authorizedLimit: number;
}

export interface SubmitActionOptions {
  action: string;
  description: string;
  reasoning: string;
  payload?: Record<string, unknown>;
}

export interface VerifyOptions {
  agentId: string;
  message: string;
  signature: string;
  requestedAmount?: number;
}

export interface AttestationClientOptions {
  registryUrl: string;
  /** Optional: provide a storage adapter. Defaults to in-memory (not persistent). */
  storage?: StorageAdapter;
}

export interface StorageAdapter {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

/** Default in-memory storage — replace with file/DB storage for production agents */
class MemoryStorage implements StorageAdapter {
  private map = new Map<string, string>();
  async get(key: string) { return this.map.get(key) ?? null; }
  async set(key: string, value: string) { this.map.set(key, value); }
}

// ─── Main Client ─────────────────────────────────────────────────────────────

export class AttestationClient {
  private registryUrl: string;
  private storage: StorageAdapter;
  private privateKey: CryptoKey | null = null;
  private identity: Identity | null = null;

  constructor(opts: AttestationClientOptions) {
    this.registryUrl = opts.registryUrl.replace(/\/$/, "");
    this.storage = opts.storage ?? new MemoryStorage();
  }

  /** Initialize: load or generate identity. Call once before anything else. */
  async init(): Promise<Identity> {
    const stored = await this.storage.get("attestation:identity");
    if (stored) {
      this.identity = JSON.parse(stored);
      this.privateKey = await importPrivateKey(this.identity!.privateKeyPem);
      return this.identity!;
    }
    const kp = await generateKeyPair();
    const [privateKeyPem, publicKeyPem] = await Promise.all([
      exportPrivateKey(kp.privateKey),
      exportPublicKey(kp.publicKey),
    ]);
    this.privateKey = kp.privateKey;
    this.identity = { privateKeyPem, publicKeyPem, agentId: null, registryUrl: this.registryUrl };
    await this.storage.set("attestation:identity", JSON.stringify(this.identity));
    return this.identity;
  }

  /** Register this agent with the registry. Returns the assigned agentId. */
  async register(opts: RegisterOptions): Promise<string> {
    this._assertInit();
    const res = await this._post("/api/agents/register", {
      name: opts.name,
      owner: opts.owner,
      publicKeyPem: this.identity!.publicKeyPem,
      authorizedLimit: opts.authorizedLimit,
    });
    this.identity!.agentId = res.agent.id;
    await this.storage.set("attestation:identity", JSON.stringify(this.identity));
    return res.agent.id;
  }

  /** Sign and submit an action to the registry's tamper-proof ledger. */
  async submitAction(opts: SubmitActionOptions): Promise<{ entryHash: string }> {
    this._assertInit();
    if (!this.identity!.agentId) throw new Error("Not registered. Call register() first.");

    const agentId = this.identity!.agentId;

    // Get the chain to find prevHash
    const chainRes = await this._get(`/api/agents/${agentId}/chain`);
    const chain: { entryHash: string }[] = chainRes.chain ?? [];
    const prevHash = chain.length > 0 ? chain[chain.length - 1].entryHash : "genesis";

    // Hash the reasoning (never sent plaintext)
    const reasoningHash = await sha256Hex(opts.reasoning);

    const timestamp = Date.now();
    const payload = { description: opts.description, ...(opts.payload ?? {}) };

    // Canonical entry string (must match server's canonicalEntryString exactly)
    const sortedPayload = Object.keys(payload).sort().reduce((acc, k) => ({ ...acc, [k]: (payload as any)[k] }), {} as any);
    const canonical = JSON.stringify({ agentId, action: opts.action, payload: sortedPayload, reasoningHash, timestamp, prevHash });
    const entryHash = await sha256Hex(canonical);

    // Sign the entryHash
    const signature = await signData(this.privateKey!, entryHash);

    const res = await this._post(`/api/agents/${agentId}/actions`, {
      action: opts.action,
      payload,
      reasoningHash,
      signature,
      timestamp,
    });
    return { entryHash: res.entry.entryHash };
  }

  /** Get this agent's full signed action chain. */
  async getChain(): Promise<{ chain: unknown[]; audit: unknown }> {
    this._assertInit();
    if (!this.identity!.agentId) return { chain: [], audit: null };
    return this._get(`/api/agents/${this.identity!.agentId}/chain`);
  }

  /** Ask the registry to verify another agent's signature. */
  async verify(opts: VerifyOptions): Promise<unknown> {
    return this._post("/api/verify", opts);
  }

  /** Ask a PEER registry to verify an agent (federation). */
  async federatedVerify(opts: VerifyOptions & { peerRegistryUrl: string }): Promise<unknown> {
    return this._post("/api/federation/verify", {
      registryUrl: opts.peerRegistryUrl,
      agentId: opts.agentId,
      message: opts.message,
      signature: opts.signature,
      requestedAmount: opts.requestedAmount,
    });
  }

  /** Get the current identity (agentId, publicKey, registryUrl). */
  getIdentity(): Identity | null { return this.identity; }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private _assertInit() {
    if (!this.identity || !this.privateKey) throw new Error("Not initialized. Call init() first.");
  }

  private async _post(path: string, body: unknown): Promise<any> {
    const res = await fetch(`${this.registryUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(`Registry error: ${err.error ?? res.statusText}`);
    }
    return res.json();
  }

  private async _get(path: string): Promise<any> {
    const res = await fetch(`${this.registryUrl}${path}`);
    if (!res.ok) throw new Error(`Registry error: ${res.statusText}`);
    return res.json();
  }
}

// ─── Convenience factory ─────────────────────────────────────────────────────

export { MemoryStorage };
export default AttestationClient;
