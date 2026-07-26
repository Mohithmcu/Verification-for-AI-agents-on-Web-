import "dotenv/config";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import path from "path";
import { buildApiRouter } from "./api";

const app = express();

// ── Security middleware ────────────────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false })); // CSP off so dashboard scripts load

const allowedOrigins = (process.env.CORS_ORIGINS ?? "*").split(",").map(s => s.trim());
app.use(cors({
  origin: (origin, callback) => {
    // Always allow chrome-extension:// (for the wallet extension) and no-origin requests (curl, server-to-server)
    if (!origin || origin.startsWith("chrome-extension://") || allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`CORS: origin ${origin} not allowed`));
    }
  },
  methods: ["GET", "POST", "DELETE", "PATCH"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Api-Key"],
}));

const limiter = rateLimit({
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60_000),
  max: Number(process.env.RATE_LIMIT_MAX ?? 100),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please slow down." },
});
app.use(limiter);

// ── Routes ─────────────────────────────────────────────────────────────────
app.use("/api", buildApiRouter());
app.use(express.static(path.join(__dirname, "..", "public")));

// ── Start ──────────────────────────────────────────────────────────────────
const PORT = process.env.PORT ?? 4002;
app.listen(PORT, () => {
  console.log(`\n🚀 Agent Attestation Registry`);
  console.log(`   Server  : http://localhost:${PORT}`);
  console.log(`   Dashboard: http://localhost:${PORT}/`);
  console.log(`   API     : http://localhost:${PORT}/api`);
  console.log(`   Mode    : ${process.env.NODE_ENV ?? "development"}\n`);
});
