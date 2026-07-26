import { ClassificationResult, RequestSample } from "./types";
import { SessionStore, sessionKeyFor, SessionStoreOptions } from "./sessionStore";
import { classify } from "./classifier";

// Minimal structural types so this package has no hard dependency on @types/express.
export interface MinimalRequest {
  ip?: string;
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
  agentClassification?: ClassificationResult;
}
export interface MinimalResponse {
  setHeader: (name: string, value: string) => void;
}
export type NextFn = () => void;

export interface DetectorMiddlewareOptions extends SessionStoreOptions {
  /** Attach classification result under this property on req. Default "agentClassification". */
  attachAs?: string;
  /** Also set an `X-Traffic-Classification` response header. Default true. */
  setResponseHeader?: boolean;
  /** Called with every classification, useful for logging/metrics. */
  onClassify?: (result: ClassificationResult, req: MinimalRequest) => void;
}

export function createDetectorMiddleware(options: DetectorMiddlewareOptions = {}) {
  const store = new SessionStore(options);
  const attachAs = options.attachAs ?? "agentClassification";
  const setHeader = options.setResponseHeader ?? true;

  return function detectorMiddleware(req: MinimalRequest, res: MinimalResponse, next: NextFn) {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const ua = (req.headers["user-agent"] as string) || "";
    const sessionKey = sessionKeyFor(ip, ua);

    const sample: RequestSample = {
      sessionKey,
      method: req.method,
      path: req.path,
      userAgent: ua,
      headers: req.headers,
      timestamp: Date.now(),
    };

    const history = store.record(sample);
    const result = classify(history);

    (req as any)[attachAs] = result;
    if (setHeader) {
      res.setHeader("X-Traffic-Classification", `${result.label} (${(result.confidence * 100).toFixed(0)}%)`);
    }
    options.onClassify?.(result, req);

    next();
  };
}

export { SessionStore } from "./sessionStore";
