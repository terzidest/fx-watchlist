/** Generates prices and chart history for all connected clients. */

import {
  HISTORY_SECONDS,
  type HistoryPoint,
  type PairInfo,
  type Quote,
} from "@fx/shared";

const PAIR_COUNT = 100;
const TICK_MS = 100;
const CHANGE_PROBABILITY = 0.3; // per pair per tick: about 3 updates a second
const MAX_STEP_TICKS = 3; // biggest move in one update, in last-decimal units
const MAX_HALF_SPREAD_TICKS = 15;
const MAX_DRIFT = 0.2; // starts correcting after a 20% drift

/**
 * Rough USD values make starting prices plausible. Array order determines
 * which currency comes first in each pair's symbol.
 */
const CURRENCIES: ReadonlyArray<readonly [code: string, usdValue: number]> = [
  ["EUR", 1.08],
  ["GBP", 1.27],
  ["AUD", 0.66],
  ["NZD", 0.61],
  ["USD", 1],
  ["CAD", 0.73],
  ["CHF", 1.13],
  ["SGD", 0.74],
  ["HKD", 0.128],
  ["NOK", 0.094],
  ["SEK", 0.095],
  ["DKK", 0.145],
  ["PLN", 0.25],
  ["ZAR", 0.054],
  ["MXN", 0.055],
  ["JPY", 0.0066],
];

export type TickListener = (changed: Quote[]) => void;

/** Prices use integer ticks to avoid drift from repeated decimal additions. */
interface PairState {
  info: PairInfo;
  scale: number; // ticks per 1.0 of price: 10 ** decimals
  midTicks: number;
  halfSpreadTicks: number; // bid = mid - half, ask = mid + half, so ask >= bid
  startTicks: number; // the reference for MAX_DRIFT
  ts: number;
  history: HistoryPoint[];
}

const randomInt = (min: number, max: number): number =>
  min + Math.floor(Math.random() * (max - min + 1));

function shuffle<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(0, i);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Builds every possible pair (16 currencies give 120), then keeps a random 100. */
function createPairs(now: number): PairState[] {
  const all: PairState[] = [];

  for (let i = 0; i < CURRENCIES.length; i++) {
    for (let j = i + 1; j < CURRENCIES.length; j++) {
      const [base, baseUsd] = CURRENCIES[i]!;
      const [quote, quoteUsd] = CURRENCIES[j]!;

      const decimals = quote === "JPY" ? 3 : 5;
      const scale = 10 ** decimals;

      // Nudged by up to 0.5% so each server start looks a little different.
      const price = (baseUsd / quoteUsd) * (1 + (Math.random() - 0.5) * 0.01);
      const midTicks = Math.round(price * scale);

      all.push({
        info: { symbol: `${base}/${quote}`, decimals },
        scale,
        midTicks,
        halfSpreadTicks: randomInt(2, 12),
        startTicks: midTicks,
        ts: now,
        history: [],
      });
    }
  }

  return shuffle(all)
    .slice(0, PAIR_COUNT)
    .sort((a, b) => a.info.symbol.localeCompare(b.info.symbol));
}

/** The only place ticks become the decimal prices sent to clients. */
function toQuote(pair: PairState): Quote {
  return {
    symbol: pair.info.symbol,
    bid: (pair.midTicks - pair.halfSpreadTicks) / pair.scale,
    ask: (pair.midTicks + pair.halfSpreadTicks) / pair.scale,
    ts: pair.ts,
  };
}

export class PriceEngine {
  private readonly pairs: PairState[];
  private readonly bySymbol: Map<string, PairState>;
  private readonly listeners = new Set<TickListener>();
  private tickTimer: NodeJS.Timeout | null = null;
  private historyTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.pairs = createPairs(Date.now());
    this.bySymbol = new Map(this.pairs.map((p) => [p.info.symbol, p]));
    this.recordHistory(); // so a chart opened in the first second is not empty
  }

  getPairs(): PairInfo[] {
    return this.pairs.map((p) => p.info);
  }

  getSnapshot(): Quote[] {
    return this.pairs.map(toQuote);
  }

  getHistory(symbol: string): HistoryPoint[] | null {
    const pair = this.bySymbol.get(symbol);
    return pair ? [...pair.history] : null; // a copy: callers cannot change it
  }

  /** Reported by /api/health. */
  get listenerCount(): number {
    return this.listeners.size;
  }

  /** Returns a function that removes the listener. */
  subscribe(listener: TickListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  start(): void {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => this.tick(), TICK_MS);
    this.historyTimer = setInterval(() => this.recordHistory(), 1000);
  }

  stop(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.historyTimer) clearInterval(this.historyTimer);
    this.tickTimer = null;
    this.historyTimer = null;
  }

  private tick(): void {
    const now = Date.now();
    const changed: Quote[] = [];

    for (const pair of this.pairs) {
      if (Math.random() > CHANGE_PROBABILITY) continue;
      this.movePair(pair, now);
      changed.push(toQuote(pair));
    }

    if (changed.length === 0) return;

    for (const listener of this.listeners) {
      // One failing listener must not stop the others or kill the timer.
      try {
        listener(changed);
      } catch (err) {
        console.error("[engine] tick listener failed:", err);
      }
    }
  }

  private movePair(pair: PairState, now: number): void {
    let step = randomInt(1, MAX_STEP_TICKS) * (Math.random() < 0.5 ? -1 : 1);

    // Once outside the allowed band, each step moves back toward the start.
    const drift = (pair.midTicks - pair.startTicks) / pair.startTicks;
    if (drift > MAX_DRIFT) step = -Math.abs(step);
    if (drift < -MAX_DRIFT) step = Math.abs(step);

    pair.midTicks += step;

    // Vary the spread so bid and ask do not always move together.
    if (Math.random() < 0.1) {
      const next = pair.halfSpreadTicks + (Math.random() < 0.5 ? -1 : 1);
      pair.halfSpreadTicks = Math.min(MAX_HALF_SPREAD_TICKS, Math.max(1, next));
    }

    pair.ts = now;
  }

  /** One sample per second, capped at HISTORY_SECONDS per pair. */
  private recordHistory(): void {
    const now = Date.now();
    for (const pair of this.pairs) {
      pair.history.push({ ts: now, mid: pair.midTicks / pair.scale });
      if (pair.history.length > HISTORY_SECONDS) pair.history.shift();
    }
  }
}
