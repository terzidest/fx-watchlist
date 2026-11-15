import { useEffect } from "react";
import { Notices } from "./components/Notices";
import { StatusBar } from "./components/StatusBar";
import { Toolbar } from "./components/Toolbar";
import { WatchlistGrid } from "./components/WatchlistGrid";
import { startFeed, stopFeed } from "./lib/feed";

export function App() {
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
        <StatusBar />
      </header>

      <div className="flex flex-col gap-3 px-4 pt-3">
        <Toolbar />
        <Notices />
      </div>

      <main className="min-h-0 flex-1 p-4 pt-3">
        <WatchlistGrid />
      </main>
    </div>
  );
}
