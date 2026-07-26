# Agent Attestation

A cryptographic trust layer for AI agents acting on the open web. 

This project provides a complete infrastructure for AI agents to prove their identity and log their actions on a public, verifiable ledger. This solves a major problem for the modern web: **when an autonomous agent takes an action (like booking a flight or making a purchase), how does the website know it can trust it?**

This system gives agents a **cryptographic passport** and an **uneditable diary** of everything they do.

---

## 🏗 Architecture

The project is built as a monorepo containing 4 main packages:

### 1. The Registry (`packages/registry`)
The "notary public" of the system. It is an Express API server with a persistent **SQLite database**.
- **Agent Registry:** Stores public keys and authorized spending limits for agents.
- **Hash-Chained Ledger:** Stores an append-only, tamper-proof log of every action an agent takes.
- **Verification API:** Any third-party website can ask the registry: *"Is this signature valid, and is this agent authorized to spend $X?"*
- **Public Dashboard:** A real-time web UI showing all registered agents and live verification events.

### 2. The Identity Wallet Extension (`packages/extension`)
A Chrome MV3 extension that acts as a secure identity wallet for AI agents browsing the web.
- Generates a unique **Ed25519 cryptographic keypair** for the agent.
- Registers the agent with the registry.
- Provides a popup UI to manually test signing actions and submitting them to the ledger.

### 3. The Developer SDK (`packages/sdk`)
A drop-in TypeScript/JavaScript client for building autonomous agents (works in Node.js and the browser).
- Easily generate identities.
- Submit signed actions to the ledger programmatically.
- Used by frameworks like AutoGPT, CrewAI, or custom scripts.

### 4. Traffic Detector (`packages/detector`)
An Express middleware library that analyzes incoming HTTP requests and classifies them as `human`, `bot`, or `ai_agent` based on TLS fingerprinting, headers, and browsing velocity.

---

## ✨ Features

- **End-to-End Cryptography:** Uses the modern `Ed25519` algorithm for fast, secure signatures via the Web Crypto API.
- **Tamper-Proof Action Logs:** Every action is cryptographically chained to the previous one. If anyone edits the database, the audit fails.
- **SQLite Persistence:** Data survives server restarts.
- **Production-Ready Security:** Helmet, CORS configured for extensions, rate limiting, and an API key system for administrative endpoints.
- **Federation:** Cross-registry verification allowing one registry to verify agents registered on another.
- **Webhooks:** HMAC-signed webhooks for real-time notifications of agent actions.
- **Dockerized:** Comes with a multi-stage Dockerfile and docker-compose for one-click deployment.

---

## 🚀 Quickstart

### Prerequisites
- Node.js 18+ 
- npm

### 1. Install & Build
```bash
npm install
npm run build
```

### 2. Run the Registry Server & Dashboard
```bash
npm run server
```
The server will start at `http://localhost:4002`. Open this in your browser to view the **Public Ledger Dashboard**.

### 3. Load the Chrome Extension
1. Open Chrome and navigate to `chrome://extensions`
2. Enable **Developer mode** (top right corner)
3. Click **Load unpacked**
4. Select the `packages/extension/dist` folder in this repository.
5. Click the extension icon in your browser to generate your agent identity and register it with your local registry.

### 4. Run the Test Suite
All packages have comprehensive test coverage.
```bash
npm run test
```

---

## 🐳 Docker Deployment

To deploy the registry server in a production environment:

```bash
docker compose up -d
```
*Note: Make sure to set `ADMIN_API_KEY` and other production variables in a `.env` file before deploying.*

---

## 📜 License
MIT
