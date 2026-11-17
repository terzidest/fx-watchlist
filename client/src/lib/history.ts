/* Requests and samples chart history for the selected pair. */

import {
  HISTORY_SECONDS,
  type ClientMessage,
  type HistoryMessage,
  type HistoryPoint,
} from "@fx/shared";
import { useWatchlistStore } from "../store/watchlistStore";
import { rowStore } from "./rows";

const WINDOW_MS = HISTORY_SECONDS * 1000;
const SAMPLE_MS = 1000; // Match the server's sampling interval.

type Send = (message: ClientMessage) => boolean;

let send: Send = () => false;
let sampler: ReturnType<typeof setInterval> | null = null;

const store = () => useWatchlistStore.getState();

const isCurrent = (state: { status: string; paused: boolean }): boolean => state.status === "live" && !state.paused;

const trimHistory = (points: HistoryPoint[], now: number): HistoryPoint[] => points.filter((p) => p.ts >= now - WINDOW_MS);

function requestHistory(symbol: string): void {
  // Retry when prices become current if the socket cannot send yet.
  send({ type: "history", symbol });
}

function sample(): void {
  const state = store();
  const { selectedSymbol, history } = state;
  if (!selectedSymbol || history === null || !isCurrent(state)) return;

  const row = rowStore.getRow(selectedSymbol);
  if (!row) return;

  const now = Date.now();
  state.setHistory(trimHistory([...history, { ts: now, mid: row.mid }], now));
}

export function handleHistoryReply(message: HistoryMessage): void {
  // Ignore replies for a pair that is no longer selected.
  if (message.symbol !== store().selectedSymbol) return;
  store().setHistory(trimHistory(message.points, Date.now()));
}

/* Initializes the history subscription once when the feed module loads. */
export function initHistory(sendToServer: Send): void {
  send = sendToServer;

  useWatchlistStore.subscribe((state, previous) => {
    if (state.selectedSymbol !== previous.selectedSymbol) {
      if (sampler) clearInterval(sampler);
      sampler = null;

      if (state.selectedSymbol) {
        requestHistory(state.selectedSymbol);
        sampler = setInterval(sample, SAMPLE_MS);
      }
      return;
    }

    // Refetch after reconnect or resume to fill the gap with server history.
    if (state.selectedSymbol && isCurrent(state) && !isCurrent(previous)) {
      requestHistory(state.selectedSymbol);
    }
  });
}
