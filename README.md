# agent-attestation

A verifiable-identity + traffic-provenance system for AI agents acting on the open web.

## Status

| Phase | Package | Status |
|---|---|---|
| **Phase 1** | `packages/detector` | ✅ Done — deployable standalone, 11/11 tests pass, live HTTP-verified |
| Phase 2 | `packages/core` | Superseded — identity/signing/action-log logic now lives directly in `packages/registry` (Ed25519 + hash-chained log), so there's one less package to keep in sync |
| **Phase 3** | `packages/registry` | ✅ Done — verifier API + public dashboard, 16/16 tests pass, live HTTP-verified end-to-end |
| **Phase 4** | `packages/extension` | ✅ Done — Chrome MV3 extension (identity wallet + action signer), 11/11 tests pass against a live registry instance, including hash-chain integrity, stale-history rejection, and spoofed-signature detection |

## Quickstart

```bash
npm install
npm run build
npm run test        # 38/38 across all three packages

# Phase 1 -- traffic detector
npm run demo --workspace=packages/detector
npm run server --workspace=packages/detector    # :4001

# Phase 3 -- registry + dashboard
npm run server --workspace=packages/registry    # :4002, dashboard at /
node packages/registry/scripts/live-flow-check.js

# Phase 4 -- extension
npm run build --workspace=packages/extension    # tsc typecheck + esbuild -> packages/extension/dist/
# then chrome://extensions -> Developer mode -> Load unpacked -> packages/extension/dist/
```
