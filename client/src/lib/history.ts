/**
 * Chart history for the pair whose details panel is open.
 *
 * The server keeps the last 60 seconds of every pair. When a pair is selected
 * this module asks for them once, then keeps the line moving by itself: once a
 * second it adds the pair's current midpoint (which the table already has) and
 * drops points older than 60 seconds. Nothing extra is sent by the server
 * after the first reply, and nothing runs here while no panel is open.
 */

import {
  HISTORY_SECONDS,
  type ClientMessage,
  type HistoryMessage,
  type HistoryPoint,
} from "@fx/shared";
import { useWatchlistStore } from "../store/watchlistStore";
import { rowStore } from "./rows";

const WINDOW_MS = HISTORY_SECONDS * 1000; // how much history the chart shows
const SAMPLE_MS = 1000; // one new point a second, the same rate the server records at

type Send = (message: ClientMessage) => boolean;

let send: Send = () => false;
let sampler: ReturnType<typeof setInterval> | null = null;

const store = () => useWatchlistStore.getState();

/** Prices are current when the connection is live and the user has not paused. */
const isCurrent = (state: { status: string; paused: boolean }): boolean => state.status === "live" && !state.paused;

/** Keeps only the last 60 seconds. This is what bounds the history in the browser. */
const trim = (points: HistoryPoint[], now: number): HistoryPoint[] => points.filter((p) => p.ts >= now - WINDOW_MS);

function requestHistory(symbol: string): void {
  // If there is no live connection the request cannot be sent now. That is
  // fine: the subscription below asks again as soon as prices are current.
  send({ type: "history", symbol });
}

/** Adds the selected pair's current midpoint to its history. */
function sample(): void {
  const state = store();
  const { selectedSymbol, history } = state;
  // While prices are not current the chart stands still, like the table.
  if (!selectedSymbol || history === null || !isCurrent(state)) return;

  const row = rowStore.getRow(selectedSymbol);
  if (!row) return;

  const now = Date.now();
  state.setHistory(trim([...history, { ts: now, mid: row.mid }], now));
}

/** Called by the feed when the server answers a history request. */
export function handleHistoryReply(message: HistoryMessage): void {
  // A reply for a pair that is no longer selected (the user clicked on) is dropped.
  if (message.symbol !== store().selectedSymbol) return;
  store().setHistory(trim(message.points, Date.now()));
}

/**
 * Wires the history to the socket's send function and to the store. Called
 * once, by the feed.
 */
export function initHistory(sendToServer: Send): void {
  send = sendToServer;

  // React to the two things that matter, wherever they are changed from.
  useWatchlistStore.subscribe((state, previous) => {
    // 1. A different pair was selected, or the panel was closed.
    if (state.selectedSymbol !== previous.selectedSymbol) {
      if (sampler) clearInterval(sampler);
      sampler = null;

      if (state.selectedSymbol) {
        requestHistory(state.selectedSymbol);
        sampler = setInterval(sample, SAMPLE_MS);
      }
      return;
    }

    // 2. Prices became current again (reconnected, or resumed after a pause).
    //    The points collected before the gap no longer join up with now, so
    //    the server's own record replaces them.
    if (state.selectedSymbol && isCurrent(state) && !isCurrent(previous)) {
      requestHistory(state.selectedSymbol);
    }
  });
}
