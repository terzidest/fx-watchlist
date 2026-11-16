/**
 * The details panel: a 60-second chart of one pair's midpoint.
 *
 * It sits beside the table instead of covering it, so the user can inspect one
 * pair without losing sight of the rest.
 */

import { AllCommunityModule, ModuleRegistry, type AgCartesianChartOptions } from "ag-charts-community";
import { AgCharts } from "ag-charts-react";
import { useEffect, useMemo } from "react";
import { formatTime } from "../lib/format";
import { rowStore } from "../lib/rows";
import { selectIsStale, useWatchlistStore } from "../store/watchlistStore";

// AG Charts is split into modules, like AG Grid; this registers the free ones, once.
ModuleRegistry.registerModules([AllCommunityModule]);

/** One labelled figure under the chart. */
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-400">{label}</dt>
      <dd className="text-sm font-medium tabular-nums text-slate-100">{value}</dd>
    </div>
  );
}

export function PairDetails({ symbol }: { symbol: string }) {
  const history = useWatchlistStore((state) => state.history);
  const isStale = useWatchlistStore(selectIsStale);
  const selectPair = useWatchlistStore((state) => state.selectPair);

  // The number of decimals is fixed per pair, so reading it once per render is enough.
  const decimals = rowStore.getRow(symbol)?.decimals ?? 5;

  // Escape closes the panel. The listener exists only while the panel does:
  // the cleanup removes it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") selectPair(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectPair]);

  // Rebuilt only when the points change (once a second), not on every render.
  const options = useMemo<AgCartesianChartOptions>(
    () => ({
      data: history ?? [],
      background: { fill: "transparent" },
      theme: "ag-default-dark",
      animation: { enabled: false }, // a line that re-animates every second is a distraction
      padding: { top: 8, right: 8, bottom: 4, left: 4 },
      series: [
        {
          type: "line",
          xKey: "ts",
          yKey: "mid",
          yName: "Mid",
          stroke: "#38bdf8",
          strokeWidth: 1.5,
          marker: { enabled: false },
          tooltip: {
            renderer: ({ datum }) => ({
              title: formatTime(datum.ts),
              data: [{ label: "Mid", value: Number(datum.mid).toFixed(decimals) }],
            }),
          },
        },
      ],
      axes: {
        x: { type: "time", label: { format: "%H:%M:%S" }, nice: false },
        y: { type: "number", label: { formatter: ({ value }) => Number(value).toFixed(decimals) } },
      },
    }),
    [history, decimals],
  );

  // Figures derived from the same points the chart draws.
  const stats = useMemo(() => {
    if (!history || history.length === 0) return null;
    const mids = history.map((point) => point.mid);
    const first = history[0]!;
    const last = history[history.length - 1]!;
    const change = last.mid - first.mid;
    return {
      last: last.mid,
      high: Math.max(...mids),
      low: Math.min(...mids),
      change,
      seconds: Math.round((last.ts - first.ts) / 1000),
      // Arrow and sign, so the direction of the change is not carried by colour.
      changeLabel:
        change === 0 ? "– 0" : `${change > 0 ? "▲ +" : "▼ −"}${Math.abs(change).toFixed(decimals)}`,
    };
  }, [history, decimals]);

  return (
    <aside
      aria-label={`Details for ${symbol}`}
      className="flex h-full w-[400px] shrink-0 flex-col rounded-lg border border-slate-800 bg-slate-900/40"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
        <div>
          <h2 className="text-base font-semibold">{symbol}</h2>
          <p className="text-xs text-slate-400">Midpoint, last 60 seconds</p>
        </div>
        <button
          type="button"
          onClick={() => selectPair(null)}
          aria-label={`Close details for ${symbol}`}
          title="Close (Esc)"
          className="rounded px-2 py-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
        >
          ✕
        </button>
      </div>

      {history === null ? (
        <p role="status" className="flex flex-1 items-center justify-center gap-2 text-sm text-slate-400">
          <span
            aria-hidden
            className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
          />
          Loading history…
        </p>
      ) : history.length < 2 ? (
        <p className="flex flex-1 items-center justify-center px-6 text-center text-sm text-slate-400">
          Not enough history yet. The chart appears after a couple of seconds.
        </p>
      ) : (
        // Dimmed while prices are not current, exactly like the table's values.
        <div className={`flex min-h-0 flex-1 flex-col ${isStale ? "opacity-45" : ""}`}>
          <div className="min-h-0 flex-1 px-2 pt-2">
            <AgCharts options={options} style={{ height: "100%", width: "100%" }} />
          </div>

          {stats && (
            <>
              <dl className="grid grid-cols-4 gap-3 border-t border-slate-800 px-4 py-3">
                <Stat label="Mid" value={stats.last.toFixed(decimals)} />
                <Stat label="High" value={stats.high.toFixed(decimals)} />
                <Stat label="Low" value={stats.low.toFixed(decimals)} />
                <Stat label="Change" value={stats.changeLabel} />
              </dl>
              <p className="px-4 pb-3 text-xs text-slate-500">
                {isStale
                  ? "Not live. The chart resumes when prices do."
                  : stats.seconds < 55
                    ? `Showing the last ${stats.seconds} seconds; fills to 60.`
                    : "Updates once a second."}
              </p>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
