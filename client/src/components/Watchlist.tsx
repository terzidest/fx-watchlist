/**
 * The signed-in screen: header, controls and the price table.
 *
 * It owns the live feed's lifetime. The connection exists exactly as long as
 * this component is on screen, which is exactly as long as someone is signed in.
 */

import { useEffect } from "react";
import { startFeed, stopFeed } from "../lib/feed";
import { useAuthStore } from "../store/authStore";
import { useWatchlistStore } from "../store/watchlistStore";
import { Notices } from "./Notices";
import { PairDetails } from "./PairDetails";
import { StatusBar } from "./StatusBar";
import { Toolbar } from "./Toolbar";
import { WatchlistGrid } from "./WatchlistGrid";

export function Watchlist() {
  const username = useAuthStore((state) => state.username);
  const logout = useAuthStore((state) => state.logout);
  const logoutError = useAuthStore((state) => state.logoutError);
  const selectedSymbol = useWatchlistStore((state) => state.selectedSymbol);

  // Open the connection when this screen appears and close it when it goes
  // away (logout, or the session ending). In development React runs this twice
  // (StrictMode); the socket's own guard keeps that from creating two connections.
  useEffect(() => {
    startFeed();
    return stopFeed;
  }, []);

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      <header className="flex items-center gap-4 border-b border-slate-800 px-4 py-3">
        <h1 className="text-base font-semibold">FX Watchlist</h1>
        <div className="ml-auto flex items-center gap-4">
          <StatusBar />
          <span className="text-sm text-slate-400">
            Signed in as <span className="font-medium text-slate-200">{username}</span>
          </span>
          {logoutError && (
            <span role="alert" className="text-xs text-rose-300">
              ⚠ {logoutError}
            </span>
          )}
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded border border-slate-700 px-3 py-1 text-sm hover:border-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            Log out
          </button>
        </div>
      </header>

      <div className="flex flex-col gap-3 px-4 pt-3">
        <Toolbar />
        <Notices />
      </div>

      <main className="flex min-h-0 flex-1 gap-4 p-4 pt-3">
        {/* min-w-0 lets the table shrink to make room for the panel. */}
        <div className="min-w-0 flex-1">
          <WatchlistGrid />
        </div>
        {/* key: a different pair gets a fresh panel instead of reusing the old one's chart. */}
        {selectedSymbol && <PairDetails key={selectedSymbol} symbol={selectedSymbol} />}
      </main>
    </div>
  );
}
