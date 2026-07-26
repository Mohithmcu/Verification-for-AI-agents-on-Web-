import { classify } from "./classifier";
import { RequestSample } from "./types";

function browserHeaders() {
  return {
    accept: "text/html,application/xhtml+xml",
    "accept-language": "en-US,en;q=0.9",
    "accept-encoding": "gzip, deflate, br",
    "sec-fetch-mode": "navigate",
    "sec-fetch-site": "none",
    "sec-ch-ua": '"Chromium";v="126"',
  };
}

function run(label: string, sessionKey: string, ua: string, headers: Record<string, string>, intervalsMs: number[], paths: string[]) {
  let t = Date.now();
  const samples: RequestSample[] = intervalsMs.map((interval, i) => {
    t += interval;
    return { sessionKey, method: "GET", path: paths[i % paths.length], userAgent: ua, headers, timestamp: t };
  });
  const result = classify({ sessionKey, samples });
  console.log(`\n=== ${label} ===`);
  console.log(`Label: ${result.label}  (confidence: ${(result.confidence * 100).toFixed(0)}%)`);
  console.log("Reasons:");
  for (const r of result.reasons) console.log(`  - ${r}`);
}

console.log("Phase 1 detector demo -- synthetic sessions across the three traffic types\n");

run(
  "Human visitor browsing the site",
  "demo-human",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0 Safari/537.36",
  browserHeaders(),
  [0, 4200, 9800, 2100, 21000],
  ["/", "/pricing", "/blog/how-it-works", "/blog", "/signup"]
);

run(
  "Scripted client hammering an API endpoint",
  "demo-bot",
  "python-requests/2.31.0",
  { accept: "*/*" },
  [0, 500, 500, 501, 499],
  ["/api/inventory"]
);

run(
  "Declared AI agent calling checkout tools",
  "demo-agent",
  "Claude-User/1.0 (+https://www.anthropic.com/claude-user-agent)",
  { accept: "application/json" },
  [0, 1300, 1250],
  ["/api/search", "/api/cart/add", "/api/checkout"]
);

console.log("\nDone.");
