export type TrafficLabel = "human" | "bot" | "ai_agent" | "uncertain";

export interface RequestSample {
  /** Stable key identifying the caller across requests, e.g. `${ip}:${uaHash}` */
  sessionKey: string;
  method: string;
  path: string;
  userAgent: string;
  headers: Record<string, string | string[] | undefined>;
  timestamp: number;
}

export interface SessionHistory {
  sessionKey: string;
  samples: RequestSample[];
}

export interface FeatureVector {
  uaSignatureScore: number; // -1 (looks human) .. +1 (looks bot/agent)
  uaCategory: "browser" | "known_bot" | "known_ai_agent" | "headless" | "script_client" | "unknown";
  timingRegularity: number; // 0 (irregular/human-like) .. 1 (very regular/scripted)
  headerCompleteness: number; // 0 (sparse, non-browser-like) .. 1 (full browser header set)
  pathEntropy: number; // 0 (repetitive/systematic) .. 1 (varied, exploratory)
  requestRate: number; // requests per second over the observed window
  sampleCount: number;
}

export interface ClassificationResult {
  sessionKey: string;
  label: TrafficLabel;
  confidence: number; // 0..1
  reasons: string[];
  features: FeatureVector;
}
