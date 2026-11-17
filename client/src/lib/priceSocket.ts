/* Manages the price WebSocket and its reconnect attempts. */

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

const RETRY_BASE_MS = 500;
const RETRY_MAX_MS = 10_000;
const UNAVAILABLE_AFTER = 5;
const SILENCE_MS = 5000;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ConnectionStatus =
  | "connecting"
  | "live"
  | "reconnecting"
  | "unavailable";

interface PriceSocketHandlers {
  onStatus(status: ConnectionStatus): void;
  onSnapshot(message: SnapshotMessage): void;
  onUpdate(message: UpdateMessage): void;
  onHistory(message: HistoryMessage): void;
  onServerError(message: ErrorMessage): void;
  onInvalidMessage(): void;
  onSessionEnded(): void;
  /* Called when a socket closes before receiving its first snapshot. */
  onConnectFailed(): void;
}

interface PriceSocket {
  connect(): void;
  disconnect(): void;
  /* Skips the current retry delay. */
  retryNow(): void;
  /* Returns false until an open socket has received a snapshot. */
  send(message: ClientMessage): boolean;
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

export function createPriceSocket(url: string, handlers: PriceSocketHandlers): PriceSocket {
  let socket: WebSocket | null = null;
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

  const armSilenceTimer = (): void => {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      console.warn(`[socket] nothing received for ${SILENCE_MS} ms, reconnecting`);
      abandonSocket();
    }, SILENCE_MS);
  };

  const open = (): void => {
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
        wanted = false;
        clearTimers();
        handlers.onSessionEnded();
        return;
      }

      const hadSnapshot = lastSeq >= 0;
      scheduleRetry();
      if (!hadSnapshot) handlers.onConnectFailed();
    };
  };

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

    const backoff = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (failures - 1));
    // Add jitter so clients do not all reconnect at once.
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
          // A sequence gap requires a fresh snapshot.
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
      if (!wanted || socket) return;
      clearTimers();
      open();
    },

    send(message) {
      if (!socket || socket.readyState !== WebSocket.OPEN || lastSeq < 0) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
  };
}
