import assert from "node:assert";
import { spawn, ChildProcess } from "node:child_process";
import path from "node:path";
import { createHash } from "node:crypto";

import { generateIdentity, signMessage, sha256Hex } from "../src/shared/crypto-client";
import { prepareSignedAction, nextPrevHash } from "../src/shared/action-signer";
import { RegistryClient } from "../src/shared/registry-client";

const PORT = 4091;
const BASE_URL = `http://localhost:${PORT}`;
const REGISTRY_DIR = path.resolve(__dirname, "../../registry");

function run(name: string, fn: () => Promise<void>) {
  return fn()
    .then(() => console.log(`  ok  - ${name}`))
    .catch((err) => {
      console.error(`FAIL - ${name}`);
      throw err;
    });
}

async function waitForServer(url: string, timeoutMs = 8000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/agents`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Registry server did not become ready within ${timeoutMs}ms`);
}

async function main() {
  console.log("shared.test.ts (extension <-> live registry integration)\n");

  console.log(`Starting registry server on port ${PORT}...`);
  const server: ChildProcess = spawn("npx", ["ts-node", "src/server.ts"], {
    cwd: REGISTRY_DIR,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });

  let serverOutput = "";
  server.stdout?.on("data", (d) => (serverOutput += d.toString()));
  server.stderr?.on("data", (d) => (serverOutput += d.toString()));

  try {
    await waitForServer(BASE_URL);
    console.log("Registry is up.\n");

    const client = new RegistryClient(BASE_URL);

    await run("sha256Hex matches Node's own crypto.createHash('sha256') independently", async () => {
      const sample = "The quick brown fox jumps over the lazy dog";
      const expected = createHash("sha256").update(sample, "utf8").digest("hex");
      const actual = await sha256Hex(sample);
      assert.strictEqual(actual, expected);
    });

    const identity = await generateIdentity();

    await run("generateIdentity produces a usable SPKI PEM public key", async () => {
      assert.ok(identity.publicKeyPem.startsWith("-----BEGIN PUBLIC KEY-----"));
      assert.ok(identity.privateKeyPkcs8B64.length > 0);
    });

    let agentId = "";
    await run("registerAgent succeeds and returns a stored agent", async () => {
      const agent = await client.registerAgent({
        name: "ExtensionTestAgent",
        owner: "test-suite",
        publicKeyPem: identity.publicKeyPem,
        authorizedLimit: 50,
      });
      assert.ok(agent.id);
      assert.strictEqual(agent.name, "ExtensionTestAgent");
      agentId = agent.id;
    });

    await run("a brand-new agent has an empty, valid chain", async () => {
      const result = (await client.getChain(agentId)) as { chain: unknown[]; audit: { valid: boolean } };
      assert.strictEqual(result.chain.length, 0);
      assert.strictEqual(result.audit.valid, true);
    });

    let firstEntryHash = "";
    await run("prepareSignedAction + submitAction: first action is accepted", async () => {
      const chainResult = (await client.getChain(agentId)) as { chain: Array<{ entryHash: string }> };
      const prevHash = nextPrevHash(chainResult.chain);
      assert.strictEqual(prevHash, "genesis");

      const signed = await prepareSignedAction(identity.privateKey, {
        agentId,
        action: "search",
        payload: { query: "flights NYC->SFO" },
        reasoning: "User asked for the cheapest weekday flight under $300",
        prevHash,
      });

      const result = (await client.submitAction(agentId, signed)) as { entry: { entryHash: string; prevHash: string } };
      assert.strictEqual(result.entry.prevHash, "genesis");
      firstEntryHash = result.entry.entryHash;
      assert.ok(firstEntryHash.length === 64);
    });

    await run("chain now has 1 valid entry", async () => {
      const result = (await client.getChain(agentId)) as { chain: unknown[]; audit: { valid: boolean; length: number } };
      assert.strictEqual(result.chain.length, 1);
      assert.strictEqual(result.audit.valid, true);
      assert.strictEqual(result.audit.length, 1);
    });

    await run("second action correctly chains onto the first via prevHash", async () => {
      const chainResult = (await client.getChain(agentId)) as { chain: Array<{ entryHash: string }> };
      const prevHash = nextPrevHash(chainResult.chain);
      assert.strictEqual(prevHash, firstEntryHash);

      const signed = await prepareSignedAction(identity.privateKey, {
        agentId,
        action: "purchase",
        payload: { flightId: "AA123", price: 214 },
        reasoning: "Price is within the user's stated $300 budget",
        prevHash,
      });

      const result = (await client.submitAction(agentId, signed)) as { entry: { prevHash: string } };
      assert.strictEqual(result.entry.prevHash, firstEntryHash);

      const after = (await client.getChain(agentId)) as { chain: unknown[]; audit: { valid: boolean; length: number } };
      assert.strictEqual(after.chain.length, 2);
      assert.strictEqual(after.audit.valid, true);
      assert.strictEqual(after.audit.length, 2);
    });

    await run("submitting with a stale/wrong prevHash is rejected by the registry", async () => {
      const signed = await prepareSignedAction(identity.privateKey, {
        agentId,
        action: "purchase",
        payload: { flightId: "ZZ999", price: 9999 },
        reasoning: "attempting to rewrite history",
        prevHash: "genesis", // stale on purpose -- real chain is already 2 entries deep
      });
      let threw = false;
      try {
        await client.submitAction(agentId, signed);
      } catch {
        threw = true;
      }
      assert.strictEqual(threw, true, "expected submitAction to reject a stale prevHash");
    });

    await run("POST /verify: correctly signed message is verified and within authorization", async () => {
      const message = "authorize purchase of flight AA123";
      const signature = await signMessage(identity.privateKey, message);
      const result = (await client.verify({ agentId, message, signature, requestedAmount: 20 })) as {
        outcome: string;
        withinAuthorization: boolean | null;
      };
      assert.strictEqual(result.outcome, "verified");
      assert.strictEqual(result.withinAuthorization, true);
    });

    await run("POST /verify: requested amount over the authorized limit is flagged", async () => {
      const message = "authorize a large purchase";
      const signature = await signMessage(identity.privateKey, message);
      const result = (await client.verify({ agentId, message, signature, requestedAmount: 500 })) as {
        outcome: string;
        withinAuthorization: boolean | null;
      };
      assert.strictEqual(result.outcome, "verified");
      assert.strictEqual(result.withinAuthorization, false);
    });

    await run("POST /verify: a forged signature from a different key is flagged as spoof_attempt", async () => {
      const attacker = await generateIdentity();
      const message = "unauthorized action";
      const forgedSignature = await signMessage(attacker.privateKey, message);
      const result = (await client.verify({ agentId, message, signature: forgedSignature })) as { outcome: string };
      assert.strictEqual(result.outcome, "spoof_attempt");
    });

    console.log("\nAll tests passed.");
  } catch (err) {
    console.error("\n--- registry server output (for debugging) ---\n" + serverOutput);
    throw err;
  } finally {
    try {
      if (server.pid) process.kill(-server.pid, "SIGKILL");
    } catch {
      server.kill("SIGKILL");
    }
  }
}

main()
  .then(() => {
    process.exitCode = 0;
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
    process.exit(1);
  });
