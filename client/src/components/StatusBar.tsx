/**
 * The connection indicator in the header.
 *
 * Every state has its own icon and its own words, so it can be told apart
 * without relying on colour.
 */

import { useEffect, type ReactNode } from "react";
import { selectDisplayState, useWatchlistStore, type DisplayState } from "../store/watchlistStore";

const RECOVERED_VISIBLE_MS = 4000;

const Spinner = () => (
  <span
    aria-hidden
    className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
  />
);

const LiveDot = () => (
  <span aria-hidden className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-current motion-reduce:animate-none" />
);

const Glyph = ({ children }: { children: string }) => (
  <span aria-hidden className="text-sm leading-none">
    {children}
  </span>
);

const STATES: Record<DisplayState, { icon: ReactNode; label: string; className: string }> = {
  loading: { icon: <Spinner />, label: "Connecting…", className: "border-slate-600 text-slate-300" },
  live: { icon: <LiveDot />, label: "Live", className: "border-emerald-700 text-emerald-300" },
  paused: { icon: <Glyph>❚❚</Glyph>, label: "Paused", className: "border-amber-600 text-amber-300" },
  reconnecting: { icon: <Spinner />, label: "Reconnecting…", className: "border-amber-600 text-amber-300" },
  unavailable: { icon: <Glyph>⚠</Glyph>, label: "Connection unavailable", className: "border-rose-600 text-rose-300" },
  recovered: { icon: <Glyph>✓</Glyph>, label: "Connection restored", className: "border-emerald-700 text-emerald-300" },
};

export function StatusBar() {
  const display = useWatchlistStore(selectDisplayState);
  const recovered = useWatchlistStore((state) => state.recovered);
  const dismissRecovered = useWatchlistStore((state) => state.dismissRecovered);

  // "Connection restored" is news for a few seconds, then it is simply "Live".
  // The cleanup cancels the timer if the state changes or the component goes away first.
  useEffect(() => {
    if (!recovered) return;
    const timer = setTimeout(dismissRecovered, RECOVERED_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [recovered, dismissRecovered]);

  const { icon, label, className } = STATES[display];

  return (
    // role="status" makes screen readers announce the change without interrupting.
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-medium ${className}`}
    >
      {icon}
      <span>{label}</span>
    </div>
  );
}
