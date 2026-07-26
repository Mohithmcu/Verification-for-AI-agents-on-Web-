# @agent-attestation/detector — Phase 1

A standalone, dependency-light **human / bot / AI-agent traffic classifier**. Drop it into any
Express app's request pipeline and it labels incoming traffic based on observable signals — no
registry, no identity system, no external service required. This is the deployable MVP: useful
to anyone who installs it today, with zero adoption dependency on the rest of the project.

## Why not just "bot detection"?

Classic bot detection answers one question: human or not. This goes one step further and tries
to separate **declared AI agents** (agents that identify themselves, e.g. via a `Claude-User`,
`GPTBot`, or similar User-Agent) from **anonymous scripted clients** (curl, python-requests,
headless browsers) — because a site may want to treat those very differently. It's a heuristic
first pass, not a claim of certainty, which is why every result comes with a confidence score
and the specific reasons behind it.

## Signals used

| Signal | What it captures |
|---|---|
| User-Agent signature | Matches against known AI-agent, crawler, headless-browser, and script-client patterns |
| Timing regularity | Coefficient of variation across request intervals — scripts are metronomic, humans aren't |
| Header completeness | Presence of the header set real browsers send (`Accept-Language`, `Sec-Fetch-*`, etc.) |
| Path entropy | Whether requests explore varied paths (browsing) or hammer the same endpoint (systematic use) |
| Request rate | Requests per second over the observed session window |

Every classification includes `reasons: string[]` — a human-readable explanation of the score.
This is deliberately not a black-box ML model.

## Install & use

```bash
npm install @agent-attestation/detector express
```

```ts
import express from "express";
import { createDetectorMiddleware } from "@agent-attestation/detector";

const app = express();
app.use(createDetectorMiddleware());

app.get("/api/items", (req, res) => {
  // req.agentClassification -> { label, confidence, reasons, features }
  res.json({ items: [], classification: (req as any).agentClassification });
});
```

Every response also gets an `X-Traffic-Classification` header, e.g. `bot (79%)`.

## Verified working

- `npm run test` — 11/11 tests pass (human, bot, ai_agent, uncertain-on-first-request, headless,
  session windowing, session-key stability).
- `npm run demo` — synthetic narrative walk-through of all three traffic types.
- `npm run server` — a live Express server. Hitting it repeatedly with `curl -H "User-Agent:
  python-requests/2.31.0"` flips the classification live: **uncertain → uncertain → bot** by the
  3rd request, exactly as the timing/rate/path signals accumulate.

## What's next

This package has no dependency on identity, signing, or a registry — it's useful standalone.
Phase 2+ (agent identity, signed action logs, verifier registry) builds *on top of* this
detection layer rather than the other way around.
