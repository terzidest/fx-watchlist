import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { rowStore, type Row } from "../client/src/lib/rows";

const pairs = [{ symbol: "EUR/USD", decimals: 5 }, { symbol: "USD/JPY", decimals: 3 }];
const quote = (bid: number, symbol = "EUR/USD") => ({ symbol, bid, ask: bid + 0.00002, ts: 1000 });
let frames: Map<number, FrameRequestCallback>;
let resets: Row[][];
let updates: Row[][];
let detach: () => void;
const originalFrame = Object.getOwnPropertyDescriptor(globalThis, "requestAnimationFrame");
const originalCancel = Object.getOwnPropertyDescriptor(globalThis, "cancelAnimationFrame");

function frame(): void {
  const callbacks = [...frames.values()];
  frames.clear();
  for (const callback of callbacks) callback(0);
}

beforeEach(() => {
  frames = new Map();
  let next = 0;
  globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
    frames.set(++next, callback);
    return next;
  };
  globalThis.cancelAnimationFrame = (id: number) => { frames.delete(id); };
  resets = [];
  updates = [];
  rowStore.clear();
  detach = rowStore.attach({ reset: rows => resets.push(rows), update: rows => updates.push(rows) });
  rowStore.applySnapshot(pairs, [quote(1.1), quote(150, "USD/JPY")]);
});

afterEach(() => {
  detach();
  rowStore.clear();
  for (const [key, descriptor] of [["requestAnimationFrame", originalFrame],
    ["cancelAnimationFrame", originalCancel]] as const) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test("coalesces repeated quotes into one latest row per pair per frame", () => {
  rowStore.applyUpdate([quote(1.2)]);
  rowStore.applyUpdate([quote(1.3), quote(151, "USD/JPY")]);
  rowStore.applyUpdate([quote(1.4)]);
  assert.equal(updates.length, 0);
  assert.equal(frames.size, 1);
  frame();
  assert.equal(updates.length, 1);
  assert.equal(updates[0]?.length, 2);
  assert.equal(updates[0]?.find(row => row.symbol === "EUR/USD")?.bid, 1.4);
});

test("pause keeps receiving prices and resume displays the latest", () => {
  rowStore.setPaused(true);
  rowStore.applyUpdate([quote(1.2)]);
  rowStore.applyUpdate([quote(1.3)]);
  frame();
  assert.equal(updates.length, 0);
  assert.equal(rowStore.getRow("EUR/USD")?.bid, 1.3);
  rowStore.setPaused(false);
  frame();
  assert.equal(updates[0]?.[0]?.bid, 1.3);
});

test("defers a paused reconnect snapshot and resumes with subsequent updates", () => {
  rowStore.setPaused(true);
  const resetCount = resets.length;
  rowStore.applySnapshot([pairs[0]!], [quote(1.2)]);
  rowStore.applyUpdate([quote(1.4)]);
  assert.equal(resets.length, resetCount);
  rowStore.setPaused(false);
  assert.equal(resets.length, resetCount + 1);
  assert.equal(resets.at(-1)?.length, 1);
  assert.equal(resets.at(-1)?.[0]?.bid, 1.4);
  frame();
  assert.equal(updates.length, 0);
});

test("calculates spread, midpoint and movement consistently", () => {
  rowStore.applyUpdate([quote(1.2)]);
  assert.equal(rowStore.getRow("EUR/USD")?.mid, 1.20001);
  assert.equal(rowStore.getRow("EUR/USD")?.spread, 0.00002);
  assert.equal(rowStore.getRow("EUR/USD")?.direction, "up");
  rowStore.applyUpdate([quote(1.1)]);
  assert.equal(rowStore.getRow("EUR/USD")?.direction, "down");
  rowStore.applyUpdate([quote(1.1)]);
  assert.equal(rowStore.getRow("EUR/USD")?.direction, "down");
});

test("clear cancels pending work and detach stops calls to the grid", () => {
  rowStore.applyUpdate([quote(1.2)]);
  rowStore.clear();
  assert.equal(frames.size, 0);
  assert.equal(rowStore.getRow("EUR/USD"), undefined);
  frame();
  assert.equal(updates.length, 0);
  rowStore.applySnapshot(pairs, [quote(1.1)]);
  detach();
  rowStore.applyUpdate([quote(1.3)]);
  frame();
  assert.equal(updates.length, 0);
});
