/* Login, logout, and session lookup for the demo account. */

import { createHash, timingSafeEqual } from "node:crypto";
import type { ApiError, SessionResponse } from "@fx/shared";
import { Router, type RequestHandler, type Response } from "express";
import { clearedSessionCookie, sessionCookie, type SessionStore } from "./sessions";
import type { WsLayer } from "./wsServer";

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

// Environment overrides let the demo run with custom credentials.
const DEFAULT_USER = "demo";
const DEFAULT_PASSWORD = "demo1234";
const DEMO_USER = process.env.DEMO_USER || DEFAULT_USER;
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || DEFAULT_PASSWORD;

const MAX_FIELD_LENGTH = 200;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const sendError = (res: Response, status: number, error: string, message: string): void => {
  const body: ApiError = { error, message };
  res.status(status).json(body);
};

function isValidCredentialField(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_FIELD_LENGTH;
}

/* Hash both inputs because timingSafeEqual requires equal-length buffers. */
function safeEqual(a: string, b: string): boolean {
  const hash = (text: string): Buffer => createHash("sha256").update(text).digest();
  return timingSafeEqual(hash(a), hash(b));
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export function createAuth(sessions: SessionStore, ws: WsLayer) {
  if (DEMO_PASSWORD === DEFAULT_PASSWORD) {
    console.warn(`[auth] using the default demo account ("${DEMO_USER}"). Set DEMO_PASSWORD to change it.`);
  }

  /* Makes the validated session available to downstream handlers in res.locals. */
  const requireSession: RequestHandler = (req, res, next) => {
    const session = sessions.fromCookieHeader(req.headers.cookie);
    if (!session) {
      sendError(res, 401, "UNAUTHENTICATED", "Sign in to continue.");
      return;
    }
    res.locals.session = session;
    next();
  };

  const router = Router();

  router.post("/login", (req, res) => {
    const { username, password } = (req.body ?? {}) as Record<string, unknown>;
    if (!isValidCredentialField(username) || !isValidCredentialField(password)) {
      sendError(res, 400, "BAD_REQUEST", "Username and password are required.");
      return;
    }

    // Run both comparisons even if the username is wrong.
    const userOk = safeEqual(username, DEMO_USER);
    const passwordOk = safeEqual(password, DEMO_PASSWORD);
    if (!userOk || !passwordOk) {
      console.warn(`[auth] failed login from ${req.ip ?? "unknown address"}`);
      sendError(res, 401, "INVALID_CREDENTIALS", "Invalid username or password.");
      return;
    }

    const session = sessions.create(DEMO_USER);
    res.setHeader("Set-Cookie", sessionCookie(session));
    const body: SessionResponse = { username: session.username };
    res.json(body);
  });

  router.post("/logout", (req, res) => {
    const session = sessions.fromCookieHeader(req.headers.cookie);
    if (session) {
      sessions.delete(session.id);
      ws.closeSession(session.id);
    }
    // Repeated logout still clears the cookie and returns 204.
    res.setHeader("Set-Cookie", clearedSessionCookie());
    res.status(204).end();
  });

  router.get("/session", requireSession, (_req, res) => {
    const body: SessionResponse = { username: res.locals.session.username };
    res.json(body);
  });

  return { router, requireSession };
}
