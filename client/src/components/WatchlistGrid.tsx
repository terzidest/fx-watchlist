/* Displays live price rows through the AG Grid API. */

import {
  AllCommunityModule,
  ModuleRegistry,
  colorSchemeDark,
  themeQuartz,
  type CellClickedEvent,
  type ColDef,
  type GridApi,
  type GridReadyEvent,
  type IRowNode,
  type ModelUpdatedEvent,
  type ValueFormatterParams,
} from "ag-grid-community";
import { AgGridReact, type CustomCellRendererProps } from "ag-grid-react";
import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { formatTime, normaliseSymbol } from "../lib/format";
import { rowStore, type Direction, type Row } from "../lib/rows";
import { selectIsStale, useWatchlistStore } from "../store/watchlistStore";
import { EmptyState, type EmptyReason } from "./EmptyState";

ModuleRegistry.registerModules([AllCommunityModule]);

const theme = themeQuartz.withPart(colorSchemeDark).withParams({
  backgroundColor: "#020617", // Tailwind slate-950, same as the page
  fontFamily: "inherit", // the page's font, not the theme's own
  fontSize: 13,
  foregroundColor: "#e2e8f0", // slate-200: softer than pure white on a dark page
  headerTextColor: "#94a3b8", // slate-400: headers label the data, they are not data
  headerFontSize: 12,
  headerFontWeight: 500,
  rowHeight: 30,
  headerHeight: 34,
  valueChangeValueHighlightBackgroundColor: "transparent", // see FLASH below
});

// ---------------------------------------------------------------------------
// Formatting and cells
// ---------------------------------------------------------------------------

const formatPrice = (params: ValueFormatterParams<Row, number>): string =>
  params.value == null || !params.data ? "" : params.value.toFixed(params.data.decimals);

/*
 * The table is operated with the mouse. A click must not leave keyboard focus
 * on a row or on a button inside it: the next key press would draw a focus
 * border there, and Enter would activate a focused button again.
 */
const keepFocusOutOfRows = (event: MouseEvent): void => {
  if (event.target instanceof Element && event.target.closest(".ag-row")) event.preventDefault();
};

/* Arrow and word together convey direction alongside colour. */
const DIRECTION: Record<Direction, { label: string; className: string }> = {
  up: { label: "▲ Up", className: "text-emerald-400" },
  down: { label: "▼ Down", className: "text-rose-400" },
  none: { label: "–", className: "text-slate-500" },
};

function DirectionCell({ value }: CustomCellRendererProps<Row, Direction>) {
  const direction = DIRECTION[value ?? "none"];
  return <span className={direction.className}>{direction.label}</span>;
}

function FavouriteCell({ data }: CustomCellRendererProps<Row>) {
  const symbol = data?.symbol ?? "";
  const isFavourite = useWatchlistStore((state) => state.favourites.has(symbol));
  const toggleFavourite = useWatchlistStore((state) => state.toggleFavourite);

  return (
    <button
      type="button"
      tabIndex={-1}
      onClick={() => toggleFavourite(symbol)}
      aria-pressed={isFavourite}
      aria-label={isFavourite ? `Remove ${symbol} from favourites` : `Add ${symbol} to favourites`}
      title={isFavourite ? "Remove from favourites" : "Add to favourites"}
      // absolute inset-0: the button covers the cell's padding too, so the whole cell is the target
      className={`absolute inset-0 cursor-pointer text-base leading-none hover:text-amber-200 ${isFavourite ? "text-amber-300" : "text-slate-500"}`}
    >
      {isFavourite ? "★" : "☆"}
    </button>
  );
}

function PairCell({ data }: CustomCellRendererProps<Row>) {
  const symbol = data?.symbol ?? "";
  const isSelected = useWatchlistStore((state) => state.selectedSymbol === symbol);
  const selectPair = useWatchlistStore((state) => state.selectPair);

  return (
    <button
      type="button"
      tabIndex={-1}
      onClick={() => selectPair(isSelected ? null : symbol)}
      aria-expanded={isSelected}
      title={isSelected ? "Hide details" : "Show 60-second chart"}
      className={`absolute inset-0 cursor-pointer px-4 text-left font-medium hover:bg-white/5 ${isSelected ? "text-sky-300" : ""}`}
    >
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

const NUMERIC = "text-right tabular-nums";

/* Bid and ask are the data; spread and mid are derived from them, so quieter. */
const QUOTED = "text-slate-50 font-medium";
const DERIVED = "text-slate-300";

/*
 * A changed value briefly turns sky blue, then fades back. AG Grid marks the
 * cell with ag-cell-data-changed; tinting the digits instead of filling the
 * cell keeps a third of the table from lighting up at once.
 */
const FLASH = "transition-colors duration-200 [&.ag-cell-data-changed]:text-sky-300 [&.ag-cell-data-changed]:duration-0";

const priceColumn = (
  field: "bid" | "ask" | "spread" | "mid",
  headerName: string,
  flashOnChange: boolean,
): ColDef<Row> => ({
  field,
  headerName,
  valueFormatter: formatPrice,
  cellClass: `${NUMERIC} ${field === "bid" || field === "ask" ? QUOTED : DERIVED} ${flashOnChange ? FLASH : ""} live-value`,
  headerClass: "ag-right-aligned-header",
  maxWidth: 190, // on a wide screen the price columns stay together instead of spreading out
  enableCellChangeFlash: flashOnChange,
});

const columnDefs: ColDef<Row>[] = [
  {
    colId: "favourite",
    headerName: "",
    headerTooltip: "Favourite",
    cellRenderer: FavouriteCell,
    flex: 0,
    width: 44,
    minWidth: 44,
    sortable: false,
    resizable: false,
    pinned: "left", // star and pair stay in view when a narrow screen scrolls sideways
    lockPinned: true,
  },
  {
    field: "symbol",
    headerName: "Pair",
    cellRenderer: PairCell,
    sort: "asc",
    flex: 0,
    width: 130,
    pinned: "left",
    lockPinned: true,
  },
  priceColumn("bid", "Bid", true),
  priceColumn("ask", "Ask", true),
  priceColumn("spread", "Spread", true),
  // Limit flashing to bid, ask, and spread to reduce visual noise.
  priceColumn("mid", "Mid", false),
  {
    field: "direction",
    headerName: "Movement",
    cellRenderer: DirectionCell,
    cellClass: "live-value",
    flex: 0,
    width: 120,
  },
  {
    field: "ts",
    headerName: "Updated",
    valueFormatter: (params) => (params.value == null ? "" : formatTime(params.value)),
    cellClass: `${NUMERIC} text-slate-400 live-value`,
    headerClass: "ag-right-aligned-header",
    flex: 0,
    width: 110,
  },
];

const defaultColDef: ColDef<Row> = { flex: 1, minWidth: 110, sortable: true, resizable: true };

const getRowId = (params: { data: Row }): string => params.data.symbol;

/*
 * Clicking any cell of a row opens that pair's details, or closes them if
 * they are open. The star and pair cells are skipped: their buttons handle
 * the click themselves, and the pair button is the keyboard way in.
 */
const onCellClicked = (event: CellClickedEvent<Row>): void => {
  const column = event.column.getColId();
  if (!event.data || column === "favourite" || column === "symbol") return;
  const { selectedSymbol, selectPair } = useWatchlistStore.getState();
  selectPair(selectedSymbol === event.data.symbol ? null : event.data.symbol);
};

// ---------------------------------------------------------------------------
// Filtering
// ---------------------------------------------------------------------------

/**
 * Grid filters read current settings from the store. Hidden rows keep
 * receiving price updates.
 */

const isExternalFilterPresent = (): boolean => {
  const { search, favouritesOnly } = useWatchlistStore.getState();
  return favouritesOnly || normaliseSymbol(search) !== "";
};

const doesExternalFilterPass = (node: IRowNode<Row>): boolean => {
  if (!node.data) return false;
  const { search, favouritesOnly, favourites } = useWatchlistStore.getState();
  if (favouritesOnly && !favourites.has(node.data.symbol)) return false;
  return normaliseSymbol(node.data.symbol).includes(normaliseSymbol(search));
};

/* Custom empty states replace these grid overlays. */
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
  const [rowCounts, setRowCounts] = useState({ visible: 0, total: 0 });

  const onGridReady = useCallback((event: GridReadyEvent<Row>) => setApi(event.api), []);

  // Detach the row store when the grid changes or unmounts.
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

  useEffect(() => {
    if (api && !api.isDestroyed()) api.onFilterChanged();
  }, [api, search, favouritesOnly, favourites]);

  const onModelUpdated = useCallback((event: ModelUpdatedEvent<Row>) => {
    if (event.api.isDestroyed()) return;
    const visible = event.api.getDisplayedRowCount();
    const total = event.api.getGridOption("rowData")?.length ?? 0;
    // This fires on every price update; keep the same object unless a count changed.
    setRowCounts((previous) =>
      previous.visible === visible && previous.total === total ? previous : { visible, total },
    );
  }, []);

  let emptyReason: EmptyReason | null = null;
  if (!hasData) {
    if (status === "unavailable") emptyReason = "unreachable";
  } else if (rowCounts.visible === 0) {
    emptyReason = normaliseSymbol(search) !== "" ? "no-results" : "no-favourites";
  }

  return (
    <div className={`flex h-full w-full flex-col ${isStale ? "is-stale" : ""}`}>
      <div className="relative min-h-0 flex-1" onMouseDownCapture={keepFocusOutOfRows}>
        <AgGridReact<Row>
          theme={theme}
          columnDefs={columnDefs}
          defaultColDef={defaultColDef}
          getRowId={getRowId}
          onGridReady={onGridReady}
          onModelUpdated={onModelUpdated}
          onCellClicked={onCellClicked}
          rowClass="cursor-pointer"
          isExternalFilterPresent={isExternalFilterPresent}
          doesExternalFilterPass={doesExternalFilterPass}
          loading={!hasData && status !== "unavailable"}
          suppressOverlays={[...SUPPRESSED_OVERLAYS]}
          animateRows={false} // rows sliding around on every re-sort would hurt readability
          // Keep flashes brief because prices update frequently.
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

      {/* How many pairs the search and favourites filter leave on screen. */}
      {hasData && (
        <p className="shrink-0 pt-2 text-xs tabular-nums text-slate-400">
          {rowCounts.visible === rowCounts.total
            ? `${rowCounts.total} pairs`
            : `${rowCounts.visible} of ${rowCounts.total} pairs`}
        </p>
      )}
    </div>
  );
}
