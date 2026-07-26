import { createHash, randomBytes } from "crypto";
import { Request, Response, NextFunction } from "express";
import { store } from "./store";

/** Hash a raw API key for safe storage (never store plaintext) */
export function hashApiKey(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/** Generate a new random API key — returns raw key (shown once) and hash */
export function generateApiKey(): { raw: string; hash: string } {
  const raw = "aat_" + randomBytes(32).toString("hex");
  return { raw, hash: hashApiKey(raw) };
}

/** Express middleware: require a valid API key via X-Api-Key header or ?api_key= query */
export function requireApiKey(req: Request, res: Response, next: NextFunction) {
  const raw = (req.headers["x-api-key"] as string) ?? (req.query.api_key as string);

  // Allow admin key from env directly
  if (raw && raw === process.env.ADMIN_API_KEY) return next();

  if (!raw) {
    return res.status(401).json({ error: "API key required (X-Api-Key header or ?api_key=)" });
  }

  const key = store.getApiKeyByHash(hashApiKey(raw));
  if (!key) {
    return res.status(403).json({ error: "Invalid or revoked API key" });
  }

  next();
}

/** Middleware that only enforces API key in production */
export function requireApiKeyInProd(req: Request, res: Response, next: NextFunction) {
  if (process.env.NODE_ENV !== "production") return next();
  return requireApiKey(req, res, next);
}
