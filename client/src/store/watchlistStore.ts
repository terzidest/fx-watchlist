/**
 * Slow-changing UI state, held in Zustand so components re-render when it changes.
 *
 * Prices are deliberately not here: see lib/rows.ts.
 */

import type { HistoryPoint } from "@fx/shared";
import { create } from "zustand";
import { loadFavourites, saveFavourites } from "../lib/favourites";
import type { ConnectionStatus } from "../lib/priceSocket";
import { rowStore } from "../lib/rows";

interface WatchlistState {
  // --- Connection -----------------------------------------------------------
  status: ConnectionStatus;
  /** True once the first snapshot has arrived; the table has something to show. */
  hasData: boolean;
  /** When the connection was lost, or null while prices are live. */
  staleSince: number | null;
  /** True for a few seconds after a lost connection comes back. */
  recovered: boolean;
  /** The last error the server reported. Stays until the user dismisses it. */
  serverError: { message: string; at: number } | null;
  /** How many incoming messages were thrown away as invalid. */
  invalidMessages: number;

  // --- View -------------------------------------------------------------------
  paused: boolean;
  pausedAt: number | null;
  search: string;
  favouritesOnly: boolean;
  favourites: ReadonlySet<string>;
  /** True if the browser refused to store the favourites. */
  favouritesNotSaved: boolean;
  /** The pair whose details panel is open, or null. */
  selectedSymbol: string | null;
  /** Chart points of the selected pair, oldest first. Null while they are being fetched. */
  history: HistoryPoint[] | null;

  // --- Actions ----------------------------------------------------------------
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
  /** Opens the details panel for a pair, or closes it with null. */
  selectPair(symbol: string | null): void;
  setHistory(points: HistoryPoint[]): void;
  /** Back to the starting state when the feed stops. Favourites are kept: they belong to the browser. */
  resetSession(): void;
}

export const useWatchlistStore = create<WatchlistState>((set, get) => ({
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
  favourites: loadFavourites(),
  favouritesNotSaved: false,
  selectedSymbol: null,
  history: null,

  setStatus: (status) =>
    set((state) => {
      if (status === state.status) return state;

      if (status === "live") {
        // "Recovered" only if a live connection had been lost before. The very
        // first connection is just "live".
        return { status, staleSince: null, recovered: state.staleSince !== null };
      }
      // Leaving "live" is the moment prices stop being current. Later changes
      // (reconnecting -> unavailable) keep that original time.
      const staleSince = state.status === "live" ? Date.now() : state.staleSince;
      return { status, staleSince, recovered: false };
    }),

  snapshotReceived: () => set({ hasData: true }),
  dismissRecovered: () => set({ recovered: false }),
  setServerError: (message) => set({ serverError: { message, at: Date.now() } }),
  dismissServerError: () => set({ serverError: null }),
  countInvalidMessage: () => set((state) => ({ invalidMessages: state.invalidMessages + 1 })),

  setPaused: (paused) => {
    rowStore.setPaused(paused); // freeze or release the table itself
    set({ paused, pausedAt: paused ? Date.now() : null });
  },

  setSearch: (search) => set({ search }),
  setFavouritesOnly: (favouritesOnly) => set({ favouritesOnly }),

  toggleFavourite: (symbol) => {
    // A new Set every time: Zustand notices changes by comparing references.
    const favourites = new Set(get().favourites);
    if (!favourites.delete(symbol)) favourites.add(symbol);
    set({ favourites, favouritesNotSaved: !saveFavourites(favourites) });
  },

  // Selecting a pair always clears the previous pair's points, so the panel
  // never shows one pair's chart under another pair's name.
  selectPair: (selectedSymbol) => set({ selectedSymbol, history: null }),
  setHistory: (history) => set({ history }),

  resetSession: () =>
    set({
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
    }),
}));

// ---------------------------------------------------------------------------
// The one state the user is shown
// ---------------------------------------------------------------------------

export type DisplayState = "loading" | "live" | "paused" | "reconnecting" | "unavailable" | "recovered";

/**
 * Several facts (connection status, paused, recovered) are reduced to a single
 * state here, in priority order, so every component that shows it agrees.
 * A connection problem outranks "paused": it is the more important thing to know.
 */
export function selectDisplayState(state: WatchlistState): DisplayState {
  if (state.status === "unavailable") return "unavailable";
  // Before the first snapshot there is nothing to "re"-connect to: retries
  // during the very first connection are still shown as connecting.
  if (state.status === "reconnecting") return state.hasData ? "reconnecting" : "loading";
  if (state.status === "connecting") return "loading";
  if (state.paused) return "paused";
  if (state.recovered) return "recovered";
  return "live";
}

/** True when the prices on screen are not the current ones. */
export const selectIsStale = (state: WatchlistState): boolean => {
  const display = selectDisplayState(state);
  return state.hasData && (display === "reconnecting" || display === "unavailable" || display === "paused");
};
