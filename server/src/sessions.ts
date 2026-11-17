/* Stores sessions in memory. The browser cookie carries only the session ID. */

import { randomBytes } from "node:crypto";

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const SESSION_COOKIE = "fx_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const SWEEP_MS = 60_000;
const MAX_SESSIONS = 1000;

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

    const id = randomBytes(32).toString("base64url");
    const session: Session = { id, username, expiresAt: Date.now() + SESSION_TTL_MS };
    this.sessions.set(id, session);
    return session;
  }

  /* Rejects expired sessions even between sweeps. */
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

  fromCookieHeader(header: string | undefined): Session | null {
    return this.get(readSessionCookie(header));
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

function readSessionCookie(header: string | undefined): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() === SESSION_COOKIE) return part.slice(separator + 1).trim();
  }
  return null;
}

/**
 * Path=/ covers both /api and /ws. Secure is enabled in production so local
 * development can use plain HTTP.
 */
const cookieAttributes = (): string =>
  `Path=/; HttpOnly; SameSite=Strict${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;

export const sessionCookie = (session: Session): string =>
  `${SESSION_COOKIE}=${session.id}; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}; ${cookieAttributes()}`;

export const clearedSessionCookie = (): string => `${SESSION_COOKIE}=; Max-Age=0; ${cookieAttributes()}`;
