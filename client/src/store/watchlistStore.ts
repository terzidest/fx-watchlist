/* Tracks watchlist UI state. Live table prices are held in rows.ts. */

import type { HistoryPoint } from "@fx/shared";
import { create } from "zustand";
import { loadFavourites, saveFavourites } from "../lib/favourites";
import type { ConnectionStatus } from "../lib/priceSocket";
import { rowStore } from "../lib/rows";

interface WatchlistState {
  // ---------------------------------------------------------------------------
  // Connection
  // ---------------------------------------------------------------------------
  status: ConnectionStatus;
  /* Becomes true after the first snapshot. */
  hasData: boolean;
  /* When the live connection was lost, or null if there is no outage. */
  staleSince: number | null;
  /* True briefly after a lost connection comes back. */
  recovered: boolean;
  serverError: { message: string; at: number } | null;
  invalidMessages: number;

  // ---------------------------------------------------------------------------
  // View
  // ---------------------------------------------------------------------------
  paused: boolean;
  pausedAt: number | null;
  search: string;
  favouritesOnly: boolean;
  favourites: ReadonlySet<string>;
  favouritesNotSaved: boolean;
  selectedSymbol: string | null;
  /* Oldest first. Null until the selected pair's history arrives. */
  history: HistoryPoint[] | null;

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------
  setStatus(status: ConnectionStatus): void;
  snapshotReceived(): void;
  dismissRecovered(): void;
  setServerError(message: string): void;
  dismissServerError(): void;
  countInvalidMessage(): void;
  setPaused(paused: boolean): void;
  setSearch(search: string): void;
  setFavouritesOnly(value: boolean): void;
  toggleFavourite(symbol: string): void;
  /* Pass null to close the details panel. */
  selectPair(symbol: string | null): void;
  setHistory(points: HistoryPoint[]): void;
  /* Resets feed state while preserving browser favourites and their save warning. */
  resetSession(): void;
}

const initialSessionState = {
  status: "connecting",
  hasData: false,
  staleSince: null,
  recovered: false,
  serverError: null,
  invalidMessages: 0,

  paused: false,
  pausedAt: null,
  search: "",
  favouritesOnly: false,
  selectedSymbol: null,
  history: null,
} as const;

export const useWatchlistStore = create<WatchlistState>((set, get) => ({
  ...initialSessionState,
  favourites: loadFavourites(),
  favouritesNotSaved: false,

  setStatus: (status) =>
    set((state) => {
      if (status === state.status) return state;

      if (status === "live") {
        // Mark recovery only if a live connection was lost.
        return { status, staleSince: null, recovered: state.staleSince !== null };
      }
      // Keep the original disconnect time across retries.
      const staleSince = state.status === "live" ? Date.now() : state.staleSince;
      return { status, staleSince, recovered: false };
    }),

  snapshotReceived: () => set({ hasData: true }),
  dismissRecovered: () => set({ recovered: false }),
  setServerError: (message) => set({ serverError: { message, at: Date.now() } }),
  dismissServerError: () => set({ serverError: null }),
  countInvalidMessage: () => set((state) => ({ invalidMessages: state.invalidMessages + 1 })),

  setPaused: (paused) => {
    rowStore.setPaused(paused);
    set({ paused, pausedAt: paused ? Date.now() : null });
  },

  setSearch: (search) => set({ search }),
  setFavouritesOnly: (favouritesOnly) => set({ favouritesOnly }),

  toggleFavourite: (symbol) => {
    // Use a new Set so subscribers can detect the change.
    const favourites = new Set(get().favourites);
    if (!favourites.delete(symbol)) favourites.add(symbol);
    set({ favourites, favouritesNotSaved: !saveFavourites(favourites) });
  },

  // Clear the previous pair's chart when the selection changes.
  selectPair: (selectedSymbol) => set({ selectedSymbol, history: null }),
  setHistory: (history) => set({ history }),

  resetSession: () => set(initialSessionState),
}));

// ---------------------------------------------------------------------------
// Display selectors
// ---------------------------------------------------------------------------

export type DisplayState = "loading" | "live" | "paused" | "reconnecting" | "unavailable" | "recovered";

/* Connection problems take priority over pause and recovery. */
export function selectDisplayState(state: WatchlistState): DisplayState {
  if (state.status === "unavailable") return "unavailable";
  // Keep showing loading during retries before the first snapshot.
  if (state.status === "reconnecting") return state.hasData ? "reconnecting" : "loading";
  if (state.status === "connecting") return "loading";
  if (state.paused) return "paused";
  if (state.recovered) return "recovered";
  return "live";
}

export const selectIsStale = (state: WatchlistState): boolean => {
  const display = selectDisplayState(state);
  return state.hasData && (display === "reconnecting" || display === "unavailable" || display === "paused");
};
