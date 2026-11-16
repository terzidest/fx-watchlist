/**
 * Server-side sessions.
 *
 * A session is a random id the browser holds in a cookie and the server looks
 * up in memory. The cookie carries no information of its own, so there is
 * nothing in it to forge or decode, and deleting the entry here ends the
 * session immediately.
 */

import { randomBytes } from "node:crypto";

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export const SESSION_COOKIE = "fx_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours: one working day
const SWEEP_MS = 60_000; // how often expired sessions are removed
const MAX_SESSIONS = 1000; // upper bound, so the map cannot grow without limit

export interface Session {
  id: string;
  username: string;
  expiresAt: number; // epoch ms
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export class SessionStore {
  private readonly sessions = new Map<string, Session>();
  private readonly sweeper: NodeJS.Timeout;

  constructor() {
    this.sweeper = setInterval(() => this.sweep(), SWEEP_MS);
    this.sweeper.unref(); // this timer alone must not keep the process running
  }

  create(username: string): Session {
    // A Map remembers insertion order, so the first key is the oldest session.
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value;
      if (oldest !== undefined) this.sessions.delete(oldest);
    }

    // 32 random bytes from the operating system's secure generator: not guessable.
    const id = randomBytes(32).toString("base64url");
    const session: Session = { id, username, expiresAt: Date.now() + SESSION_TTL_MS };
    this.sessions.set(id, session);
    return session;
  }

  /** The session with this id, or null if there is none or it has expired. */
  get(id: string | null | undefined): Session | null {
    if (!id) return null;
    const session = this.sessions.get(id);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      this.sessions.delete(id);
      return null;
    }
    return session;
  }

  /** The session named by a request's Cookie header, if it is valid. */
  fromCookieHeader(header: string | undefined): Session | null {
    return this.get(readCookie(header, SESSION_COOKIE));
  }

  delete(id: string): void {
    this.sessions.delete(id);
  }

  stop(): void {
    clearInterval(this.sweeper);
  }

  private sweep(): void {
    const now = Date.now();
    for (const [id, session] of this.sessions) {
      if (session.expiresAt <= now) this.sessions.delete(id);
    }
  }
}

// ---------------------------------------------------------------------------
// Cookies
// ---------------------------------------------------------------------------

/**
 * Finds one cookie in a Cookie header ("a=1; b=2"). Written by hand because
 * the server reads exactly one cookie; a library would be more than is needed.
 */
export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return null;
}

/**
 * The attributes that protect the cookie:
 *  - HttpOnly: page scripts cannot read it, so injected script cannot steal it.
 *  - SameSite=Strict: the browser does not send it on requests started by other sites.
 *  - Secure: sent over HTTPS only. Off in development, where the app runs on plain http://localhost.
 *  - Path=/: sent to both /api and /ws.
 */
const cookieAttributes = (): string =>
  `Path=/; HttpOnly; SameSite=Strict${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;

/** Value for a Set-Cookie header that stores the session id. */
export const sessionCookie = (session: Session): string =>
  `${SESSION_COOKIE}=${session.id}; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}; ${cookieAttributes()}`;

/** Value for a Set-Cookie header that removes the cookie. */
export const clearedSessionCookie = (): string => `${SESSION_COOKIE}=; Max-Age=0; ${cookieAttributes()}`;
