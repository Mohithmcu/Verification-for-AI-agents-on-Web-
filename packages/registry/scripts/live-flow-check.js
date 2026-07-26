// Run with the registry server already up on :4002 (npm run server), then:
//   node scripts/live-flow-check.js
// Walks through: minting an agent, signing, verifying (pass/over-limit/spoofed),
// submitting a signed action, auditing the chain, and reading back stats --
// all as real HTTP calls, not in-process function calls.

const BASE = "http://localhost:4002";

async function main() {
  console.log("=== 1. Mint a demo agent ===");
  const mintRes = await fetch(`${BASE}/api/demo/mint-agent`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "PriceScoutBot", owner: "acme-corp", authorizedLimit: 50 }),
  });
  const mint = await mintRes.json();
  console.log(`Agent registered: ${mint.agent.name} (${mint.agent.id}), authorized up to $${mint.agent.authorizedLimit}`);

  console.log("\n=== 2. Sign a verification message with the demo private key ===");
  const message = "checkout-nonce-abc123";
  const signRes = await fetch(`${BASE}/api/demo/sign`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ privateKeyPem: mint.privateKeyPem, message }),
  });
  const { signature } = await signRes.json();
  console.log(`Signature (base64, truncated): ${signature.slice(0, 24)}...`);

  console.log("\n=== 3. Verify with the CORRECT signature, requesting $20 (within $50 limit) ===");
  const verifyOk = await fetch(`${BASE}/api/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agentId: mint.agent.id, message, signature, requestedAmount: 20 }),
  });
  console.log(JSON.stringify(await verifyOk.json(), null, 2));

  console.log("\n=== 4. Verify with the CORRECT signature, requesting $500 (over the $50 limit) ===");
  const verifyOver = await fetch(`${BASE}/api/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agentId: mint.agent.id, message, signature, requestedAmount: 500 }),
  });
  console.log(JSON.stringify(await verifyOver.json(), null, 2));

  console.log("\n=== 5. Verify with a FORGED signature (wrong key entirely) -- should flag spoof_attempt ===");
  const forgeMintRes = await fetch(`${BASE}/api/demo/mint-agent`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Attacker", owner: "nobody", authorizedLimit: 1 }),
  });
  const forgeMint = await forgeMintRes.json();
  const forgeSignRes = await fetch(`${BASE}/api/demo/sign`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ privateKeyPem: forgeMint.privateKeyPem, message }),
  });
  const { signature: forgedSig } = await forgeSignRes.json();
  const verifySpoof = await fetch(`${BASE}/api/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // Claiming to be PriceScoutBot's agent id, but signing with the attacker's key.
    body: JSON.stringify({ agentId: mint.agent.id, message, signature: forgedSig }),
  });
  console.log(JSON.stringify(await verifySpoof.json(), null, 2));

  console.log("\n=== 6. Submit a real signed action to PriceScoutBot's action log ===");
  const crypto = require("crypto");
  function sha256(s) {
    return crypto.createHash("sha256").update(s, "utf8").digest("hex");
  }
  const timestamp = Date.now();
  const canonical = JSON.stringify({
    agentId: mint.agent.id,
    action: "purchase",
    payload: { amount: 24.99, item: "widget-x9" }, // must match server's sorted-key order
    reasoningHash: sha256("private reasoning trace: compared 4 vendors, chose lowest price"),
    timestamp,
    prevHash: "genesis",
  });
  const entryHash = sha256(canonical);
  const actionSignRes = await fetch(`${BASE}/api/demo/sign`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ privateKeyPem: mint.privateKeyPem, message: entryHash }),
  });
  const { signature: actionSig } = await actionSignRes.json();
  const submitRes = await fetch(`${BASE}/api/agents/${mint.agent.id}/actions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "purchase",
      payload: { amount: 24.99, item: "widget-x9" },
      reasoningHash: sha256("private reasoning trace: compared 4 vendors, chose lowest price"),
      signature: actionSig,
      timestamp,
    }),
  });
  console.log(`Submit status: ${submitRes.status}`);
  console.log(JSON.stringify(await submitRes.json(), null, 2));

  console.log("\n=== 7. Fetch the chain + independent audit ===");
  const chainRes = await fetch(`${BASE}/api/agents/${mint.agent.id}/chain`);
  console.log(JSON.stringify(await chainRes.json(), null, 2));

  console.log("\n=== 8. Final stats snapshot ===");
  const statsRes = await fetch(`${BASE}/api/stats`);
  console.log(JSON.stringify(await statsRes.json(), null, 2));
}

main().catch((e) => {
  console.error("FAILED:", e);
  process.exit(1);
});
