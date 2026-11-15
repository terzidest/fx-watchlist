/**
 * Controls above the table: search, favourites filter and pause.
 */

import { Toggle } from "radix-ui";
import { useWatchlistStore } from "../store/watchlistStore";
import { DemoMenu } from "./DemoMenu";

const controlClass =
  "rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 hover:border-slate-500 " +
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400";

// A pressed toggle is filled and also changes its symbol and wording, so it is not told apart by colour alone.
const pressedClass = "data-[state=on]:border-sky-500 data-[state=on]:bg-sky-950 data-[state=on]:text-sky-100";

export function Toolbar() {
  const search = useWatchlistStore((state) => state.search);
  const favouritesOnly = useWatchlistStore((state) => state.favouritesOnly);
  const paused = useWatchlistStore((state) => state.paused);
  const setSearch = useWatchlistStore((state) => state.setSearch);
  const setFavouritesOnly = useWatchlistStore((state) => state.setFavouritesOnly);
  const setPaused = useWatchlistStore((state) => state.setPaused);

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative">
        <input
          type="text"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search pairs, e.g. EUR or usdjpy"
          aria-label="Search currency pairs"
          autoComplete="off"
          spellCheck={false}
          className={`${controlClass} w-72 pr-8 placeholder:text-slate-500`}
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch("")}
            aria-label="Clear search"
            className="absolute inset-y-0 right-0 px-2.5 text-slate-400 hover:text-slate-100"
          >
            ✕
          </button>
        )}
      </div>

      {/* Radix Toggle sets aria-pressed for screen readers and data-state for styling. */}
      <Toggle.Root
        pressed={favouritesOnly}
        onPressedChange={setFavouritesOnly}
        className={`${controlClass} ${pressedClass}`}
      >
        {favouritesOnly ? "★ Showing favourites only" : "☆ Favourites only"}
      </Toggle.Root>

      <Toggle.Root pressed={paused} onPressedChange={setPaused} className={`${controlClass} ${pressedClass}`}>
        {paused ? "▶ Resume updates" : "❚❚ Pause updates"}
      </Toggle.Root>

      <div className="ml-auto">
        <DemoMenu />
      </div>
    </div>
  );
}
