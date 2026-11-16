/**
 * Client/server contract.
 *
 * Describes every message the server can send over the WebSocket
 * to the client and provides runtime validation.
 * Both sides import it so they cannot disagree on the shape of the data.
 * The server uses the types when it builds a message and the client
 * uses parseServerMessage function to check a message before trusting it.
 */

// ---------------------------------------------------------------------------
// Data Types
// ---------------------------------------------------------------------------

/* Static part of a pair. Sent once in the snapshot, never changes. */
export interface PairInfo {
  symbol: string; //Name and unique id, e.g. "EUR/USD".
  decimals: number; //Decimal places to show: 3 for JPY pairs, 5 for the rest.
}

/* A single price for one currency pair at one exact moment, changes many times a sec */
export interface Quote {
  symbol: string;
  bid: number;
  ask: number;
  ts: number; //timestamp - the exact moment the server recorded that price in unix epoch ms
}

/* Spread, midpoint and direction are derived from bid and ask - single formula in the app here */
export const spread = (q: Pick<Quote, "bid" | "ask">): number => q.ask - q.bid;

export const mid = (q: Pick<Quote, "bid" | "ask">): number =>
  (q.bid + q.ask) / 2;

// ---------------------------------------------------------------------------
// Messages types
// ---------------------------------------------------------------------------
// seq (Sequence Number) is a counter the server increases by one for every message it sends over a connection.
// The client uses it to ignore duplicates (seq not higher than the last one applied)
// and to notice a gap (seq jumped by more than one).

/** First message on every connection: the full list of pairs and their current prices. */
export interface SnapshotMessage {
  type: "snapshot";
  seq: number;
  pairs: PairInfo[];
  quotes: Quote[];
}

/** Sent several times a second with only the quotes that changed since the last message. */
export interface UpdateMessage {
  type: "update";
  seq: number;
  quotes: Quote[];
}

export interface ErrorMessage {
  type: "error";
  code: string;
  message: string;
}

/** One point of the 60-second chart: a pair's midpoint at one moment. */
export interface HistoryPoint {
  ts: number; // epoch milliseconds
  mid: number;
}

/**
 * The reply to a HistoryRequest. It is an answer to a question, not part of
 * the price stream, so it carries no `seq`.
 */
export interface HistoryMessage {
  type: "history";
  symbol: string;
  points: HistoryPoint[]; // oldest first, at most one per second for the last 60 seconds
}

export type ServerMessage = SnapshotMessage | UpdateMessage | ErrorMessage | HistoryMessage;

// ---------------------------------------------------------------------------
// Messages (client -> server)
// ---------------------------------------------------------------------------

/** Asks for the recent midpoints of one pair. Sent when the details panel opens. */
export interface HistoryRequest {
  type: "history";
  symbol: string;
}

export type ClientMessage = HistoryRequest;

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

/**
 * WebSocket close code the server uses when it ends a connection because the
 * session is no longer valid (logged out or expired). Codes 4000-4999 are
 * reserved for applications; 4401 echoes HTTP 401. The client treats it as
 * "go back to the login screen", not as a network problem to retry.
 */
export const CLOSE_SESSION_ENDED = 4401;

/** Body of a successful POST /api/login and GET /api/session. */
export interface SessionResponse {
  username: string;
}

/** Body of every HTTP error the server returns. */
export interface ApiError {
  error: string; // stable, for code: "INVALID_CREDENTIALS", "UNAUTHENTICATED", ...
  message: string; // for people
}

// ---------------------------------------------------------------------------
// Runtime validation
// ---------------------------------------------------------------------------
// TypeScript types vanish at runtime, and data from a socket arrives as a string and
// after JSON.parse is unknown.  These guards do the actual checking.

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);

const isNonEmptyString = (x: unknown): x is string =>
  typeof x === "string" && x.length > 0;

const isSeq = (x: unknown): x is number =>
  Number.isSafeInteger(x) && (x as number) >= 0;

export function isPairInfo(x: unknown): x is PairInfo {
  return (
    isObject(x) &&
    isNonEmptyString(x.symbol) &&
    Number.isInteger(x.decimals) &&
    (x.decimals as number) >= 0 &&
    (x.decimals as number) <= 10
  );
}

/**
 * Number.isFinite rejects NaN, Infinity and anything that is not a number,
 * all of which `typeof bid === "number"` would let through or miss.
 * */
export function isQuote(x: unknown): x is Quote {
  if (!isObject(x) || !isNonEmptyString(x.symbol)) return false;
  const { bid, ask, ts } = x;
  return (
    Number.isFinite(bid) &&
    Number.isFinite(ask) &&
    Number.isFinite(ts) &&
    (bid as number) > 0 &&
    (ask as number) >= (bid as number) // the price rule: ask is never below bid
  );
}

const MAX_HISTORY_POINTS = 600; // far above the 60 expected; only guards against absurd replies
const MAX_SYMBOL_LENGTH = 20;

export function isHistoryPoint(x: unknown): x is HistoryPoint {
  return isObject(x) && Number.isFinite(x.ts) && Number.isFinite(x.mid) && (x.mid as number) > 0;
}

/**
 * Turns an already JSON-parsed value into a `ServerMessage`, or `null` if it
 * is not one. Never throws.
 *
 * A message is accepted or rejected as a whole. If one quote in a batch of
 * twenty is malformed, the other nineteen are not applied either: a bad batch
 * means something is wrong upstream, and half-applying it would leave the
 * watchlist in a state the server never sent.
 */
export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (!isObject(raw)) return null;

  switch (raw.type) {
    case "snapshot":
      if (!isSeq(raw.seq)) return null;
      if (!Array.isArray(raw.pairs) || !raw.pairs.every(isPairInfo))
        return null;
      if (!Array.isArray(raw.quotes) || !raw.quotes.every(isQuote)) return null;
      return {
        type: "snapshot",
        seq: raw.seq,
        pairs: raw.pairs,
        quotes: raw.quotes,
      };

    case "update":
      if (!isSeq(raw.seq)) return null;
      if (!Array.isArray(raw.quotes) || !raw.quotes.every(isQuote)) return null;
      return { type: "update", seq: raw.seq, quotes: raw.quotes };

    case "error":
      if (!isNonEmptyString(raw.code) || typeof raw.message !== "string")
        return null;
      return { type: "error", code: raw.code, message: raw.message };

    case "history":
      if (!isNonEmptyString(raw.symbol)) return null;
      if (!Array.isArray(raw.points) || raw.points.length > MAX_HISTORY_POINTS) return null;
      if (!raw.points.every(isHistoryPoint)) return null;
      return { type: "history", symbol: raw.symbol, points: raw.points };

    default:
      return null;
  }
}

/**
 * The server's counterpart of parseServerMessage: checks what a client sent.
 * The server trusts the browser no more than the browser trusts the server.
 */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isObject(raw)) return null;

  switch (raw.type) {
    case "history":
      if (!isNonEmptyString(raw.symbol) || raw.symbol.length > MAX_SYMBOL_LENGTH) return null;
      return { type: "history", symbol: raw.symbol };

    default:
      return null;
  }
}
