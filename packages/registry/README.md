# @agent-attestation/registry — Phase 3

The verifier API + public dashboard: what any third-party site calls to check "is this a
legitimate, authorized AI agent" — the SSL-certificate-check equivalent for agent traffic. Built
directly on Node's Ed25519 primitives (no external crypto dependency).

## What it does

1. **Identity registration** — an agent generates its own Ed25519 keypair and registers only the
   public half (`POST /api/agents/register`). The registry never sees a private key in a real
   deployment. (`POST /api/demo/mint-agent` mints a keypair server-side purely so this can be
   demoed without a separate client.)
2. **Signed, hash-chained action log** — every action an agent takes is hashed, chained to the
   previous entry, and signed (`POST /api/agents/:id/actions`). A reasoning hash is attached so
   *why* the agent acted can be audited later without exposing its private prompt.
3. **Verifier** — `POST /api/verify` takes an agent id, a message, and a signature, and returns
   `verified` / `spoof_attempt` / `unverified`, plus whether a requested amount is within the
   agent's authorization limit.
4. **Public dashboard** — `GET /` — live agent leaderboard, spoofing-attempt stats, and a
   verification activity feed.

## Install & run

```bash
npm install
npm run server --workspace=packages/registry   # http://localhost:4002
```

Then, with the server running:

```bash
node packages/registry/scripts/live-flow-check.js
```

This mints an agent, signs a message, verifies it three ways (valid + within limit, valid + over
limit, forged signature), submits a signed action, fetches the chain, and prints a stats
snapshot — all as real HTTP calls against the running server.

## Verified working

- `npm run test` — 16/16 tests: valid signed actions, forged-signature rejection, multi-entry
  chain accumulation, tamper detection localized to the exact altered entry, verifier pass/
  over-limit/spoof/unknown-agent cases.
- Full live-HTTP walkthrough run and confirmed against the running server (see above).
- Dashboard confirmed serving live data from `/api/stats` and `/api/agents`.

## API surface

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/agents/register` | Register an agent's public key (real usage) |
| POST | `/api/demo/mint-agent` | Demo-only: mint a keypair server-side |
| GET | `/api/agents` | List registered agents |
| GET | `/api/agents/:id/chain` | Fetch an agent's signed action chain + independent audit |
| POST | `/api/agents/:id/actions` | Submit a signed action to the chain |
| POST | `/api/verify` | The verifier — check a signature against a registered identity |
| POST | `/api/demo/sign` | Demo-only: sign a message with a given private key |
| GET | `/api/stats` | Network stats + recent verification events |

## What's next

Phase 4 (`packages/extension`): a Chrome extension that does the agent-side half of this —
generating and holding the keypair, signing actions as the agent takes them, and calling this
registry's API automatically. That's the piece that turns this from "a registry you can call" into
"a registry real agents actually use."
