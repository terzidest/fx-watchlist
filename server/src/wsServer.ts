/* Streams prices and serves chart history over WebSockets. */

import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import {
  CLOSE_SESSION_ENDED,
  parseClientMessage,
  type ErrorMessage,
  type HistoryMessage,
  type Quote,
  type SnapshotMessage,
  type UpdateMessage,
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

interface ClientState {
  sessionId: string; // the login session this connection belongs to
  seq: number; // last sequence number sent on this connection
  isAlive: boolean; // set to false at each ping, back to true when the pong arrives
  unsubscribe: () => void; // removes this client's listener from the engine
}

export interface WsLayer {
  readonly clientCount: number;
  /* Disconnects all clients and refuses new connections for the demo outage. */
  dropConnections(refuseForMs: number): number;
  /* Closes the connections that belong to one session. Called on logout. */
  closeSession(sessionId: string): void;
  /* Sends every client through the server error path for the demo. */
  simulateServerError(): number;
  /* Closes everything for shutdown. */
  close(): void;
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

export function attachWsServer(
  server: Server,
  engine: PriceEngine,
  sessions: SessionStore,
): WsLayer {
  // Handle upgrades directly so we can reject them with an HTTP status.
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_INCOMING_BYTES,
  });
  const clients = new Map<WebSocket, ClientState>();
  let refuseUntil = 0; // epoch ms, new connections are refused until then

  const removeClient = (ws: WebSocket): void => {
    const state = clients.get(ws);
    if (!state) return;
    state.unsubscribe();
    clients.delete(ws);
  };

  // ---------------------------------------------------------------------------
  // Sending
  // ---------------------------------------------------------------------------

  const sendUpdate = (
    ws: WebSocket,
    state: ClientState,
    changed: Quote[],
  ): void => {
    if (ws.readyState !== WebSocket.OPEN) return;

    // Disconnect slow clients so they resync from a fresh snapshot.
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      console.warn(
        `[ws] client too slow (${ws.bufferedAmount} bytes queued), disconnecting`,
      );
      ws.terminate();
      return;
    }

    try {
      const update: UpdateMessage = {
        type: "update",
        seq: ++state.seq,
        quotes: changed,
      };
      ws.send(JSON.stringify(update));
    } catch (err) {
      failClient(ws, err);
    }
  };

  const failClient = (ws: WebSocket, err: unknown): void => {
    console.error("[ws] unexpected error while serving a client:", err);
    const message: ErrorMessage = {
      type: "error",
      code: "INTERNAL",
      message:
        "The server hit an unexpected problem and closed the connection.",
    };
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // The error message is best effort.
    }
    ws.close(CLOSE_INTERNAL_ERROR, "internal error");
  };

  // ---------------------------------------------------------------------------
  // Messages from a client
  // ---------------------------------------------------------------------------

  /* Bad history requests get an error reply so the price stream can continue. */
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
      if (!request)
        return reject("BAD_REQUEST", "The request was not understood.");

      const points = engine.getHistory(request.symbol);
      if (!points)
        return reject(
          "UNKNOWN_SYMBOL",
          `There is no pair called ${request.symbol}.`,
        );

      const reply: HistoryMessage = {
        type: "history",
        symbol: request.symbol,
        points,
      };
      ws.send(JSON.stringify(reply));
    } catch (err) {
      failClient(ws, err);
    }
  };

  // ---------------------------------------------------------------------------
  // A new connection
  // ---------------------------------------------------------------------------

  wss.on(
    "connection",
    (ws: WebSocket, _req: IncomingMessage, session: Session) => {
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
      ws.on("close", () => removeClient(ws));

      try {
        // Send the snapshot and subscribe synchronously so no tick slips between them.
        const snapshot: SnapshotMessage = {
          type: "snapshot",
          seq: state.seq,
          pairs: engine.getPairs(),
          quotes: engine.getSnapshot(),
        };
        ws.send(JSON.stringify(snapshot));
        state.unsubscribe = engine.subscribe((changed) =>
          sendUpdate(ws, state, changed),
        );
      } catch (err) {
        failClient(ws, err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Accepting or refusing the upgrade
  // ---------------------------------------------------------------------------

  const onUpgrade = (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): void => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;

    if (path !== WS_PATH) return rejectUpgrade(socket, 404, "Not Found");
    if (Date.now() < refuseUntil)
      return rejectUpgrade(socket, 503, "Service Unavailable");

    // Check the Origin host before accepting a cookie-authenticated upgrade.
    if (!isOriginHostAllowed(req)) {
      console.warn(
        `[ws] upgrade refused: origin ${req.headers.origin} does not match host ${req.headers.host}`,
      );
      return rejectUpgrade(socket, 403, "Forbidden");
    }

    // Every upgrade needs a valid session, even without an Origin header.
    const session = sessions.fromCookieHeader(req.headers.cookie);
    if (!session) return rejectUpgrade(socket, 401, "Unauthorized");

    wss.handleUpgrade(req, socket, head, (ws) =>
      wss.emit("connection", ws, req, session),
    );
  };
  server.on("upgrade", onUpgrade);

  // ---------------------------------------------------------------------------
  // Heartbeat
  // ---------------------------------------------------------------------------

  /* Check for peers that missed the last ping and sessions that ended after upgrade. */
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

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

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
        if (state.sessionId === sessionId)
          ws.close(CLOSE_SESSION_ENDED, "session ended");
      }
    },

    simulateServerError() {
      const affected = clients.size;
      for (const ws of [...clients.keys()])
        failClient(ws, new Error("Simulated server error (debug endpoint)"));
      return affected;
    },

    close() {
      clearInterval(heartbeat);
      server.off("upgrade", onUpgrade);
      for (const ws of clients.keys()) {
        removeClient(ws);
        ws.close(CLOSE_GOING_AWAY, "server shutting down");
      }
      wss.close();
    },
  };
}

function isOriginHostAllowed(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false; // an Origin header that is not a URL
  }
}

function rejectUpgrade(socket: Duplex, status: number, reason: string): void {
  socket.write(
    `HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  );
  socket.destroy();
}
