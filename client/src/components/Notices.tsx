/**
 * Full-width notices between the toolbar and the table.
 *
 * The status pill in the header says what the state is; a notice explains what
 * it means for the numbers on screen and offers the way out. Nothing is shown
 * while everything is normal.
 */

import type { ReactNode } from "react";
import { retryFeedNow } from "../lib/feed";
import { formatTime } from "../lib/format";
import { selectDisplayState, useWatchlistStore } from "../store/watchlistStore";

type Tone = "warning" | "error";

const TONES: Record<Tone, string> = {
  warning: "border-amber-700/60 bg-amber-950/40 text-amber-100",
  error: "border-rose-700/60 bg-rose-950/40 text-rose-100",
};

const buttonClass =
  "rounded border border-current px-2 py-0.5 text-xs font-medium hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400";

function Notice({ tone, icon, children, action }: { tone: Tone; icon: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={`flex items-center gap-3 rounded border px-3 py-2 text-sm ${TONES[tone]}`}>
      <span aria-hidden>{icon}</span>
      <p className="flex-1">{children}</p>
      {action}
    </div>
  );
}

export function Notices() {
  const display = useWatchlistStore(selectDisplayState);
  const hasData = useWatchlistStore((state) => state.hasData);
  const staleSince = useWatchlistStore((state) => state.staleSince);
  const pausedAt = useWatchlistStore((state) => state.pausedAt);
  const serverError = useWatchlistStore((state) => state.serverError);
  const favouritesNotSaved = useWatchlistStore((state) => state.favouritesNotSaved);
  const setPaused = useWatchlistStore((state) => state.setPaused);
  const dismissServerError = useWatchlistStore((state) => state.dismissServerError);

  const lostAt = staleSince ? ` Connection lost at ${formatTime(staleSince)}.` : "";

  return (
    // Errors are announced immediately by screen readers (role="alert" inside), the rest politely.
    <div className="flex flex-col gap-2 empty:hidden" aria-live="polite">
      {serverError && (
        <div role="alert">
          <Notice
            tone="error"
            icon="⚠"
            action={
              <button type="button" className={buttonClass} onClick={dismissServerError}>
                Dismiss
              </button>
            }
          >
            <strong>Server error at {formatTime(serverError.at)}:</strong> {serverError.message}
          </Notice>
        </div>
      )}

      {display === "reconnecting" && hasData && (
        <Notice tone="warning" icon="↻">
          <strong>Prices are not live.</strong>
          {lostAt} The values below are the last ones received. Reconnecting automatically.
        </Notice>
      )}

      {display === "unavailable" && hasData && (
        <Notice
          tone="error"
          icon="⚠"
          action={
            <button type="button" className={buttonClass} onClick={retryFeedNow}>
              Retry now
            </button>
          }
        >
          <strong>The price server cannot be reached.</strong>
          {lostAt} The values below are out of date. Still retrying in the background.
        </Notice>
      )}

      {display === "paused" && (
        <Notice
          tone="warning"
          icon="❚❚"
          action={
            <button type="button" className={buttonClass} onClick={() => setPaused(false)}>
              Resume
            </button>
          }
        >
          <strong>Updates are paused.</strong> The table shows prices as of{" "}
          {pausedAt ? formatTime(pausedAt) : "the moment you paused"}. Newer prices are still being received.
        </Notice>
      )}

      {favouritesNotSaved && (
        <Notice tone="warning" icon="⚠">
          <strong>Favourites could not be saved in this browser.</strong> They will work until the page is refreshed.
        </Notice>
      )}
    </div>
  );
}
