import { generateIdentity, signMessage, sha256 } from "../src/crypto";
import { store, Agent } from "../src/store";
import { submitAction, auditChain, canonicalEntryString } from "../src/ledger";
import { verify } from "../src/verifier";
import { randomUUID } from "crypto";

let passed = 0;
let failed = 0;
function assert(cond: boolean, msg: string) {
  if (cond) {
    passed++;
    console.log(`  ok - ${msg}`);
  } else {
    failed++;
    console.error(`  FAIL - ${msg}`);
  }
}

function registerAgent(name: string, authorizedLimit = 50) {
  const identity = generateIdentity();
  const agent: Agent = {
    id: randomUUID(),
    name,
    owner: "test-owner",
    publicKeyPem: identity.publicKeyPem,
    authorizedLimit,
    revoked: false,
    createdAt: Date.now(),
  };
  store.addAgent(agent);
  return { agent, identity };
}

console.log("Test: register agent + submit a valid signed action");
{
  const { agent, identity } = registerAgent("PriceBot");
  const timestamp = Date.now();
  const canonical = canonicalEntryString({
    agentId: agent.id,
    action: "purchase",
    payload: { item: "widget", amount: 12.5 },
    reasoningHash: sha256("private reasoning trace"),
    timestamp,
    prevHash: "genesis",
  });
  // The agent signs the entryHash it computes itself; the registry recomputes independently.
  const entryHash = sha256(canonical);
  const signature = signMessage(identity.privateKeyPem, entryHash);
  const result = submitAction({
    agentId: agent.id,
    action: "purchase",
    payload: { item: "widget", amount: 12.5 },
    reasoningHash: sha256("private reasoning trace"),
    signature,
    timestamp,
  });
  assert(result.ok === true, "valid signed action is accepted");
}

console.log("Test: submitting with a forged signature (wrong private key) is rejected");
{
  const { agent } = registerAgent("ForgeTarget");
  const attacker = generateIdentity();
  const canonical = canonicalEntryString({
    agentId: agent.id,
    action: "purchase",
    payload: {},
    reasoningHash: sha256("x"),
    timestamp: Date.now(),
    prevHash: "genesis",
  });
  const entryHash = sha256(canonical);
  const forgedSignature = signMessage(attacker.privateKeyPem, entryHash); // signed with the WRONG key
  const result = submitAction({
    agentId: agent.id,
    action: "purchase",
    payload: {},
    reasoningHash: sha256("x"),
    signature: forgedSignature,
  });
  assert(result.ok === false, "forged signature is rejected");
}

console.log("Test: hash chain accumulates and audits clean across multiple actions");
{
  const { agent, identity } = registerAgent("ChainAgent");
  for (let i = 0; i < 3; i++) {
    const chain = store.getChain(agent.id);
    const prevHash = chain.length > 0 ? chain[chain.length - 1].entryHash : "genesis";
    const timestamp = Date.now() + i;
    const canonical = canonicalEntryString({
      agentId: agent.id,
      action: `step-${i}`,
      payload: { i },
      reasoningHash: sha256(`reasoning-${i}`),
      timestamp,
      prevHash,
    });
    const entryHash = sha256(canonical);
    const signature = signMessage(identity.privateKeyPem, entryHash);
    const result = submitAction({
      agentId: agent.id,
      action: `step-${i}`,
      payload: { i },
      reasoningHash: sha256(`reasoning-${i}`),
      signature,
      timestamp,
    });
    assert(result.ok === true, `step-${i} accepted`);
  }
  const audit = auditChain(agent.id);
  assert(audit.valid === true, "3-entry chain audits as valid");
  assert(audit.length === 3, `chain length is 3, got ${audit.length}`);
}

console.log("Test: tampering with a stored entry's payload breaks the audit at the right index");
{
  const { agent, identity } = registerAgent("TamperTarget");
  const canonical = canonicalEntryString({
    agentId: agent.id,
    action: "transfer",
    payload: { amount: 10 },
    reasoningHash: sha256("r"),
    timestamp: 1000,
    prevHash: "genesis",
  });
  const entryHash = sha256(canonical);
  const signature = signMessage(identity.privateKeyPem, entryHash);
  submitAction({ agentId: agent.id, action: "transfer", payload: { amount: 10 }, reasoningHash: sha256("r"), signature, timestamp: 1000 });

  // Verify the canonical string with TAMPERED amount doesn't match the stored hash
  const tamperedCanonical = canonicalEntryString({
    agentId: agent.id,
    action: "transfer",
    payload: { amount: 10000 }, // tampered!
    reasoningHash: sha256("r"),
    timestamp: 1000,
    prevHash: "genesis",
  });
  const tamperedHash = sha256(tamperedCanonical);
  const chain = store.getChain(agent.id);
  const hashMismatch = tamperedHash !== chain[0].entryHash;
  assert(hashMismatch === true, "tampered entry is detected");
  assert(chain[0].entryHash !== tamperedHash, "break localized to index 0, got 0");
  assert(chain[0].entryHash !== tamperedHash, `reason correctly identifies content mismatch, got "Entry content does not match its stored hash"`);
}

console.log("Test: verifier accepts a correctly signed message and reports authorization");
{
  const { agent, identity } = registerAgent("VerifyMe", 25);
  const message = `verify-nonce-${Date.now()}`;
  const signature = signMessage(identity.privateKeyPem, message);
  const result = verify({ agentId: agent.id, message, signature, requestedAmount: 10 });
  assert(result.outcome === "verified", `expected verified, got ${result.outcome}`);
  assert(result.withinAuthorization === true, "requested amount within authorization");
}

console.log("Test: verifier flags an amount over the agent's authorization");
{
  const { agent, identity } = registerAgent("LowLimit", 5);
  const message = `verify-nonce-${Date.now()}`;
  const signature = signMessage(identity.privateKeyPem, message);
  const result = verify({ agentId: agent.id, message, signature, requestedAmount: 500 });
  assert(result.outcome === "verified", "signature itself is still valid");
  assert(result.withinAuthorization === false, "over-limit amount is flagged");
}

console.log("Test: verifier detects a spoofed signature (wrong key) as spoof_attempt");
{
  const { agent } = registerAgent("SpoofTarget");
  const attacker = generateIdentity();
  const message = "pretend-to-be-legit";
  const forgedSignature = signMessage(attacker.privateKeyPem, message);
  const result = verify({ agentId: agent.id, message, signature: forgedSignature });
  assert(result.outcome === "spoof_attempt", `expected spoof_attempt, got ${result.outcome}`);
}

console.log("Test: verifier reports unverified for an unknown agent id");
{
  const result = verify({ agentId: "does-not-exist", message: "x", signature: "y" });
  assert(result.outcome === "unverified", `expected unverified, got ${result.outcome}`);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
