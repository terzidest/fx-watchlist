/**
 * What the table area shows when there are no rows to show, and why.
 * Each case says what happened and offers the way out.
 */

import { retryFeedNow } from "../lib/feed";
import { useWatchlistStore } from "../store/watchlistStore";

export type EmptyReason = "no-results" | "no-favourites" | "unreachable";

const buttonClass =
  "rounded border border-slate-600 px-3 py-1.5 text-sm text-slate-100 hover:border-slate-400 " +
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400";

export function EmptyState({ reason }: { reason: EmptyReason }) {
  const search = useWatchlistStore((state) => state.search);
  const setSearch = useWatchlistStore((state) => state.setSearch);
  const setFavouritesOnly = useWatchlistStore((state) => state.setFavouritesOnly);

  const content = {
    "no-results": {
      icon: "⌕",
      title: `No pairs match "${search.trim()}"`,
      text: "Check the spelling, or search by a single currency such as EUR.",
      action: (
        <button type="button" className={buttonClass} onClick={() => setSearch("")}>
          Clear search
        </button>
      ),
    },
    "no-favourites": {
      icon: "☆",
      title: "No favourites yet",
      text: "Select the star next to a pair to add it here.",
      action: (
        <button type="button" className={buttonClass} onClick={() => setFavouritesOnly(false)}>
          Show all pairs
        </button>
      ),
    },
    unreachable: {
      icon: "⚠",
      title: "The price server cannot be reached",
      text: "No prices have been received yet. Still retrying in the background.",
      action: (
        <button type="button" className={buttonClass} onClick={retryFeedNow}>
          Retry now
        </button>
      ),
    },
  }[reason];

  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
      <span aria-hidden className="text-3xl text-slate-500">
        {content.icon}
      </span>
      <h2 className="text-base font-semibold text-slate-100">{content.title}</h2>
      <p className="mb-2 text-sm text-slate-400">{content.text}</p>
      {content.action}
    </div>
  );
}
