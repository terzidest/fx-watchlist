/**
 * The price table.
 *
 * React renders this component once. After that, rows reach the grid through
 * its API (see the RowSink below), not through props, so a price change never
 * causes a React render.
 */

import {
  AllCommunityModule,
  ModuleRegistry,
  colorSchemeDark,
  themeQuartz,
  type ColDef,
  type GridApi,
  type GridReadyEvent,
  type IRowNode,
  type ValueFormatterParams,
} from "ag-grid-community";
import { AgGridReact, type CustomCellRendererProps } from "ag-grid-react";
import { useCallback, useEffect, useState } from "react";
import { formatTime, normaliseSymbol } from "../lib/format";
import { rowStore, type Direction, type Row } from "../lib/rows";
import { selectIsStale, useWatchlistStore } from "../store/watchlistStore";
import { EmptyState, type EmptyReason } from "./EmptyState";

// AG Grid is split into modules; this registers the free ones, once.
ModuleRegistry.registerModules([AllCommunityModule]);

const theme = themeQuartz.withPart(colorSchemeDark).withParams({
  backgroundColor: "#020617", // Tailwind slate-950, same as the page
  fontSize: 13,
  rowHeight: 30, // dense: about 25 rows on a laptop screen
  headerHeight: 34,
  valueChangeValueHighlightBackgroundColor: "rgba(56, 189, 248, 0.16)", // the tint on a changed cell
});

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

/** Shows a price with the number of decimals its pair uses. */
const formatPrice = (params: ValueFormatterParams<Row, number>): string =>
  params.value == null || !params.data ? "" : params.value.toFixed(params.data.decimals);

// Arrow and word together, so direction never depends on colour alone.
const DIRECTION: Record<Direction, { label: string; className: string }> = {
  up: { label: "▲ Up", className: "text-emerald-400" },
  down: { label: "▼ Down", className: "text-rose-400" },
  none: { label: "–", className: "text-slate-500" },
};

/**
 * The Movement cell. A small component, so the text and its colour are always
 * rendered together and can never disagree, even for a moment.
 */
function DirectionCell({ value }: CustomCellRendererProps<Row, Direction>) {
  const direction = DIRECTION[value ?? "none"];
  return <span className={direction.className}>{direction.label}</span>;
}

/**
 * The star in front of each pair. It reads its own pair's favourite state from
 * the store, so starring one pair re-renders that one cell and nothing else.
 */
function FavouriteCell({ data }: CustomCellRendererProps<Row>) {
  const symbol = data?.symbol ?? "";
  const isFavourite = useWatchlistStore((state) => state.favourites.has(symbol));
  const toggleFavourite = useWatchlistStore((state) => state.toggleFavourite);

  return (
    <button
      type="button"
      onClick={() => toggleFavourite(symbol)}
      // aria-pressed tells assistive technology whether the star is on; the
      // shape (filled or outlined) tells everyone else, without relying on colour.
      aria-pressed={isFavourite}
      aria-label={isFavourite ? `Remove ${symbol} from favourites` : `Add ${symbol} to favourites`}
      title={isFavourite ? "Remove from favourites" : "Add to favourites"}
      className={`h-full w-full text-base leading-none hover:text-amber-200 ${isFavourite ? "text-amber-300" : "text-slate-500"}`}
    >
      {isFavourite ? "★" : "☆"}
    </button>
  );
}

/**
 * The pair name, as a button that opens the details panel. A real button, so
 * it can be reached and pressed from the keyboard. Like the star, it reads
 * only its own pair's state, so selecting a pair re-renders two cells.
 */
function PairCell({ data }: CustomCellRendererProps<Row>) {
  const symbol = data?.symbol ?? "";
  const isSelected = useWatchlistStore((state) => state.selectedSymbol === symbol);
  const selectPair = useWatchlistStore((state) => state.selectPair);

  return (
    <button
      type="button"
      // Clicking the open pair again closes its panel.
      onClick={() => selectPair(isSelected ? null : symbol)}
      aria-expanded={isSelected}
      title={isSelected ? "Hide details" : "Show 60-second chart"}
      className={`h-full w-full text-left font-medium hover:underline ${isSelected ? "text-sky-300" : ""}`}
    >
      {/* The marker shows which pair the panel belongs to without relying on colour. */}
      <span aria-hidden className="inline-block w-4">
        {isSelected ? "▸" : ""}
      </span>
      {symbol}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------

// Right-aligned digits of equal width, so numbers line up and do not shift as they change.
const NUMERIC = "text-right tabular-nums";

const priceColumn = (
  field: "bid" | "ask" | "spread" | "mid",
  headerName: string,
  flashOnChange: boolean,
): ColDef<Row> => ({
  field,
  headerName,
  valueFormatter: formatPrice,
  cellClass: `${NUMERIC} live-value`,
  headerClass: "ag-right-aligned-header",
  enableCellChangeFlash: flashOnChange, // brief tint when the value changes
});

const columnDefs: ColDef<Row>[] = [
  {
    colId: "favourite",
    headerName: "",
    headerTooltip: "Favourite",
    cellRenderer: FavouriteCell,
    cellClass: "p-0",
    flex: 0,
    width: 44,
    minWidth: 44,
    sortable: false,
    resizable: false,
  },
  { field: "symbol", headerName: "Pair", cellRenderer: PairCell, sort: "asc" },
  priceColumn("bid", "Bid", true),
  priceColumn("ask", "Ask", true),
  priceColumn("spread", "Spread", true),
  // Mid moves whenever bid or ask does, so flashing it too would only add noise.
  priceColumn("mid", "Mid", false),
  { field: "direction", headerName: "Movement", cellRenderer: DirectionCell, cellClass: "live-value" },
  {
    field: "ts",
    headerName: "Updated",
    valueFormatter: (params) => (params.value == null ? "" : formatTime(params.value)),
    cellClass: `${NUMERIC} text-slate-400 live-value`,
    headerClass: "ag-right-aligned-header",
  },
];

const defaultColDef: ColDef<Row> = { flex: 1, minWidth: 110, sortable: true, resizable: true };

// The grid finds the row to update by this id, instead of by its position.
const getRowId = (params: { data: Row }): string => params.data.symbol;

// ---------------------------------------------------------------------------
// Filtering
// ---------------------------------------------------------------------------
// Search and "favourites only" are one filter that the grid applies to rows it
// already has, so prices keep updating underneath whatever is hidden. These
// functions read the store directly: the grid calls them, not React.

const isExternalFilterPresent = (): boolean => {
  const { search, favouritesOnly } = useWatchlistStore.getState();
  return favouritesOnly || normaliseSymbol(search) !== "";
};

const doesExternalFilterPass = (node: IRowNode<Row>): boolean => {
  if (!node.data) return false;
  const { search, favouritesOnly, favourites } = useWatchlistStore.getState();
  if (favouritesOnly && !favourites.has(node.data.symbol)) return false;
  // "eurusd", "eur/usd" and "EUR usd" all match EUR/USD.
  return normaliseSymbol(node.data.symbol).includes(normaliseSymbol(search));
};

// The component's own empty states (below) replace the grid's generic "No Rows To Show".
const SUPPRESSED_OVERLAYS = ["noRows", "noMatchingRows"] as const;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function WatchlistGrid() {
  const hasData = useWatchlistStore((state) => state.hasData);
  const status = useWatchlistStore((state) => state.status);
  const isStale = useWatchlistStore(selectIsStale);
  const search = useWatchlistStore((state) => state.search);
  const favouritesOnly = useWatchlistStore((state) => state.favouritesOnly);
  const favourites = useWatchlistStore((state) => state.favourites);

  const [api, setApi] = useState<GridApi<Row> | null>(null);
  const [visibleRows, setVisibleRows] = useState(0);

  // The grid tells us when its API exists; keeping it in state lets the
  // effects below react to it.
  const onGridReady = useCallback((event: GridReadyEvent<Row>) => setApi(event.api), []);

  // Connect the row store to the grid. From here on rows are pushed straight
  // into the grid. The returned function is the cleanup: it disconnects the
  // row store, so it never calls a grid that no longer exists. Doing this in
  // an effect (not inside onGridReady) is what makes it survive StrictMode,
  // which runs every effect, its cleanup, and the effect again.
  useEffect(() => {
    if (!api) return;
    return rowStore.attach({
      reset: (rows) => {
        if (!api.isDestroyed()) api.setGridOption("rowData", rows);
      },
      update: (rows) => {
        if (!api.isDestroyed()) api.applyTransaction({ update: rows });
      },
    });
  }, [api]);

  // When the search, the toggle or the favourites change, ask the grid to run
  // the filter again.
  useEffect(() => {
    if (api && !api.isDestroyed()) api.onFilterChanged();
  }, [api, search, favouritesOnly, favourites]);

  // Fired by the grid whenever its rows change. Setting the same number again
  // does not re-render, so this is cheap even though prices update constantly.
  const onModelUpdated = useCallback(() => {
    if (api && !api.isDestroyed()) setVisibleRows(api.getDisplayedRowCount());
  }, [api]);

  // Which empty state applies, if any.
  let emptyReason: EmptyReason | null = null;
  if (!hasData) {
    if (status === "unavailable") emptyReason = "unreachable";
  } else if (visibleRows === 0) {
    emptyReason = normaliseSymbol(search) !== "" ? "no-results" : "no-favourites";
  }

  return (
    // "is-stale" dims the live values (see index.css) while they are not current.
    <div className={`relative h-full w-full ${isStale ? "is-stale" : ""}`}>
      <AgGridReact<Row>
        theme={theme}
        columnDefs={columnDefs}
        defaultColDef={defaultColDef}
        getRowId={getRowId}
        onGridReady={onGridReady}
        onModelUpdated={onModelUpdated}
        isExternalFilterPresent={isExternalFilterPresent}
        doesExternalFilterPass={doesExternalFilterPass}
        loading={!hasData && status !== "unavailable"}
        suppressOverlays={[...SUPPRESSED_OVERLAYS]}
        animateRows={false} // rows sliding around on every re-sort would hurt readability
        // A changed cell is tinted for a moment, then fades. Kept short and
        // faint on purpose: with many prices moving every second, a long or
        // strong flash would turn the table into a blinking wall.
        cellFlashDuration={80}
        cellFadeDuration={220}
        suppressCellFocus
      />

      {emptyReason && (
        // Covers the table body but leaves the column headers visible.
        <div className="absolute inset-x-0 bottom-0 top-[35px]">
          <EmptyState reason={emptyReason} />
        </div>
      )}
    </div>
  );
}
