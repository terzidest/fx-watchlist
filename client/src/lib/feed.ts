/**
 * The live price feed: the one socket of the application, wired to the two
 * places its data goes. Prices go to the row store, connection state goes to
 * the Zustand store.
 */

import { useWatchlistStore } from "../store/watchlistStore";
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
  onServerError: (message) => store().setServerError(message.message),
  onInvalidMessage: () => store().countInvalidMessage(),
});

// When the machine gets its network back, do not wait out the retry delay.
const onOnline = (): void => socket.retryNow();

export function startFeed(): void {
  socket.connect();
  window.addEventListener("online", onOnline);
}

export function stopFeed(): void {
  window.removeEventListener("online", onOnline);
  socket.disconnect();
}

export const retryFeedNow = (): void => socket.retryNow();
