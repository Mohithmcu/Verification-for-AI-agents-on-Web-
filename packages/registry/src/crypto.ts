import { generateKeyPairSync, sign as nodeSign, verify as nodeVerify, createHash } from "crypto";

export interface KeyPairPem {
  publicKeyPem: string;
  privateKeyPem: string;
}

/** Generates an Ed25519 identity keypair. In a real deployment this happens agent-side; the
 * registry only ever sees the public half. Exposed here too so the dashboard/demo can mint
 * seed agents without a separate client. */
export function generateIdentity(): KeyPairPem {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

export function signMessage(privateKeyPem: string, message: string): string {
  const signature = nodeSign(null, Buffer.from(message, "utf8"), privateKeyPem);
  return signature.toString("base64");
}

export function verifySignature(publicKeyPem: string, message: string, signatureB64: string): boolean {
  try {
    return nodeVerify(null, Buffer.from(message, "utf8"), publicKeyPem, Buffer.from(signatureB64, "base64"));
  } catch {
    return false;
  }
}

export function sha256(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}
