/**
 * Fictional price generator.
 *
 * Owns the 100 pairs, moves their prices on a timer and tells its listeners
 * which quotes changed. It knows nothing about Express or WebSockets, so there
 * is one engine for the whole server no matter how many clients are connected.
 */

import { mid, type PairInfo, type Quote } from "@fx/shared";

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const PAIR_COUNT = 100;
const TICK_MS = 100; // the engine wakes up 10 times a second
const MAX_STEP_TICKS = 3; // biggest move in one update, in units of the last decimal
const MAX_DRIFT = 0.2; // a price stays within 20% of where it started
const HISTORY_SECONDS = 60; // one midpoint sample per second, so 60 points per pair

/**
 * Currencies with a rough value in USD, used only to make starting prices look
 * plausible (EUR/USD starts near 1.08, USD/JPY near 150). The order matters: a
 * pair is always written with the earlier currency first, which is the market
 * convention (EUR/USD, never USD/EUR).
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

/** The eight most traded currencies. A pair's tier depends on whether both sides are in this set. */
const MAJOR_CURRENCIES = new Set(["USD", "EUR", "GBP", "JPY", "CHF", "AUD", "CAD", "NZD"]);

/**
 * How busy a pair is. In a real market EUR/USD changes more often than
 * something like ZAR/MXN, and busy pairs have tighter spreads. Every tier
 * still updates several times a second; the tiers only make the well-known
 * pairs visibly busier than the rest.
 *
 * `changeProbability` is the chance that the pair moves on one 100 ms tick.
 * `halfSpread` is the range, in ticks, its starting half-spread is drawn from.
 */
type Tier = "major" | "minor" | "exotic";

const TIERS: Record<Tier, { changeProbability: number; halfSpread: readonly [number, number] }> = {
  major: { changeProbability: 0.5, halfSpread: [1, 3] }, // ~5 updates a second
  minor: { changeProbability: 0.3, halfSpread: [3, 8] }, // ~3 updates a second
  exotic: { changeProbability: 0.2, halfSpread: [8, 25] }, // ~2 updates a second
};

function tierOf(base: string, quote: string): Tier {
  const bothMajor = MAJOR_CURRENCIES.has(base) && MAJOR_CURRENCIES.has(quote);
  if (!bothMajor) return "exotic"; // e.g. USD/MXN, NOK/SEK
  return base === "USD" || quote === "USD" ? "major" : "minor"; // EUR/USD vs EUR/GBP
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** One point of the 60-second chart. */
export interface HistoryPoint {
  ts: number;
  mid: number;
}

export type TickListener = (changed: Quote[]) => void;

/**
 * Internal state of one pair.
 *
 * Prices are kept as whole numbers of "ticks" (1 tick = the last decimal
 * place, so 0.00001 for EUR/USD and 0.001 for USD/JPY). Adding and subtracting
 * integers is exact; doing the same with 1.08012 + 0.00001 slowly collects
 * floating-point error. The conversion to a decimal price happens once, in
 * `toQuote`.
 */
interface PairState {
  info: PairInfo;
  changeProbability: number; // chance of moving on a tick, from the pair's tier
  scale: number; // ticks per 1.0 of price: 10 ** decimals
  midTicks: number;
  halfSpreadTicks: number; // bid = mid - half, ask = mid + half, so ask >= bid always holds
  startTicks: number; // where the price began, used to keep it from wandering off
  ts: number;
  history: HistoryPoint[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Whole number between min and max, both included. */
const randomInt = (min: number, max: number): number =>
  min + Math.floor(Math.random() * (max - min + 1));

/** Fisher-Yates shuffle, returns a new array. */
function shuffle<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(0, i);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Builds every possible pair (16 currencies give 120) and keeps 100: all 28
 * major and minor pairs, so the well-known ones are always present, plus a
 * random 72 of the 92 exotic pairs.
 */
function createPairs(now: number): PairState[] {
  const all: PairState[] = [];

  for (let i = 0; i < CURRENCIES.length; i++) {
    for (let j = i + 1; j < CURRENCIES.length; j++) {
      const [base, baseUsd] = CURRENCIES[i]!;
      const [quote, quoteUsd] = CURRENCIES[j]!;

      // JPY pairs are quoted to 3 decimals, everything else to 5.
      const decimals = quote === "JPY" ? 3 : 5;
      const scale = 10 ** decimals;

      // Starting price: how many units of `quote` one unit of `base` buys,
      // nudged by up to 0.5% so every server start looks a little different.
      const price = (baseUsd / quoteUsd) * (1 + (Math.random() - 0.5) * 0.01);
      const midTicks = Math.round(price * scale);

      const tier = TIERS[tierOf(base, quote)];

      all.push({
        info: { symbol: `${base}/${quote}`, decimals },
        changeProbability: tier.changeProbability,
        scale,
        midTicks,
        halfSpreadTicks: randomInt(tier.halfSpread[0], tier.halfSpread[1]),
        startTicks: midTicks,
        ts: now,
        history: [],
      });
    }
  }

  const exoticProbability = TIERS.exotic.changeProbability;
  const wellKnown = all.filter((p) => p.changeProbability !== exoticProbability);
  const exotic = all.filter((p) => p.changeProbability === exoticProbability);

  return [...wellKnown, ...shuffle(exotic)]
    .slice(0, PAIR_COUNT)
    .sort((a, b) => a.info.symbol.localeCompare(b.info.symbol));
}

/** The only place a pair's internal ticks become the decimal prices sent to clients. */
function toQuote(pair: PairState): Quote {
  return {
    symbol: pair.info.symbol,
    bid: (pair.midTicks - pair.halfSpreadTicks) / pair.scale,
    ask: (pair.midTicks + pair.halfSpreadTicks) / pair.scale,
    ts: pair.ts,
  };
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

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

  /** Static pair data for the snapshot message. */
  getPairs(): PairInfo[] {
    return this.pairs.map((p) => p.info);
  }

  /** Current quote of every pair, for the snapshot message. */
  getSnapshot(): Quote[] {
    return this.pairs.map(toQuote);
  }

  /** Last 60 seconds of midpoints for one pair, or null if the symbol is unknown. */
  getHistory(symbol: string): HistoryPoint[] | null {
    const pair = this.bySymbol.get(symbol);
    return pair ? [...pair.history] : null; // a copy, so callers cannot change engine state
  }

  /** How many listeners are subscribed right now. Reported by /api/health. */
  get listenerCount(): number {
    return this.listeners.size;
  }

  /**
   * Registers a listener that is called after every tick with the quotes that
   * changed. Returns a function that removes the listener; whoever subscribes
   * is responsible for calling it (the WebSocket layer does so when a client
   * disconnects).
   */
  subscribe(listener: TickListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  start(): void {
    if (this.tickTimer) return; // already running; never create a second timer
    this.tickTimer = setInterval(() => this.tick(), TICK_MS);
    this.historyTimer = setInterval(() => this.recordHistory(), 1000);
  }

  stop(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.historyTimer) clearInterval(this.historyTimer);
    this.tickTimer = null;
    this.historyTimer = null;
  }

  /**
   * Moves a random subset of pairs and notifies listeners once with all the
   * changes. Each pair has its own chance of moving, so busy pairs are in
   * almost every batch and quiet ones only now and then.
   */
  private tick(): void {
    const now = Date.now();
    const changed: Quote[] = [];

    for (const pair of this.pairs) {
      if (Math.random() > pair.changeProbability) continue;
      this.movePair(pair, now);
      changed.push(toQuote(pair));
    }

    if (changed.length === 0) return;

    for (const listener of this.listeners) {
      // One failing listener (one broken client) must not stop the others
      // from getting their update, and must not kill the timer.
      try {
        listener(changed);
      } catch (err) {
        console.error("[engine] tick listener failed:", err);
      }
    }
  }

  /** A random walk: the price moves 1 to 3 ticks up or down from where it was. */
  private movePair(pair: PairState, now: number): void {
    let step = randomInt(1, MAX_STEP_TICKS) * (Math.random() < 0.5 ? -1 : 1);

    // Without a limit a random walk can drift anywhere over a long day, even
    // below zero. If the price has left the allowed band, push it back in.
    const drift = (pair.midTicks - pair.startTicks) / pair.startTicks;
    if (drift > MAX_DRIFT) step = -Math.abs(step);
    if (drift < -MAX_DRIFT) step = Math.abs(step);

    pair.midTicks += step;

    // Now and then the spread widens or narrows by one tick, never below 1,
    // so bid and ask do not always move in lockstep.
    if (Math.random() < 0.1) {
      pair.halfSpreadTicks = Math.max(
        1,
        pair.halfSpreadTicks + (Math.random() < 0.5 ? -1 : 1),
      );
    }

    pair.ts = now;
  }

  /**
   * Adds one midpoint per pair and drops the oldest once there are 60.
   * Sampling once a second (not on every update) is what keeps history
   * bounded: 100 pairs x 60 points, however long the server runs.
   */
  private recordHistory(): void {
    const now = Date.now();
    for (const pair of this.pairs) {
      pair.history.push({ ts: now, mid: mid(toQuote(pair)) });
      if (pair.history.length > HISTORY_SECONDS) pair.history.shift();
    }
  }
}
