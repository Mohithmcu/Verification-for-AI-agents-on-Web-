/**
 * Thin fetch wrapper around the registry's HTTP API. Deliberately has no
 * chrome.* dependency so it can be exercised directly against a running
 * `packages/registry` server from Node during development/testing.
 */

export interface RegisteredAgent {
  id: string;
  name: string;
  owner: string;
  publicKeyPem: string;
  authorizedLimit: number;
  createdAt: number;
}

export interface RegisterAgentInput {
  name: string;
  owner: string;
  publicKeyPem: string;
  authorizedLimit: number;
}

export interface SubmitActionInput {
  action: string;
  payload?: Record<string, unknown>;
  reasoningHash: string;
  signature: string;
  timestamp?: number;
}

export interface VerifyInput {
  agentId: string;
  message: string;
  signature: string;
  requestedAmount?: number;
}

export class RegistryClient {
  constructor(private readonly baseUrl: string) {}

  private url(path: string): string {
    return `${this.baseUrl.replace(/\/$/, "")}${path}`;
  }

  async registerAgent(input: RegisterAgentInput): Promise<RegisteredAgent> {
    const res = await fetch(this.url("/api/agents/register"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`registerAgent failed: ${res.status} ${await res.text()}`);
    const data = (await res.json()) as { agent: RegisteredAgent };
    return data.agent;
  }

  async submitAction(agentId: string, input: SubmitActionInput): Promise<unknown> {
    const res = await fetch(this.url(`/api/agents/${encodeURIComponent(agentId)}/actions`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`submitAction failed: ${res.status} ${await res.text()}`);
    return res.json();
  }

  async getChain(agentId: string): Promise<unknown> {
    const res = await fetch(this.url(`/api/agents/${encodeURIComponent(agentId)}/chain`));
    if (!res.ok) throw new Error(`getChain failed: ${res.status} ${await res.text()}`);
    return res.json();
  }

  async verify(input: VerifyInput): Promise<unknown> {
    const res = await fetch(this.url("/api/verify"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`verify failed: ${res.status} ${await res.text()}`);
    return res.json();
  }

  async listAgents(): Promise<RegisteredAgent[]> {
    const res = await fetch(this.url("/api/agents"));
    if (!res.ok) throw new Error(`listAgents failed: ${res.status} ${await res.text()}`);
    const data = (await res.json()) as { agents: RegisteredAgent[] };
    return data.agents;
  }
}
