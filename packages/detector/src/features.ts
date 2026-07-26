import { FeatureVector, RequestSample, SessionHistory } from "./types";

// Known signatures. Not exhaustive -- this is a heuristic layer, not a fingerprint database.
const KNOWN_AI_AGENT_UA = [
  /gptbot/i,
  /claude-user/i,
  /claude-web/i,
  /anthropic-ai/i,
  /openai/i,
  /perplexitybot/i,
  /cohere-ai/i,
  /google-extended/i,
  /ai2bot/i,
  /bytespider/i,
];

const KNOWN_CLASSIC_BOT_UA = [
  /googlebot/i,
  /bingbot/i,
  /duckduckbot/i,
  /baiduspider/i,
  /yandexbot/i,
  /facebookexternalhit/i,
  /slurp/i,
  /ahrefsbot/i,
  /semrushbot/i,
];

const SCRIPT_CLIENT_UA = [
  /python-requests/i,
  /python-urllib/i,
  /curl\//i,
  /wget\//i,
  /go-http-client/i,
  /okhttp/i,
  /axios\//i,
  /node-fetch/i,
  /^java\//i,
];

const HEADLESS_UA = [
  /headlesschrome/i,
  /phantomjs/i,
  /puppeteer/i,
  /playwright/i,
  /selenium/i,
];

const BROWSER_UA = [
  /mozilla\/5\.0/i,
];

function categorizeUA(ua: string): { category: FeatureVector["uaCategory"]; score: number; reason: string } {
  if (!ua || ua.trim().length === 0) {
    return { category: "unknown", score: 0.6, reason: "Missing User-Agent header" };
  }
  if (KNOWN_AI_AGENT_UA.some((r) => r.test(ua))) {
    return { category: "known_ai_agent", score: 0.9, reason: `User-Agent matches a known AI-agent signature ("${ua}")` };
  }
  if (KNOWN_CLASSIC_BOT_UA.some((r) => r.test(ua))) {
    return { category: "known_bot", score: 0.85, reason: `User-Agent matches a known crawler/bot signature ("${ua}")` };
  }
  if (HEADLESS_UA.some((r) => r.test(ua))) {
    return { category: "headless", score: 0.7, reason: `User-Agent indicates a headless/automated browser ("${ua}")` };
  }
  if (SCRIPT_CLIENT_UA.some((r) => r.test(ua))) {
    return { category: "script_client", score: 0.8, reason: `User-Agent matches a scripted HTTP client library ("${ua}")` };
  }
  if (BROWSER_UA.some((r) => r.test(ua))) {
    return { category: "browser", score: -0.5, reason: "User-Agent matches a standard browser signature" };
  }
  return { category: "unknown", score: 0.2, reason: `Unrecognized User-Agent ("${ua}")` };
}

function timingRegularity(samples: RequestSample[]): { value: number; reason: string } {
  if (samples.length < 3) {
    return { value: 0, reason: "Not enough requests yet to assess timing pattern" };
  }
  const intervals: number[] = [];
  for (let i = 1; i < samples.length; i++) {
    intervals.push(samples[i].timestamp - samples[i - 1].timestamp);
  }
  const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  if (mean === 0) {
    return { value: 1, reason: "Requests arrived with zero measurable interval (near-simultaneous)" };
  }
  const variance = intervals.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / intervals.length;
  const stddev = Math.sqrt(variance);
  const coefficientOfVariation = stddev / mean;
  // Low CoV = very regular (machine-like). High CoV = irregular (human-like).
  const regularity = Math.max(0, Math.min(1, 1 - coefficientOfVariation));
  const reason =
    regularity > 0.7
      ? `Request intervals are highly regular (CoV=${coefficientOfVariation.toFixed(2)}), suggesting scripted timing`
      : `Request intervals show human-like variability (CoV=${coefficientOfVariation.toFixed(2)})`;
  return { value: regularity, reason };
}

const BROWSER_HEADER_SET = ["accept", "accept-language", "accept-encoding", "sec-fetch-mode", "sec-fetch-site", "sec-ch-ua"];

function headerCompleteness(headers: Record<string, string | string[] | undefined>): { value: number; reason: string } {
  const lowerKeys = new Set(Object.keys(headers).map((k) => k.toLowerCase()));
  const present = BROWSER_HEADER_SET.filter((h) => lowerKeys.has(h));
  const value = present.length / BROWSER_HEADER_SET.length;
  const reason =
    value >= 0.6
      ? `Request carries a near-complete set of browser headers (${present.length}/${BROWSER_HEADER_SET.length})`
      : `Request is missing common browser headers (${present.length}/${BROWSER_HEADER_SET.length} present) -- typical of scripted clients`;
  return { value, reason };
}

function pathEntropy(samples: RequestSample[]): { value: number; reason: string } {
  if (samples.length < 2) {
    return { value: 0.5, reason: "Not enough requests yet to assess navigation pattern" };
  }
  const uniquePaths = new Set(samples.map((s) => s.path));
  const value = uniquePaths.size / samples.length;
  const reason =
    value < 0.3
      ? `Requests repeatedly hit a narrow set of paths (${uniquePaths.size} unique / ${samples.length} total) -- systematic, non-browsing pattern`
      : `Requests span a varied set of paths (${uniquePaths.size} unique / ${samples.length} total)`;
  return { value, reason };
}

function requestRate(samples: RequestSample[]): { value: number; reason: string } {
  if (samples.length < 2) {
    return { value: 0, reason: "Not enough requests yet to assess rate" };
  }
  const spanSeconds = (samples[samples.length - 1].timestamp - samples[0].timestamp) / 1000;
  const value = spanSeconds > 0 ? (samples.length - 1) / spanSeconds : samples.length;
  const reason =
    value > 2
      ? `Sustained request rate of ${value.toFixed(2)} req/s exceeds typical human browsing pace`
      : `Request rate of ${value.toFixed(2)} req/s is within a human-plausible range`;
  return { value, reason };
}

export function extractFeatures(history: SessionHistory): { features: FeatureVector; reasons: string[] } {
  const latest = history.samples[history.samples.length - 1];
  const reasons: string[] = [];

  const ua = categorizeUA(latest.userAgent);
  reasons.push(ua.reason);

  const timing = timingRegularity(history.samples);
  reasons.push(timing.reason);

  const headers = headerCompleteness(latest.headers);
  reasons.push(headers.reason);

  const entropy = pathEntropy(history.samples);
  reasons.push(entropy.reason);

  const rate = requestRate(history.samples);
  reasons.push(rate.reason);

  const features: FeatureVector = {
    uaSignatureScore: ua.score,
    uaCategory: ua.category,
    timingRegularity: timing.value,
    headerCompleteness: headers.value,
    pathEntropy: entropy.value,
    requestRate: rate.value,
    sampleCount: history.samples.length,
  };

  return { features, reasons };
}
