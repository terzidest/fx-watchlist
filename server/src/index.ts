/**
 * Server entry point: builds the pieces, connects them and handles shutdown.
 */

import { createServer } from "node:http";
import express, { type ErrorRequestHandler } from "express";
import { createAuth } from "./authRoutes";
import { createDebugRoutes } from "./debugRoutes";
import { PriceEngine } from "./priceEngine";
import { SessionStore } from "./sessions";
import { attachWsServer } from "./wsServer";

const PORT = Number(process.env.PORT ?? 4000);
const SHUTDOWN_TIMEOUT_MS = 5000;

const app = express();
app.use(express.json());

// The raw http server is created explicitly (not via app.listen) because the
// WebSocket layer needs it to receive "upgrade" requests.
const server = createServer(app);
const engine = new PriceEngine();
const sessions = new SessionStore();
const ws = attachWsServer(server, engine, sessions);
const auth = createAuth(sessions, ws);

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", clients: ws.clientCount, engineListeners: engine.listenerCount });
});

app.use("/api", auth.router); // login, logout, session

// The debug endpoints can disconnect every user, so they need a session too.
app.use("/api/debug", auth.requireSession, createDebugRoutes(ws));

// Anything not matched above. JSON, so the client never has to parse an HTML error page.
app.use((req, res) => {
  res.status(404).json({ error: "NOT_FOUND", message: `No route for ${req.method} ${req.path}.` });
});

// Express recognises an error handler by its four arguments. The details go to
// the server log; the client gets a generic message with nothing internal in it.
const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  // Errors raised by express.json() for a bad body carry a 4xx status; keep it.
  const status = typeof err?.status === "number" && err.status >= 400 && err.status < 500 ? err.status : 500;
  // A bad request is the caller's mistake: one line. A 500 is ours: full stack trace.
  if (status === 500) console.error(`[http] ${req.method} ${req.path} failed:`, err);
  else console.warn(`[http] ${req.method} ${req.path} rejected (${status}): ${err?.message}`);
  res.status(status).json(
    status === 500
      ? { error: "INTERNAL", message: "Unexpected server error." }
      : { error: "BAD_REQUEST", message: "The request could not be understood." },
  );
};
app.use(errorHandler);

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

server.on("error", (err: NodeJS.ErrnoException) => {
  // The usual cause is the port being taken. Say so plainly and stop.
  console.error(
    err.code === "EADDRINUSE"
      ? `[server] port ${PORT} is already in use. Stop the other process or set PORT.`
      : `[server] failed to start: ${err.message}`,
  );
  process.exit(1);
});

server.listen(PORT, () => {
  engine.start();
  console.log(`[server] listening on http://localhost:${PORT}`);
});

// ---------------------------------------------------------------------------
// Shutdown
// ---------------------------------------------------------------------------

let shuttingDown = false;

function shutdown(signal: string): void {
  if (shuttingDown) return; // a second Ctrl+C must not start a second shutdown
  shuttingDown = true;
  console.log(`[server] ${signal} received, shutting down`);

  engine.stop(); // no more ticks
  sessions.stop(); // no more expiry sweeps
  ws.close(); // tell every client the server is going away
  server.close(() => {
    console.log("[server] closed cleanly");
    process.exit(0);
  });

  // If something refuses to close, do not hang forever. unref() stops this
  // timer from being the thing that keeps the process alive.
  setTimeout(() => {
    console.error("[server] shutdown timed out, forcing exit");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();
}

process.on("SIGINT", () => shutdown("SIGINT")); // Ctrl+C
process.on("SIGTERM", () => shutdown("SIGTERM")); // sent by process managers and `tsx watch`
