/**
 * WebSocket layer: connects browsers to the price engine.
 *
 * For every client it sends one snapshot, then one update per engine tick,
 * and it removes all trace of the client when the connection ends.
 */

import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import {
  CLOSE_SESSION_ENDED,
  parseClientMessage,
  type ErrorMessage,
  type HistoryMessage,
  type Quote,
  type SnapshotMessage,
} from "@fx/shared";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import type { PriceEngine } from "./priceEngine";
import type { Session, SessionStore } from "./sessions";

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const WS_PATH = "/ws";
const HEARTBEAT_MS = 15_000; // how often every client is pinged
const MAX_BUFFERED_BYTES = 1_000_000; // unsent data allowed per client before it counts as too slow
const MAX_INCOMING_BYTES = 1024; // clients have nothing big to say, so anything larger is refused

// WebSocket close codes (RFC 6455) used by this server.
const CLOSE_GOING_AWAY = 1001; // the server is shutting down
const CLOSE_INTERNAL_ERROR = 1011;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** What the server remembers about one connected client. */
interface ClientState {
  sessionId: string; // the login session this connection belongs to
  seq: number; // last sequence number sent on this connection
  isAlive: boolean; // set to false at each ping, back to true when the pong arrives
  unsubscribe: () => void; // removes this client's listener from the engine
}

/** What the rest of the server can do with the WebSocket layer. */
export interface WsLayer {
  readonly clientCount: number;
  /** Cuts every connection and, for `refuseForMs`, turns away new ones. Used to simulate an outage. */
  dropConnections(refuseForMs: number): number;
  /** Closes the connections that belong to one session. Called on logout. */
  closeSession(sessionId: string): void;
  /** Makes every client go through the "unexpected server error" path. Used to demonstrate that state. */
  simulateServerError(): number;
  /** Closes everything for shutdown. */
  close(): void;
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

export function attachWsServer(server: Server, engine: PriceEngine, sessions: SessionStore): WsLayer {
  // `noServer` means we handle the HTTP "upgrade" request ourselves (below),
  // which is where a connection can be refused before it becomes a WebSocket.
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_INCOMING_BYTES });
  const clients = new Map<WebSocket, ClientState>();
  let refuseUntil = 0; // epoch ms; new connections are refused until then

  // --- Serialise once per tick ---------------------------------------------
  // Every client's listener receives the very same `changed` array for a tick.
  // Remembering the JSON of the last array seen means 50 clients cost one
  // JSON.stringify, not 50.
  let lastBatch: Quote[] | null = null;
  let lastBatchJson = "";
  const serialiseBatch = (changed: Quote[]): string => {
    if (changed !== lastBatch) {
      lastBatch = changed;
      lastBatchJson = JSON.stringify(changed);
    }
    return lastBatchJson;
  };

  // --- Removing a client -----------------------------------------------------
  // The single place where client-specific work stops. Safe to call twice.
  const removeClient = (ws: WebSocket): void => {
    const state = clients.get(ws);
    if (!state) return;
    state.unsubscribe();
    clients.delete(ws);
  };

  // --- Sending ---------------------------------------------------------------
  const sendUpdate = (ws: WebSocket, state: ClientState, changed: Quote[]): void => {
    if (ws.readyState !== WebSocket.OPEN) return;

    // Backpressure: `bufferedAmount` is data handed to the socket that the
    // client has not taken yet. If it keeps growing the client cannot keep up,
    // and queuing more would only use memory. Skipping updates instead would
    // leave the client showing stale prices without knowing, so the connection
    // is cut: the client reconnects and starts again from a fresh snapshot.
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      console.warn(`[ws] client too slow (${ws.bufferedAmount} bytes queued), disconnecting`);
      ws.terminate();
      return;
    }

    try {
      state.seq += 1;
      // Built by hand so the shared quotes JSON can be reused; the shape is
      // `UpdateMessage` from the contract.
      ws.send(`{"type":"update","seq":${state.seq},"quotes":${serialiseBatch(changed)}}`);
    } catch (err) {
      failClient(ws, err);
    }
  };

  /** Something unexpected broke for this client: log it, tell the client, close. */
  const failClient = (ws: WebSocket, err: unknown): void => {
    console.error("[ws] unexpected error while serving a client:", err);
    const message: ErrorMessage = {
      type: "error",
      code: "INTERNAL",
      message: "The server hit an unexpected problem. Reconnecting.",
    };
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // The socket is already unusable; closing it below is all that is left.
    }
    ws.close(CLOSE_INTERNAL_ERROR, "internal error");
  };

  // --- Messages from a client --------------------------------------------------
  // The only thing a client can ask for is the chart history of one pair.
  // Whatever arrives is checked before it is used. A bad request gets an error
  // reply and the connection stays open: one malformed message is not a reason
  // to cut off the price stream. (Messages over 1 KB never get this far; the
  // WebSocket library closes the connection, see `maxPayload` above.)
  const handleClientMessage = (ws: WebSocket, data: RawData): void => {
    const reject = (code: string, message: string): void => {
      console.warn(`[ws] rejected client message: ${code}`);
      const reply: ErrorMessage = { type: "error", code, message };
      ws.send(JSON.stringify(reply));
    };

    try {
      let raw: unknown;
      try {
        raw = JSON.parse(data.toString());
      } catch {
        return reject("BAD_REQUEST", "The request was not valid JSON.");
      }

      const request = parseClientMessage(raw);
      if (!request) return reject("BAD_REQUEST", "The request was not understood.");

      const points = engine.getHistory(request.symbol);
      if (!points) return reject("UNKNOWN_SYMBOL", `There is no pair called ${request.symbol}.`);

      const reply: HistoryMessage = { type: "history", symbol: request.symbol, points };
      ws.send(JSON.stringify(reply));
    } catch (err) {
      failClient(ws, err);
    }
  };

  // --- A new connection ------------------------------------------------------
  wss.on("connection", (ws: WebSocket, _req: IncomingMessage, session: Session) => {
    const state: ClientState = {
      sessionId: session.id,
      seq: 0,
      isAlive: true,
      unsubscribe: () => {},
    };
    clients.set(ws, state);

    ws.on("pong", () => {
      state.isAlive = true;
    });
    ws.on("message", (data) => handleClientMessage(ws, data));
    ws.on("error", (err) => {
      console.error("[ws] socket error:", err.message);
    });
    // "close" fires for every way a connection can end (client left, network
    // dropped, terminate() called), so cleanup lives only here.
    ws.on("close", () => removeClient(ws));

    try {
      // The snapshot is seq 0. Reading the snapshot and subscribing happen in
      // the same synchronous block, so no tick can slip in between them: the
      // client can never miss an update or get one that predates its snapshot.
      const snapshot: SnapshotMessage = {
        type: "snapshot",
        seq: state.seq,
        pairs: engine.getPairs(),
        quotes: engine.getSnapshot(),
      };
      ws.send(JSON.stringify(snapshot));
      state.unsubscribe = engine.subscribe((changed) => sendUpdate(ws, state, changed));
    } catch (err) {
      failClient(ws, err);
    }
  });

  // --- Accepting or refusing the upgrade -------------------------------------
  // A WebSocket starts life as an HTTP request asking to "upgrade". Refusing
  // here costs almost nothing and lets us answer with a normal HTTP status.
  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;

    if (path !== WS_PATH) return rejectUpgrade(socket, 404, "Not Found");
    if (Date.now() < refuseUntil) return rejectUpgrade(socket, 503, "Service Unavailable");

    // Browsers attach cookies to a WebSocket request from any website, and the
    // same-origin policy does not apply to WebSockets. Without this check a
    // page on another site could open a socket here using the visitor's
    // session. A request with no Origin header is not from a browser page, and
    // still needs a valid session below.
    if (!isSameOrigin(req)) {
      console.warn(`[ws] upgrade refused: origin ${req.headers.origin} does not match host ${req.headers.host}`);
      return rejectUpgrade(socket, 403, "Forbidden");
    }

    // No valid session, no socket. The snapshot and the live updates both
    // travel on this connection, so this one check protects all price data.
    const session = sessions.fromCookieHeader(req.headers.cookie);
    if (!session) return rejectUpgrade(socket, 401, "Unauthorized");

    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req, session));
  };
  server.on("upgrade", onUpgrade);

  // --- Heartbeat ---------------------------------------------------------------
  // A client whose network vanished never says goodbye, so its socket would
  // stay "open" forever. Each round, any client that did not answer the
  // previous ping is terminated; everyone else is pinged again.
  //
  // The same round checks that each client's session still exists. The upgrade
  // check only runs once, when the connection is made; without this, a session
  // that expires would keep receiving prices for as long as the tab stays open.
  const heartbeat = setInterval(() => {
    for (const [ws, state] of clients) {
      if (!sessions.get(state.sessionId)) {
        ws.close(CLOSE_SESSION_ENDED, "session ended");
        continue;
      }
      if (!state.isAlive) {
        console.warn("[ws] client did not answer the heartbeat, disconnecting");
        ws.terminate();
        continue;
      }
      state.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_MS);

  // --- Public API --------------------------------------------------------------
  return {
    get clientCount() {
      return clients.size;
    },

    dropConnections(refuseForMs) {
      refuseUntil = Date.now() + refuseForMs;
      const dropped = clients.size;
      // terminate() cuts the connection without a closing handshake, which is
      // what a real network failure looks like from the browser.
      for (const ws of clients.keys()) ws.terminate();
      return dropped;
    },

    closeSession(sessionId) {
      for (const [ws, state] of clients) {
        if (state.sessionId === sessionId) ws.close(CLOSE_SESSION_ENDED, "session ended");
      }
    },

    simulateServerError() {
      const affected = clients.size;
      for (const ws of [...clients.keys()]) failClient(ws, new Error("Simulated server error (debug endpoint)"));
      return affected;
    },

    close() {
      clearInterval(heartbeat);
      server.off("upgrade", onUpgrade);
      for (const ws of clients.keys()) {
        removeClient(ws); // stop engine work now, without waiting for the close event
        ws.close(CLOSE_GOING_AWAY, "server shutting down");
      }
      wss.close();
    },
  };
}

/** True if the page that opened the socket was served from this same host, or if no page did. */
function isSameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false; // an Origin header that is not a URL
  }
}

/** Answers an upgrade request with a plain HTTP error and closes the socket. */
function rejectUpgrade(socket: Duplex, status: number, reason: string): void {
  socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}
