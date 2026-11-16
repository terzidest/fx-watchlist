/**
 * Login, logout and "who am I", plus the middleware that protects other routes.
 */

import { createHash, timingSafeEqual } from "node:crypto";
import type { ApiError, SessionResponse } from "@fx/shared";
import { Router, type RequestHandler, type Response } from "express";
import { clearedSessionCookie, sessionCookie, type SessionStore } from "./sessions";
import type { WsLayer } from "./wsServer";

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

// The one demo account. Defaults exist so the app runs without any setup;
// set DEMO_USER and DEMO_PASSWORD to change them.
const DEFAULT_USER = "demo";
const DEFAULT_PASSWORD = "demo1234";
const DEMO_USER = process.env.DEMO_USER || DEFAULT_USER;
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || DEFAULT_PASSWORD;

const MAX_FIELD_LENGTH = 200; // longer input is refused before any comparison is made

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const sendError = (res: Response, status: number, error: string, message: string): void => {
  const body: ApiError = { error, message };
  res.status(status).json(body);
};

/**
 * Compares two strings in constant time.
 *
 * A plain `a === b` stops at the first different character, so how long it
 * takes leaks how much of a guess was right. Hashing both first gives two
 * values of equal length, which is what timingSafeEqual requires.
 */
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

  /**
   * Middleware: lets the request through only if it carries a valid session
   * cookie. The session is left in res.locals for the handlers that follow.
   */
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
    // The body is whatever the client sent; check it before using it.
    const { username, password } = (req.body ?? {}) as Record<string, unknown>;
    if (
      typeof username !== "string" ||
      typeof password !== "string" ||
      username.length === 0 ||
      password.length === 0 ||
      username.length > MAX_FIELD_LENGTH ||
      password.length > MAX_FIELD_LENGTH
    ) {
      sendError(res, 400, "BAD_REQUEST", "Username and password are required.");
      return;
    }

    // Both comparisons always run (no short-circuit), and the answer never
    // says which of the two was wrong.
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
      ws.closeSession(session.id); // the live connection must not outlive the session
    }
    // Always answers the same way: logging out twice is not an error.
    res.setHeader("Set-Cookie", clearedSessionCookie());
    res.status(204).end();
  });

  router.get("/session", requireSession, (_req, res) => {
    const body: SessionResponse = { username: res.locals.session.username };
    res.json(body);
  });

  return { router, requireSession };
}
