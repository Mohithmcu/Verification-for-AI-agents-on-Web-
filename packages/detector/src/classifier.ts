import { ClassificationResult, FeatureVector, SessionHistory } from "./types";
import { extractFeatures } from "./features";

/**
 * Weighted heuristic scoring. This is intentionally transparent (not a black-box ML model)
 * so every classification comes with human-readable reasons -- that's the point of Phase 1.
 */
function scoreAutomation(features: FeatureVector): number {
  let score = 0;

  // User-Agent signature is the strongest single signal.
  score += features.uaSignatureScore * 0.45;

  // Regular timing intervals strongly suggest a script/agent loop.
  score += (features.timingRegularity - 0.5) * 0.25;

  // Missing browser headers is a strong non-browser signal.
  score += (0.5 - features.headerCompleteness) * 0.15;

  // Narrow path entropy (hitting the same endpoints) suggests systematic/API-style use.
  score += (0.5 - features.pathEntropy) * 0.1;

  // Elevated request rate nudges toward automation.
  const rateSignal = Math.min(1, features.requestRate / 5);
  score += (rateSignal - 0.3) * 0.15;

  return score; // roughly -1 (human) .. +1 (automated)
}

export function classify(history: SessionHistory): ClassificationResult {
  const { features, reasons } = extractFeatures(history);
  const automationScore = scoreAutomation(features);

  let label: ClassificationResult["label"];
  let confidence: number;

  if (features.uaCategory === "known_ai_agent") {
    label = "ai_agent";
    confidence = Math.min(0.98, 0.75 + features.timingRegularity * 0.2);
  } else if (features.uaCategory === "known_bot" || features.uaCategory === "headless") {
    label = "bot";
    confidence = Math.min(0.95, 0.7 + features.timingRegularity * 0.2);
  } else if (features.uaCategory === "script_client") {
    // Script clients are ambiguous: could be a classic bot or an AI agent's HTTP tool call.
    // Lean on timing/rate to disambiguate: agents calling tools tend to be bursty+regular too,
    // so absent a declared AI UA we default this bucket to "bot" and let a low sample count
    // report "uncertain" instead of overclaiming.
    if (features.sampleCount < 3) {
      label = "uncertain";
      confidence = 0.4;
    } else {
      label = "bot";
      confidence = Math.min(0.85, 0.55 + features.timingRegularity * 0.25);
    }
  } else if (automationScore > 0.35 && features.sampleCount >= 3) {
    label = "bot";
    confidence = Math.min(0.9, 0.5 + automationScore * 0.4);
  } else if (automationScore < -0.15 && features.sampleCount >= 2) {
    label = "human";
    confidence = Math.min(0.9, 0.5 + Math.abs(automationScore) * 0.4);
  } else {
    label = "uncertain";
    confidence = 0.5 - Math.abs(automationScore) * 0.2;
  }

  return {
    sessionKey: history.sessionKey,
    label,
    confidence: Math.max(0.05, Math.min(0.99, confidence)),
    reasons,
    features,
  };
}
