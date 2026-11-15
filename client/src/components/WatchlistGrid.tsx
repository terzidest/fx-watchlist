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
  type ValueFormatterParams,
} from "ag-grid-community";
import { AgGridReact, type CustomCellRendererProps } from "ag-grid-react";
import { useCallback, useEffect, useState } from "react";
import { rowStore, type Direction, type Row } from "../lib/rows";
import { useWatchlistStore } from "../store/watchlistStore";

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

const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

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
  cellClass: NUMERIC,
  headerClass: "ag-right-aligned-header",
  enableCellChangeFlash: flashOnChange, // brief tint when the value changes
});

const columnDefs: ColDef<Row>[] = [
  { field: "symbol", headerName: "Pair", cellClass: "font-medium", sort: "asc" },
  priceColumn("bid", "Bid", true),
  priceColumn("ask", "Ask", true),
  priceColumn("spread", "Spread", true),
  // Mid moves whenever bid or ask does, so flashing it too would only add noise.
  priceColumn("mid", "Mid", false),
  { field: "direction", headerName: "Movement", cellRenderer: DirectionCell },
  {
    field: "ts",
    headerName: "Updated",
    valueFormatter: (params) => (params.value == null ? "" : timeFormat.format(params.value)),
    cellClass: `${NUMERIC} text-slate-400`,
    headerClass: "ag-right-aligned-header",
  },
];

const defaultColDef: ColDef<Row> = { flex: 1, minWidth: 110, sortable: true, resizable: true };

// The grid finds the row to update by this id, instead of by its position.
const getRowId = (params: { data: Row }): string => params.data.symbol;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function WatchlistGrid() {
  const hasData = useWatchlistStore((state) => state.hasData);
  const [api, setApi] = useState<GridApi<Row> | null>(null);

  // The grid tells us when its API exists; keeping it in state lets the effect
  // below react to it.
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

  return (
    <div className="h-full w-full">
      <AgGridReact<Row>
        theme={theme}
        columnDefs={columnDefs}
        defaultColDef={defaultColDef}
        getRowId={getRowId}
        onGridReady={onGridReady}
        loading={!hasData}
        animateRows={false} // rows sliding around on every re-sort would hurt readability
        // A changed cell is tinted for a moment, then fades. Kept short and
        // faint on purpose: with many prices moving every second, a long or
        // strong flash would turn the table into a blinking wall.
        cellFlashDuration={80}
        cellFadeDuration={220}
        suppressCellFocus
      />
    </div>
  );
}
