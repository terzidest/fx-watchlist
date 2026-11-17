/* Routes used by the watchlist's demo controls. */

import { Router } from "express";
import type { WsLayer } from "./wsServer";

const MAX_OUTAGE_SECONDS = 60;

export function createDebugRoutes(ws: WsLayer): Router {
  const router = Router();

  /* Optionally refuse new connections for the requested outage duration. */
  router.post("/drop-connections", (req, res) => {
    const raw = req.query.seconds ?? "0";
    const seconds = typeof raw === "string" ? Number(raw) : NaN;

    if (!Number.isFinite(seconds) || seconds < 0 || seconds > MAX_OUTAGE_SECONDS) {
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

  router.post("/server-error", (_req, res) => {
    const affected = ws.simulateServerError();
    console.log(`[debug] simulated a server error for ${affected} client(s)`);
    res.json({ affected });
  });

  return router;
}
