/* Builds price rows and batches grid updates outside React. */

import { mid, spread, type PairInfo, type Quote } from "@fx/shared";

// ---------------------------------------------------------------------------
// Row
// ---------------------------------------------------------------------------

export type Direction = "up" | "down" | "none";

export interface Row {
  symbol: string;
  decimals: number;
  bid: number;
  ask: number;
  spread: number;
  mid: number;
  direction: Direction;
  ts: number;
}

/**
 * Rounds away floating point noise. Keep one extra decimal because a
 * midpoint can fall halfway between two price steps.
 */
const roundPrice = (value: number, decimals: number): number => Number(value.toFixed(decimals + 1));

function toRow(info: PairInfo, quote: Quote, previous: Row | undefined): Row {
  const newMid = roundPrice(mid(quote), info.decimals);

  // An unchanged midpoint keeps the previous direction.
  let direction: Direction = previous?.direction ?? "none";
  if (previous && newMid > previous.mid) direction = "up";
  if (previous && newMid < previous.mid) direction = "down";

  return {
    symbol: info.symbol,
    decimals: info.decimals,
    bid: quote.bid,
    ask: quote.ask,
    spread: roundPrice(spread(quote), info.decimals),
    mid: newMid,
    direction,
    ts: quote.ts,
  };
}

// ---------------------------------------------------------------------------
// Row store
// ---------------------------------------------------------------------------

interface RowSink {
  /* Replaces all displayed rows. */
  reset(rows: Row[]): void;
  /* Applies only changed rows. */
  update(rows: Row[]): void;
}

const pairs = new Map<string, PairInfo>();
const latest = new Map<string, Row>();
const pending = new Map<string, Row>();
let sink: RowSink | null = null;
let frame: number | null = null;
let paused = false;
let resetWhilePaused = false;

/**
 * The buffer holds only the newest row per pair, even when a background tab
 * stops running animation frames while quotes keep arriving.
 */
function flush(): void {
  frame = null;
  if (!sink || paused || pending.size === 0) return;
  sink.update([...pending.values()]);
  pending.clear();
}

export const rowStore = {
  applySnapshot(pairInfos: PairInfo[], quotes: Quote[]): void {
    const previous = new Map(latest); // kept so directions survive a reconnect
    pairs.clear();
    latest.clear();
    pending.clear();

    for (const info of pairInfos) pairs.set(info.symbol, info);
    for (const quote of quotes) {
      const info = pairs.get(quote.symbol);
      if (info) latest.set(quote.symbol, toRow(info, quote, previous.get(quote.symbol)));
    }

    // Defer the full grid reset until resume if paused.
    if (paused) resetWhilePaused = true;
    else sink?.reset([...latest.values()]);
  },

  applyUpdate(quotes: Quote[]): void {
    for (const quote of quotes) {
      const info = pairs.get(quote.symbol);
      if (!info) {
        // Valid shape, but for a pair the snapshot never mentioned. Skip it.
        console.warn(`[rows] update for unknown pair ${quote.symbol} ignored`);
        continue;
      }
      const row = toRow(info, quote, latest.get(quote.symbol));
      latest.set(quote.symbol, row);
      pending.set(quote.symbol, row);
    }

    if (!paused && frame === null && pending.size > 0) frame = requestAnimationFrame(flush);
  },

  setPaused(value: boolean): void {
    if (paused === value) return;
    paused = value;
    if (paused) return;

    if (resetWhilePaused) {
      resetWhilePaused = false;
      pending.clear(); // the reset below already contains the newest rows
      sink?.reset([...latest.values()]);
    } else if (frame === null && pending.size > 0) {
      frame = requestAnimationFrame(flush);
    }
  },

  getRow(symbol: string): Row | undefined {
    return latest.get(symbol);
  },

  /* Clears rows when the feed stops. */
  clear(): void {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    pairs.clear();
    latest.clear();
    pending.clear();
    paused = false;
    resetWhilePaused = false;
    sink?.reset([]);
  },

  /* Gives the grid the current rows immediately and returns its cleanup function. */
  attach(newSink: RowSink): () => void {
    sink = newSink;
    newSink.reset([...latest.values()]);
    return () => {
      if (sink === newSink) sink = null;
    };
  },
};
