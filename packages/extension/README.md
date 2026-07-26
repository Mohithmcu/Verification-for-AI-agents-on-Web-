# @agent-attestation/extension — Phase 4

**Chrome extension (MV3) that holds an agent's cryptographic identity, signs its actions, and talks to the registry.** This is the "wallet" half of the system — the registry (`packages/registry`) is the server that verifies what this extension signs.

## Architecture

```
src/
├── shared/                    Pure Web-standard TS (crypto.subtle, fetch). No chrome.* APIs —
│   ├── crypto-client.ts       runs identically in the extension AND in plain Node, so it's
│   ├── action-signer.ts       fully testable without a browser. See test/shared.test.ts.
│   └── registry-client.ts
├── background.ts               Service worker: owns identity lifecycle (generate/persist/unlock),
│                                handles messages from the popup and content script.
├── content-script.ts           Isolated-world bridge: relays window.postMessage <-> chrome.runtime.
├── inject.ts                   Main-world script: exposes window.agentAttestation.* to the page
│                                itself, so a browser-automation agent running in the tab can request
│                                a signature without opening the popup.
└── popup.ts (+ .html/.css)     Manual UI: view identity, register with a registry, sign & submit
                                 a demo action, see recent chain entries.
```

Bundled with **esbuild** (not raw browser ES modules) specifically to sidestep TS/ESM
extension-resolution friction — `npm run build` type-checks with `tsc` then bundles each
entry point into a dependency-free `dist/*.js`, and copies `manifest.json`/`popup.html`/
`popup.css`/`icons/` alongside them. `dist/` is a directly loadable unpacked extension.

## Why the shared logic is trustworthy

Before any of this touched a manifest or a popup, the three files under `src/shared/` were
checked against the **real, running registry** in `test/shared.test.ts`:

- Ed25519 keypairs generated via `crypto.subtle` (exactly what the extension's service worker
  will run) are exported as SPKI PEM and verified by the registry's Node `crypto`-module-based
  `verifySignature()` — confirmed compatible in both directions before writing any extension code.
- `sha256Hex()` is checked against Node's own `createHash('sha256')` for the same input.
- `action-signer.ts`'s canonicalization is a byte-for-byte mirror of the registry's
  `ledger.ts#canonicalEntryString` — same field order, same payload key-sorting — because the
  registry recomputes the hash server-side and rejects anything that doesn't match.
- The test spins up the actual `packages/registry` server as a child process and exercises the
  full flow: generate identity → register → submit two chained actions → confirm the chain
  audits clean → confirm a **stale prevHash is rejected** (blocks history-rewrite attempts) →
  confirm `/verify` correctly reports verified/over-limit/**spoof_attempt** for a forged signature.

Run it yourself:

```bash
npm install
npm run test   # spins up a real registry on a throwaway port, runs 11 checks, tears it down
npm run build  # tsc typecheck + esbuild bundle -> dist/
```

## Loading it in Chrome

```bash
npm run build
```

Then in Chrome: `chrome://extensions` → enable **Developer mode** → **Load unpacked** →
select `packages/extension/dist/`.

**Manual smoke test** (this is the one thing I can't verify without a real browser — everything
above is proven, this part needs your eyes once):
1. Start the registry: `cd packages/registry && npm run <start-script>` (see its README).
2. Click the extension icon. You should see a generated identity fingerprint immediately
   (generated on install, before you do anything else).
3. Fill in the registration form (registry URL defaults to `http://localhost:4002`) and click
   **Register with registry**. Status should flip to "Registered".
4. Fill in an action (type/description/reasoning) and click **Sign & submit**. It should appear
   in "Recent actions" with a chain-audit badge.
5. Open the registry dashboard (button at the bottom) and confirm the same agent/action appears there.

If any of these steps don't behave as described, that's a real bug in the browser-specific glue
code (manifest wiring, DOM handling, chrome.storage) — the underlying crypto and API logic has
already been verified independently.

## The page-level API (for automation agents)

Any page can call, without opening the popup:

```js
await window.agentAttestation.getStatus();
await window.agentAttestation.submitAction({
  action: "purchase",
  description: "Bought flight AA123",
  reasoning: "Price was within the user's stated budget",
});
await window.agentAttestation.getChain();
```

This is the intended integration point for a browser-automation or "computer use" agent running
in the same tab — it signs its own actions through the extension's identity without needing to
implement Ed25519 or talk to the registry directly.

## Known limitations (by design, for this MVP)

- `host_permissions` includes `<all_urls>` so the configurable registry URL always works and the
  page API is available everywhere. A production build should scope this to known registry
  origins.
- The private key is stored as base64 PKCS8 in `chrome.storage.local`, unencrypted at rest —
  standard for a browser extension "hot wallet," but note this is not hardware-key-backed.
- No UI yet for rotating/revoking an identity, or for running multiple identities side by side.

## Roadmap (see root README)

- [x] **Phase 1** — `@agent-attestation/detector`
- [x] **Phase 3** — `@agent-attestation/registry`
- [x] **Phase 4** — this package
