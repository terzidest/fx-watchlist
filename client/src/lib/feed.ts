/**
 * The live price feed: the one socket of the application, wired to the two
 * places its data goes. Prices go to the row store, connection state goes to
 * the Zustand store.
 */

import { useAuthStore } from "../store/authStore";
import { useWatchlistStore } from "../store/watchlistStore";
import { api } from "./api";
import { handleHistoryReply, initHistory } from "./history";
import { createPriceSocket } from "./priceSocket";
import { rowStore } from "./rows";

// Same host as the page. In development the Vite dev server forwards /ws to
// the Express server, so there is no hardcoded port here.
const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;

// getState() reads the store from outside React; no component is involved.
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

// The chart history needs to send requests; it gets the socket's send function
// rather than the socket itself.
initHistory((message) => socket.send(message));

/**
 * A refused WebSocket looks the same to the browser whether the server is down
 * or the session is gone. Asking the session endpoint tells them apart: a 401
 * means the user has to sign in again, so there is no point in retrying.
 * Any other outcome (including no answer) leaves the normal retry running.
 */
let checkingSession = false;
async function checkSessionStillValid(): Promise<void> {
  if (checkingSession) return; // one question at a time
  checkingSession = true;
  try {
    const result = await api.getSession();
    if (!result.ok && result.status === 401) useAuthStore.getState().sessionEnded();
  } finally {
    checkingSession = false;
  }
}

// When the machine gets its network back, do not wait out the retry delay.
const onOnline = (): void => socket.retryNow();

export function startFeed(): void {
  socket.connect();
  window.addEventListener("online", onOnline);
}

export function stopFeed(): void {
  window.removeEventListener("online", onOnline);
  socket.disconnect();
  // Leave nothing behind: the next person to sign in must not see, even for a
  // moment, prices or errors from this session.
  rowStore.clear();
  store().resetSession();
}

export const retryFeedNow = (): void => socket.retryNow();
