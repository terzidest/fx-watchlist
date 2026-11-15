/**
 * Slow-changing UI state, held in Zustand so components re-render when it changes.
 *
 * Prices are deliberately not here: see lib/rows.ts.
 */

import { create } from "zustand";
import type { ConnectionStatus } from "../lib/priceSocket";

interface WatchlistState {
  status: ConnectionStatus;
  /** True once the first snapshot has arrived; the table has something to show. */
  hasData: boolean;
  /** Text of the last error the server reported, cleared when prices are live again. */
  serverError: string | null;
  /** How many incoming messages were thrown away as invalid. */
  invalidMessages: number;

  setStatus(status: ConnectionStatus): void;
  snapshotReceived(): void;
  setServerError(message: string): void;
  countInvalidMessage(): void;
}

export const useWatchlistStore = create<WatchlistState>((set) => ({
  status: "connecting",
  hasData: false,
  serverError: null,
  invalidMessages: 0,

  setStatus: (status) =>
    set((state) => ({
      status,
      // Being live again means the problem the server reported is over.
      serverError: status === "live" ? null : state.serverError,
    })),
  snapshotReceived: () => set({ hasData: true }),
  setServerError: (message) => set({ serverError: message }),
  countInvalidMessage: () => set((state) => ({ invalidMessages: state.invalidMessages + 1 })),
}));
