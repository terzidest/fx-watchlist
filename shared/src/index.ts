/** Types and runtime validation shared by the client and server. */

// ---------------------------------------------------------------------------
// Data Types
// ---------------------------------------------------------------------------

/* Static part of a pair. Sent once in the snapshot, never changes. */
export interface PairInfo {
  symbol: string; // name and unique id, e.g. "EUR/USD"
  decimals: number; // decimal places to show: 3 for JPY pairs, 5 for the rest
}

export interface Quote {
  symbol: string;
  bid: number;
  ask: number;
  ts: number; // when the server recorded this price, in epoch milliseconds
}

/* Derived values are calculated here, not sent over the wire. */
export const spread = (q: Pick<Quote, "bid" | "ask">): number => q.ask - q.bid;

export const mid = (q: Pick<Quote, "bid" | "ask">): number =>
  (q.bid + q.ask) / 2;

// ---------------------------------------------------------------------------
// Messages (server -> client)
// ---------------------------------------------------------------------------
// seq starts at 0 with the snapshot and goes up by one with every update on
// that connection. It lets the client ignore duplicates and notice a gap, in
// which case it reconnects for a fresh snapshot.

/* First message on every connection: all pairs and their current prices. */
export interface SnapshotMessage {
  type: "snapshot";
  seq: number;
  pairs: PairInfo[];
  quotes: Quote[];
}

/* Only the quotes that changed since the previous message. */
export interface UpdateMessage {
  type: "update";
  seq: number;
  quotes: Quote[];
}

/* The server failed, or the client sent a request it could not answer. */
export interface ErrorMessage {
  type: "error";
  code: string; // stable, for code: "BAD_REQUEST", "UNKNOWN_SYMBOL", ...
  message: string; // for people
}

export interface HistoryPoint {
  ts: number; // epoch milliseconds
  mid: number;
}

/* Reply to a HistoryRequest. Not part of the price stream, so it has no seq. */
export interface HistoryMessage {
  type: "history";
  symbol: string;
  points: HistoryPoint[]; // oldest first, one per second, at most 60
}

export type ServerMessage =
  | SnapshotMessage
  | UpdateMessage
  | ErrorMessage
  | HistoryMessage;

// ---------------------------------------------------------------------------
// Messages (client -> server)
// ---------------------------------------------------------------------------

export interface HistoryRequest {
  type: "history";
  symbol: string;
}

export type ClientMessage = HistoryRequest;

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

/* An ended session sends the client back to login instead of retrying. */
export const CLOSE_SESSION_ENDED = 4401;

/* Body of a successful POST /api/login and GET /api/session. */
export interface SessionResponse {
  username: string;
}

/* Body of every HTTP error the server returns. */
export interface ApiError {
  error: string; // stable, for code: "INVALID_CREDENTIALS", "UNAUTHENTICATED", ...
  message: string; // for people
}

// ---------------------------------------------------------------------------
// Runtime validation
// ---------------------------------------------------------------------------
// Types do not exist at runtime, so data from the network is checked here.

export const HISTORY_SECONDS = 60;
const MAX_SYMBOL_LENGTH = 20;

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);

const isNonEmptyString = (x: unknown): x is string =>
  typeof x === "string" && x.length > 0;

const isSeq = (x: unknown): x is number =>
  Number.isSafeInteger(x) && (x as number) >= 0;

function isPairInfo(x: unknown): x is PairInfo {
  return (
    isObject(x) &&
    isNonEmptyString(x.symbol) &&
    Number.isInteger(x.decimals) &&
    (x.decimals as number) >= 0 &&
    (x.decimals as number) <= 10
  );
}

/* Number.isFinite also rejects NaN and Infinity, which a typeof check would not. */
function isQuote(x: unknown): x is Quote {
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

function isHistoryPoint(x: unknown): x is HistoryPoint {
  return (
    isObject(x) &&
    Number.isFinite(x.ts) &&
    Number.isFinite(x.mid) &&
    (x.mid as number) > 0
  );
}

/**
 * A message is accepted or rejected as a whole: applying the valid half of a
 * bad batch would leave the watchlist in a state the server never sent.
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
      if (!Array.isArray(raw.points) || raw.points.length > HISTORY_SECONDS)
        return null;
      if (!raw.points.every(isHistoryPoint)) return null;
      return { type: "history", symbol: raw.symbol, points: raw.points };

    default:
      return null;
  }
}

export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isObject(raw) || raw.type !== "history") return null;
  if (!isNonEmptyString(raw.symbol)) return null;
  if (raw.symbol.length > MAX_SYMBOL_LENGTH) return null;
  return { type: "history", symbol: raw.symbol };
}
