/* Connects the price socket to the watchlist, chart history, and auth state. */

import { useAuthStore } from "../store/authStore";
import { useWatchlistStore } from "../store/watchlistStore";
import { api } from "./api";
import { handleHistoryReply, initHistory } from "./history";
import { createPriceSocket } from "./priceSocket";
import { rowStore } from "./rows";

// Use the page host so Vite can proxy /ws in development.
const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;

const store = () => useWatchlistStore.getState();

const socket = createPriceSocket(url, {
  onStatus: (status) => store().setStatus(status),
  onSnapshot: (message) => {
    rowStore.applySnapshot(message.pairs, message.quotes);
    store().snapshotReceived();
  },
  onUpdate: (message) => rowStore.applyUpdate(message.quotes),
  onHistory: handleHistoryReply,
  onServerError: (message) => store().setServerError(message.message),
  onInvalidMessage: () => store().countInvalidMessage(),
  onSessionEnded: () => useAuthStore.getState().sessionEnded(),
  onConnectFailed: () => void checkSessionStillValid(),
});

initHistory(socket.send);

let pendingSessionCheck: symbol | null = null;

/**
 * The browser cannot tell why a WebSocket upgrade failed. Check over HTTP
 * so a 401 can send the user back to login while other failures keep retrying.
 */
async function checkSessionStillValid(): Promise<void> {
  if (pendingSessionCheck !== null) return;
  const check = Symbol();
  pendingSessionCheck = check;

  try {
    const result = await api.getSession();
    if (pendingSessionCheck !== check) return;
    if (!result.ok && result.status === 401) useAuthStore.getState().sessionEnded();
  } finally {
    if (pendingSessionCheck === check) pendingSessionCheck = null;
  }
}

export const retryFeedNow = socket.retryNow;

export function startFeed(): void {
  socket.connect();
  window.addEventListener("online", retryFeedNow);
}

export function stopFeed(): void {
  window.removeEventListener("online", retryFeedNow);
  socket.disconnect();
  pendingSessionCheck = null;
  // Clear data from the previous session.
  rowStore.clear();
  store().resetSession();
}
