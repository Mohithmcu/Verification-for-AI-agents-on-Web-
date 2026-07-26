import express from "express";
import { createDetectorMiddleware } from "./middleware";

const app = express();

app.use(
  createDetectorMiddleware({
    onClassify: (result, req) => {
      console.log(
        `[detector] ${(req as any).method} ${(req as any).path} -> ${result.label} (${(result.confidence * 100).toFixed(0)}%)`
      );
    },
  })
);

app.get("/", (req, res) => {
  res.json({ ok: true, classification: (req as any).agentClassification });
});

app.get("/api/items", (req, res) => {
  res.json({ items: ["a", "b", "c"], classification: (req as any).agentClassification });
});

const PORT = process.env.PORT || 4001;
app.listen(PORT, () => {
  console.log(`Detector demo server listening on http://localhost:${PORT}`);
});
