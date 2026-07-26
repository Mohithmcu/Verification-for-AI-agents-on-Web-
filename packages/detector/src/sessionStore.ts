import { RequestSample, SessionHistory } from "./types";

export interface SessionStoreOptions {
  /** Max samples retained per session (sliding window). Default 20. */
  windowSize?: number;
  /** Sessions idle longer than this (ms) are evicted. Default 30 minutes. */
  ttlMs?: number;
}

export class SessionStore {
  private sessions = new Map<string, SessionHistory & { lastSeen: number }>();
  private windowSize: number;
  private ttlMs: number;

  constructor(options: SessionStoreOptions = {}) {
    this.windowSize = options.windowSize ?? 20;
    this.ttlMs = options.ttlMs ?? 30 * 60 * 1000;
  }

  record(sample: RequestSample): SessionHistory {
    this.evictStale(sample.timestamp);
    const existing = this.sessions.get(sample.sessionKey);
    if (existing) {
      existing.samples.push(sample);
      if (existing.samples.length > this.windowSize) {
        existing.samples.shift();
      }
      existing.lastSeen = sample.timestamp;
      return { sessionKey: existing.sessionKey, samples: existing.samples };
    }
    const created = { sessionKey: sample.sessionKey, samples: [sample], lastSeen: sample.timestamp };
    this.sessions.set(sample.sessionKey, created);
    return { sessionKey: created.sessionKey, samples: created.samples };
  }

  get(sessionKey: string): SessionHistory | undefined {
    const found = this.sessions.get(sessionKey);
    return found ? { sessionKey: found.sessionKey, samples: found.samples } : undefined;
  }

  size(): number {
    return this.sessions.size;
  }

  private evictStale(now: number) {
    for (const [key, session] of this.sessions.entries()) {
      if (now - session.lastSeen > this.ttlMs) {
        this.sessions.delete(key);
      }
    }
  }
}

export function sessionKeyFor(ip: string, userAgent: string): string {
  // Cheap, dependency-free hash -- good enough for bucketing, not cryptographic.
  let hash = 0;
  const s = userAgent || "";
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0;
  }
  return `${ip}:${hash}`;
}
