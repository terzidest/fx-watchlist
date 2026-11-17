/* Assembles the signed-in screen and manages the live feed's lifetime. */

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

  useEffect(() => {
    startFeed();
    return stopFeed;
  }, []);

  return (
    // Allow page scrolling below the desktop breakpoint.
    <div className="flex min-h-dvh flex-col bg-slate-950 text-slate-100 xl:h-dvh">
      <header className="flex flex-wrap items-center gap-4 border-b border-slate-800 px-4 py-3">
        <h1 className="text-base font-semibold">FX Watchlist</h1>
        <div className="ml-auto flex flex-wrap items-center gap-4">
          <StatusBar />
          <span className="text-sm text-slate-400">
            Signed in as <span className="font-medium text-slate-200">{username}</span>
          </span>
          {logoutError && (
            <span role="alert" className="text-xs text-rose-300">
              <span aria-hidden>⚠ </span>
              {logoutError}
            </span>
          )}
          <button
            type="button"
            onClick={() => void logout()}
            className={
              "rounded border border-slate-700 px-3 py-1 text-sm hover:border-slate-500 " +
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
            }
          >
            Log out
          </button>
        </div>
      </header>

      <div className="flex flex-col gap-3 px-4 pt-3">
        <Toolbar />
        <Notices />
      </div>

      {/* The details panel sits beside the table from xl, and below it otherwise. */}
      <main className="flex min-h-0 flex-1 flex-col gap-4 p-4 pt-3 xl:flex-row">
        {/* min-w-0 lets the table shrink to make room for the panel. */}
        {/* The 1166px layout cap keeps prices grouped. Resized columns can scroll within it. */}
        <div
          className={
            "h-[65dvh] min-h-[360px] min-w-0 " +
            "xl:h-auto xl:min-h-0 xl:max-w-[1166px] xl:flex-1"
          }
        >
          <WatchlistGrid />
        </div>
        {/* Remount the chart when the selected pair changes. */}
        {selectedSymbol && <PairDetails key={selectedSymbol} symbol={selectedSymbol} />}
      </main>
    </div>
  );
}
