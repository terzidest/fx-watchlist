/**
 * Debug endpoints for the reviewer. Not part of the product.
 */

import { Router } from "express";
import type { WsLayer } from "./wsServer";

const MAX_OUTAGE_SECONDS = 60;

export function createDebugRoutes(ws: WsLayer): Router {
  const router = Router();

  /**
   * POST /api/debug/drop-connections?seconds=10
   *
   * Cuts every live WebSocket. With `seconds`, new connections are also
   * refused for that long, so the client can be seen reconnecting and failing
   * before it recovers. Without it, clients reconnect straight away.
   */
  router.post("/drop-connections", (req, res) => {
    const raw = req.query.seconds ?? "0";
    const seconds = Number(raw);

    if (typeof raw !== "string" || !Number.isFinite(seconds) || seconds < 0 || seconds > MAX_OUTAGE_SECONDS) {
      res.status(400).json({
        error: "BAD_REQUEST",
        message: `"seconds" must be a number between 0 and ${MAX_OUTAGE_SECONDS}.`,
      });
      return;
    }

    const dropped = ws.dropConnections(seconds * 1000);
    console.log(`[debug] dropped ${dropped} connection(s), refusing new ones for ${seconds}s`);
    res.json({ dropped, refusingForSeconds: seconds });
  });

  /**
   * POST /api/debug/server-error
   *
   * Sends every client an `error` message and closes its connection, exactly
   * as the server does when something unexpected breaks while serving it.
   */
  router.post("/server-error", (_req, res) => {
    const affected = ws.simulateServerError();
    console.log(`[debug] simulated a server error for ${affected} client(s)`);
    res.json({ affected });
  });

  return router;
}
