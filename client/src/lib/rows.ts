/**
 * Table rows and the store that feeds them to the grid.
 *
 * Prices change about 300 times a second across the table. Putting them in
 * React state would re-render on every one, so they live here, in a plain
 * module, and go straight to the grid at most once per screen frame.
 */

import { mid, spread, type PairInfo, type Quote } from "@fx/shared";

// ---------------------------------------------------------------------------
// Row
// ---------------------------------------------------------------------------

export type Direction = "up" | "down" | "none";

/** Everything one table row shows. Built from a Quote in `toRow` and nowhere else. */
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
 * Removes floating-point noise. 1.08012 - 1.08000 is 0.00011999999999989797
 * in JavaScript, and a spread that "changes" between that and 0.00012 would
 * be flagged as a change when nothing really moved. One extra decimal is kept
 * because a midpoint can fall halfway between two price steps.
 */
const clean = (value: number, decimals: number): number => Number(value.toFixed(decimals + 1));

function toRow(info: PairInfo, quote: Quote, previous: Row | undefined): Row {
  const newMid = clean(mid(quote), info.decimals);

  // Direction compares this midpoint with the last one. If the midpoint did
  // not move (only the spread changed), the previous direction is kept.
  let direction: Direction = previous?.direction ?? "none";
  if (previous && newMid > previous.mid) direction = "up";
  if (previous && newMid < previous.mid) direction = "down";

  return {
    symbol: info.symbol,
    decimals: info.decimals,
    bid: quote.bid,
    ask: quote.ask,
    spread: clean(spread(quote), info.decimals),
    mid: newMid,
    direction,
    ts: quote.ts,
  };
}

// ---------------------------------------------------------------------------
// Row store
// ---------------------------------------------------------------------------

/** Whoever displays the rows (the grid) implements this. */
export interface RowSink {
  /** Replace everything: a snapshot arrived. */
  reset(rows: Row[]): void;
  /** These rows changed since the last call. */
  update(rows: Row[]): void;
}

const pairs = new Map<string, PairInfo>(); // static data from the snapshot
const latest = new Map<string, Row>(); // the current row of every pair
const pending = new Map<string, Row>(); // rows changed since the last flush
let sink: RowSink | null = null;
let frame: number | null = null; // id of the scheduled animation frame, if any
let paused = false; // while true, nothing is handed to the grid
let resetWhilePaused = false; // a snapshot arrived during the pause and still has to be shown

/**
 * Hands the changed rows to the grid and empties the buffer.
 *
 * `pending` is keyed by symbol, so a pair that changed three times since the
 * last frame is there once, with its newest values, and the buffer can never
 * hold more than one entry per pair. That matters in a background tab, where
 * the browser pauses animation frames while messages keep arriving.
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

    // While paused the screen must not change, so the new rows wait for resume.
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

    // Ask for one flush on the next frame, however many updates arrive before it.
    if (!paused && frame === null && pending.size > 0) frame = requestAnimationFrame(flush);
  },

  /**
   * Pausing freezes what the grid shows and nothing else. Messages keep
   * arriving and `latest` keeps following them, so resuming needs no
   * reconnect: the grid simply receives everything that changed meanwhile.
   */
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

  /** The current row of one pair, or undefined if the pair is not known. */
  getRow(symbol: string): Row | undefined {
    return latest.get(symbol);
  },

  /** Forgets every price. Used when the feed stops (logout). */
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

  /**
   * Connects the grid. It immediately receives the rows that already exist,
   * so it does not matter whether the grid or the snapshot arrives first.
   * Returns the function that disconnects it again.
   */
  attach(newSink: RowSink): () => void {
    sink = newSink;
    newSink.reset([...latest.values()]);
    return () => {
      if (sink === newSink) sink = null;
    };
  },
};
