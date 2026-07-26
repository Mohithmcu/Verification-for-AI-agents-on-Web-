import { classify } from "../src/classifier";
import { SessionStore, sessionKeyFor } from "../src/sessionStore";
import { RequestSample } from "../src/types";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (condition) {
    passed++;
    console.log(`  ok - ${message}`);
  } else {
    failed++;
    console.error(`  FAIL - ${message}`);
  }
}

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

function makeSamples(opts: {
  sessionKey: string;
  ua: string;
  headers: Record<string, string>;
  intervalsMs: number[];
  paths: string[];
}): RequestSample[] {
  let t = Date.now();
  return opts.intervalsMs.map((interval, i) => {
    t += interval;
    return {
      sessionKey: opts.sessionKey,
      method: "GET",
      path: opts.paths[i % opts.paths.length],
      userAgent: opts.ua,
      headers: opts.headers,
      timestamp: t,
    };
  });
}

console.log("Test: human browsing session -> classified as human");
{
  const samples = makeSamples({
    sessionKey: "human-1",
    ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0 Safari/537.36",
    headers: browserHeaders(),
    intervalsMs: [0, 3200, 8100, 1900, 15400, 4300],
    paths: ["/", "/pricing", "/blog/post-1", "/blog", "/contact", "/pricing"],
  });
  const result = classify({ sessionKey: "human-1", samples });
  assert(result.label === "human", `expected human, got ${result.label}`);
  assert(result.reasons.length > 0, "reasons are populated");
}

console.log("Test: python-requests scripted client -> classified as bot");
{
  const samples = makeSamples({
    sessionKey: "bot-1",
    ua: "python-requests/2.31.0",
    headers: { accept: "*/*" },
    intervalsMs: [0, 500, 500, 501, 499, 500],
    paths: ["/api/items", "/api/items", "/api/items", "/api/items", "/api/items", "/api/items"],
  });
  const result = classify({ sessionKey: "bot-1", samples });
  assert(result.label === "bot", `expected bot, got ${result.label}`);
}

console.log("Test: declared AI agent User-Agent -> classified as ai_agent");
{
  const samples = makeSamples({
    sessionKey: "agent-1",
    ua: "Claude-User/1.0 (+https://www.anthropic.com/claude-user-agent)",
    headers: { accept: "application/json" },
    intervalsMs: [0, 1200, 1100],
    paths: ["/api/search", "/api/checkout"],
  });
  const result = classify({ sessionKey: "agent-1", samples });
  assert(result.label === "ai_agent", `expected ai_agent, got ${result.label}`);
  assert(result.confidence > 0.7, `expected high confidence, got ${result.confidence}`);
}

console.log("Test: single request with no history -> uncertain, not overclaimed");
{
  const samples = makeSamples({
    sessionKey: "new-1",
    ua: "python-requests/2.31.0",
    headers: { accept: "*/*" },
    intervalsMs: [0],
    paths: ["/"],
  });
  const result = classify({ sessionKey: "new-1", samples });
  assert(result.label === "uncertain", `expected uncertain on first request, got ${result.label}`);
}

console.log("Test: headless browser signature -> classified as bot");
{
  const samples = makeSamples({
    sessionKey: "headless-1",
    ua: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/126.0 Safari/537.36",
    headers: { accept: "*/*" },
    intervalsMs: [0, 200, 200, 199],
    paths: ["/login", "/login", "/login", "/login"],
  });
  const result = classify({ sessionKey: "headless-1", samples });
  assert(result.label === "bot", `expected bot, got ${result.label}`);
}

console.log("Test: SessionStore accumulates and windows samples correctly");
{
  const store = new SessionStore({ windowSize: 3 });
  const key = sessionKeyFor("127.0.0.1", "test-ua");
  for (let i = 0; i < 5; i++) {
    store.record({ sessionKey: key, method: "GET", path: "/", userAgent: "test-ua", headers: {}, timestamp: Date.now() + i });
  }
  const history = store.get(key);
  assert(!!history, "session exists after recording");
  assert(history!.samples.length === 3, `window caps at 3 samples, got ${history!.samples.length}`);
}

console.log("Test: sessionKeyFor is stable for identical inputs and differs across UAs");
{
  const a = sessionKeyFor("1.2.3.4", "Mozilla/5.0 Chrome");
  const b = sessionKeyFor("1.2.3.4", "Mozilla/5.0 Chrome");
  const c = sessionKeyFor("1.2.3.4", "python-requests/2.31.0");
  assert(a === b, "same ip+ua produces same session key");
  assert(a !== c, "different ua produces different session key");
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
