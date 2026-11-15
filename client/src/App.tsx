import { useEffect } from "react";
import { WatchlistGrid } from "./components/WatchlistGrid";
import { startFeed, stopFeed } from "./lib/feed";
import { useWatchlistStore } from "./store/watchlistStore";

export function App() {
  const status = useWatchlistStore((state) => state.status);

  // Open the connection when the app appears and close it when it goes away.
  // In development React runs this twice (StrictMode); the socket's own guard
  // is what keeps that from creating two connections.
  useEffect(() => {
    startFeed();
    return stopFeed;
  }, []);

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      <header className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <h1 className="text-base font-semibold">FX Watchlist</h1>
        {/* Placeholder: the real status bar comes in the next step. */}
        <span className="text-sm text-slate-400">Status: {status}</span>
      </header>
      <main className="min-h-0 flex-1 p-4">
        <WatchlistGrid />
      </main>
    </div>
  );
}
