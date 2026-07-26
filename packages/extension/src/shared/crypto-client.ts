/**
 * Pure Web-standard crypto logic for an agent's identity.
 *
 * Deliberately contains zero chrome.* calls so it can run — and be tested —
 * in both the extension's service worker and plain Node (which exposes the
 * same crypto.subtle / fetch globals). Verified cross-compatible with the
 * registry's Node `crypto`-module-based verification (SPKI/PKCS8 PEM,
 * Ed25519, raw signatures) before this file was written — see
 * packages/extension/test/shared.test.ts.
 */

export interface StoredIdentity {
  /** PKCS8 private key, base64-encoded, so it survives service-worker restarts in chrome.storage. */
  privateKeyPkcs8B64: string;
  /** SPKI public key as PEM — the exact format the registry's /agents/register expects. */
  publicKeyPem: string;
  createdAt: number;
}

export interface UnlockedIdentity extends StoredIdentity {
  privateKey: CryptoKey;
}

function toPem(der: ArrayBuffer, label: string): string {
  const b64 = arrayBufferToBase64(der);
  const lines = b64.match(/.{1,64}/g)?.join("\n") ?? b64;
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----\n`;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Generates a brand-new Ed25519 identity and returns it in storable form
 *  (private key as base64 PKCS8) plus the unlocked CryptoKey ready to sign with. */
export async function generateIdentity(): Promise<UnlockedIdentity> {
  const keyPair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;

  const spki = await crypto.subtle.exportKey("spki", keyPair.publicKey);
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", keyPair.privateKey);

  return {
    privateKey: keyPair.privateKey,
    privateKeyPkcs8B64: arrayBufferToBase64(pkcs8),
    publicKeyPem: toPem(spki, "PUBLIC KEY"),
    createdAt: Date.now(),
  };
}

/** Re-derives a usable CryptoKey from a stored identity (e.g. loaded from chrome.storage
 *  after the service worker was restarted). */
export async function unlockIdentity(stored: StoredIdentity): Promise<UnlockedIdentity> {
  const pkcs8Bytes = base64ToUint8Array(stored.privateKeyPkcs8B64);
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8Bytes as BufferSource,
    { name: "Ed25519" },
    false,
    ["sign"]
  );
  return { ...stored, privateKey };
}

/** Signs a UTF-8 string, returning a base64 signature — the exact format
 *  the registry's `verifySignature(publicKeyPem, message, signatureB64)` expects. */
export async function signMessage(privateKey: CryptoKey, message: string): Promise<string> {
  const data = new TextEncoder().encode(message);
  const sigBuf = await crypto.subtle.sign({ name: "Ed25519" }, privateKey, data);
  return arrayBufferToBase64(sigBuf);
}

/** SHA-256 hex digest of a UTF-8 string — matches the registry's
 *  `sha256()` (Node's createHash('sha256').update(input,'utf8').digest('hex')) exactly. */
export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Deterministic short fingerprint for display purposes only — the registry
 *  assigns the authoritative agentId (a UUID) at registration time. This is
 *  just so the popup can show something stable before registration happens. */
export async function localFingerprint(publicKeyPem: string): Promise<string> {
  const hex = await sha256Hex(publicKeyPem);
  return hex.slice(0, 12);
}
