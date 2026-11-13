import { createServer } from "node:http";
import express from "express";

const PORT = Number(process.env.PORT ?? 4000);

const app = express();
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

const server = createServer(app);

server.listen(PORT, () => {
  console.log(`[server] listening on http://localhost:${PORT}`);
});
