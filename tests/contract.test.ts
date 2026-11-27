import assert from "node:assert/strict";
import { test } from "node:test";
import { HISTORY_SECONDS, parseClientMessage, parseServerMessage } from "../shared/src/index";

const quote = { symbol: "EUR/USD", bid: 1.1, ask: 1.2, ts: 1000 };

test("accepts each server message variant", () => {
  const messages = [
    { type: "snapshot", seq: 0, pairs: [{ symbol: quote.symbol, decimals: 5 }], quotes: [quote] },
    { type: "update", seq: 1, quotes: [quote] },
    { type: "history", symbol: quote.symbol, points: [{ ts: 1000, mid: 1.15 }] },
    { type: "error", code: "INTERNAL", message: "Try again" },
  ];
  for (const message of messages) assert.deepEqual(parseServerMessage(message), message);
});

test("rejects an entire batch when any quote breaks the price contract", () => {
  for (const invalid of [
    { ...quote, ask: 1 }, { ...quote, bid: 0 }, { ...quote, bid: NaN },
    { ...quote, ask: Infinity }, { ...quote, ts: "1000" }, { symbol: quote.symbol },
  ]) {
    assert.equal(parseServerMessage({ type: "update", seq: 1, quotes: [quote, invalid] }), null);
  }
});

test("rejects malformed envelopes and invalid sequences", () => {
  for (const raw of [null, [], "update", {}, { type: "unknown" }]) {
    assert.equal(parseServerMessage(raw), null);
  }
  for (const seq of [-1, 0.5, NaN, Infinity, "1", Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(parseServerMessage({ type: "update", seq, quotes: [quote] }), null);
  }
  assert.equal(parseServerMessage({ type: "snapshot", seq: 0,
    pairs: [{ symbol: "EUR/USD", decimals: 1.5 }], quotes: [quote] }), null);
});

test("bounds history and rejects invalid points", () => {
  const history = { type: "history", symbol: quote.symbol,
    points: Array.from({ length: HISTORY_SECONDS }, (_, ts) => ({ ts, mid: 1.15 })) };
  assert.deepEqual(parseServerMessage(history), history);
  assert.equal(parseServerMessage({ ...history, points: [...history.points, { ts: 61, mid: 1 }] }), null);
  assert.equal(parseServerMessage({ ...history, points: [{ ts: 1, mid: -1 }] }), null);
});

test("accepts only bounded history requests from clients", () => {
  const request = { type: "history", symbol: "EUR/USD" };
  assert.deepEqual(parseClientMessage(request), request);
  for (const raw of [null, [], { ...request, type: "update" },
    { ...request, symbol: "" }, { ...request, symbol: "a".repeat(21) }]) {
    assert.equal(parseClientMessage(raw), null);
  }
});
