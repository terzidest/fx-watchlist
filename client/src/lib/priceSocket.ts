/**
 * The WebSocket connection to the price server.
 *
 * Plain TypeScript with no React in it. It opens the socket, checks every
 * message against the contract, reconnects when the connection is lost and
 * reports what happens through the handlers it is given. It does not know
 * what a table or a store is.
 */

import {
  CLOSE_SESSION_ENDED,
  parseServerMessage,
  type ClientMessage,
  type ErrorMessage,
  type HistoryMessage,
  type SnapshotMessage,
  type UpdateMessage,
} from "@fx/shared";

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const RETRY_BASE_MS = 500; // first retry delay; doubles on every failure
const RETRY_MAX_MS = 10_000; // delays stop growing here
const UNAVAILABLE_AFTER = 5; // failed attempts in a row before the status says "unavailable"
const SILENCE_MS = 5000; // the server sends ~10 messages a second, so 5s of nothing means the link is dead

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ConnectionStatus =
  | "connecting" // first attempt, nothing received yet
  | "live" // snapshot received, updates flowing
  | "reconnecting" // connection lost, retrying
  | "unavailable"; // several retries failed; still retrying, more slowly

export interface PriceSocketHandlers {
  onStatus(status: ConnectionStatus): void;
  onSnapshot(message: SnapshotMessage): void;
  onUpdate(message: UpdateMessage): void;
  /** The reply to a history request. */
  onHistory(message: HistoryMessage): void;
  /** The server reported a problem on its side. */
  onServerError(message: ErrorMessage): void;
  /** A message failed validation and was thrown away. */
  onInvalidMessage(): void;
  /** The server closed the connection because the session is no longer valid. Nothing is retried. */
  onSessionEnded(): void;
  /**
   * A connection attempt ended before any snapshot arrived. The browser does
   * not say why (a refused login looks the same as a dead server), so the
   * owner of the socket can use this moment to find out.
   */
  onConnectFailed(): void;
}

export interface PriceSocket {
  connect(): void;
  disconnect(): void;
  /** Skips the current wait and tries again immediately. */
  retryNow(): void;
  /** Sends a request to the server. Returns false if there is no live connection to send it on. */
  send(message: ClientMessage): boolean;
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

export function createPriceSocket(url: string, handlers: PriceSocketHandlers): PriceSocket {
  let socket: WebSocket | null = null; // the one current socket, or null between attempts
  let wanted = false; // true between connect() and disconnect()
  let failures = 0; // attempts in a row that ended without a snapshot
  let lastSeq = -1; // seq of the last message applied; -1 means no snapshot yet
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;
  let invalidCount = 0;

  const clearTimers = (): void => {
    if (retryTimer) clearTimeout(retryTimer);
    if (silenceTimer) clearTimeout(silenceTimer);
    retryTimer = null;
    silenceTimer = null;
  };

  /** (Re)starts the countdown that fires if the server goes quiet. */
  const armSilenceTimer = (): void => {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      console.warn(`[socket] nothing received for ${SILENCE_MS} ms, reconnecting`);
      abandonSocket();
    }, SILENCE_MS);
  };

  const open = (): void => {
    // The guard that makes duplicate connections impossible: while a socket
    // exists, no second one is created, whoever asks.
    if (socket || !wanted) return;

    const ws = new WebSocket(url);
    socket = ws;
    lastSeq = -1;
    armSilenceTimer(); // also covers an attempt that hangs without ever opening

    ws.onmessage = (event) => {
      if (ws !== socket) return; // a late event from a socket we already gave up on
      armSilenceTimer();
      handleMessage(event.data);
    };

    ws.onclose = (event) => {
      if (ws !== socket) return;
      console.warn(`[socket] closed (code ${event.code}${event.reason ? `, ${event.reason}` : ""})`);
      socket = null;

      if (event.code === CLOSE_SESSION_ENDED) {
        // Not a network problem: retrying would only be refused again.
        wanted = false;
        clearTimers();
        handlers.onSessionEnded();
        return;
      }

      const hadSnapshot = lastSeq >= 0;
      scheduleRetry();
      if (!hadSnapshot) handlers.onConnectFailed();
    };

    // The browser gives no detail in an error event, and a close event always
    // follows it, so the reaction lives in onclose.
    ws.onerror = () => {};
  };

  /** Gives up on the current socket (dead, or out of sync) and schedules a new attempt. */
  const abandonSocket = (): void => {
    const ws = socket;
    if (!ws) return;
    socket = null; // from here its late events are ignored by the `ws !== socket` checks
    ws.close();
    scheduleRetry();
  };

  const scheduleRetry = (): void => {
    clearTimers();
    if (!wanted) return;

    failures += 1;
    handlers.onStatus(failures > UNAVAILABLE_AFTER ? "unavailable" : "reconnecting");

    // Exponential backoff: 0.5s, 1s, 2s, 4s, 8s, then 10s. The random factor
    // (jitter) spreads clients out, so after a server restart they do not all
    // reconnect in the same instant.
    const backoff = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (failures - 1));
    const delay = backoff * (0.75 + Math.random() * 0.5);
    retryTimer = setTimeout(open, delay);
  };

  const handleMessage = (data: unknown): void => {
    let raw: unknown;
    try {
      raw = JSON.parse(String(data));
    } catch {
      return rejectMessage("not JSON");
    }

    const message = parseServerMessage(raw);
    if (!message) return rejectMessage("does not match the contract");

    switch (message.type) {
      case "snapshot":
        lastSeq = message.seq;
        failures = 0; // a snapshot is the proof that the connection works
        handlers.onSnapshot(message);
        handlers.onStatus("live");
        return;

      case "update":
        if (lastSeq < 0) return rejectMessage("update before snapshot");
        if (message.seq <= lastSeq) return; // duplicate or out of date: ignore
        if (message.seq !== lastSeq + 1) {
          // Something was missed, so the prices on screen can no longer be
          // trusted. Start again from a fresh snapshot.
          console.warn(`[socket] gap in sequence (${lastSeq} -> ${message.seq}), resyncing`);
          return abandonSocket();
        }
        lastSeq = message.seq;
        handlers.onUpdate(message);
        return;

      case "history":
        handlers.onHistory(message);
        return;

      case "error":
        console.error(`[socket] server error ${message.code}: ${message.message}`);
        handlers.onServerError(message);
        return;
    }
  };

  const rejectMessage = (reason: string): void => {
    invalidCount += 1;
    // Log the first one and then every 50th, so a broken server cannot flood the console.
    if (invalidCount === 1 || invalidCount % 50 === 0) {
      console.warn(`[socket] ignored invalid message (${reason}); ${invalidCount} so far`);
    }
    handlers.onInvalidMessage();
  };

  return {
    connect() {
      if (wanted) return;
      wanted = true;
      failures = 0;
      handlers.onStatus("connecting");
      open();
    },

    disconnect() {
      wanted = false;
      clearTimers();
      const ws = socket;
      socket = null;
      ws?.close();
    },

    retryNow() {
      if (!wanted || socket) return; // nothing to do if already connected or connecting
      clearTimers();
      open();
    },

    send(message) {
      // Only once the snapshot has arrived: before that the connection is not
      // established as far as the application is concerned.
      if (!socket || socket.readyState !== WebSocket.OPEN || lastSeq < 0) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
  };
}
