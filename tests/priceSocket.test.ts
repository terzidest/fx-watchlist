import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createPriceSocket } from "../client/src/lib/priceSocket";

class FakeWebSocket {
  static readonly OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readyState = FakeWebSocket.OPEN;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  sent: string[] = [];
  closed = false;
  constructor(readonly url: string) { FakeWebSocket.instances.push(this); }
  send(data: string): void { this.sent.push(data); }
  close(): void { this.closed = true; this.readyState = 3; }
  message(data: unknown): void { this.onmessage?.({ data: JSON.stringify(data) }); }
  end(code = 1006): void { this.close(); this.onclose?.({ code, reason: "" }); }
}

const snapshot = { type: "snapshot", seq: 0, pairs: [], quotes: [] };
const update = (seq: number) => ({ type: "update", seq, quotes: [] });
const originalSocket = Object.getOwnPropertyDescriptor(globalThis, "WebSocket");
let socket: ReturnType<typeof createPriceSocket>;
let handlers: Parameters<typeof createPriceSocket>[1];
const current = () => FakeWebSocket.instances.at(-1)!;

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  mock.method(Math, "random", () => 0.5);
  mock.method(console, "warn", () => {});
  FakeWebSocket.instances = [];
  Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: FakeWebSocket });
  handlers = {
    onStatus: mock.fn(), onSnapshot: mock.fn(), onUpdate: mock.fn(),
    onHistory: mock.fn(), onServerError: mock.fn(), onSessionEnded: mock.fn(),
    onConnectFailed: mock.fn(),
  };
  socket = createPriceSocket("ws://localhost/ws", handlers);
});

afterEach(() => {
  socket.disconnect();
  mock.timers.reset();
  mock.restoreAll();
  if (originalSocket) Object.defineProperty(globalThis, "WebSocket", originalSocket);
  else Reflect.deleteProperty(globalThis, "WebSocket");
});

test("connect is idempotent and sends only after receiving a snapshot", () => {
  const statuses: string[] = [];
  handlers.onStatus = status => statuses.push(status);
  socket.connect();
  socket.connect();
  assert.equal(FakeWebSocket.instances.length, 1);
  const request = { type: "history", symbol: "EUR/USD" } as const;
  assert.equal(socket.send(request), false);
  current().message(snapshot);
  assert.equal(socket.send(request), true);
  assert.deepEqual(current().sent, [JSON.stringify(request)]);
  assert.deepEqual(statuses, ["connecting", "live"]);
});

test("ignores malformed messages, updates before snapshot and duplicate sequences", () => {
  const received: number[] = [];
  handlers.onUpdate = message => received.push(message.seq);
  socket.connect();
  current().onmessage?.({ data: "not JSON" });
  current().message({ type: "update", seq: 1, quotes: [{ bid: "bad" }] });
  current().message(update(1));
  current().message(snapshot);
  current().message(update(1));
  current().message(update(1));
  current().message(update(0));
  current().message(update(2));
  assert.deepEqual(received, [1, 2]);
});

test("a sequence gap reconnects and late events from the old socket are ignored", () => {
  const received: number[] = [];
  handlers.onUpdate = message => received.push(message.seq);
  socket.connect();
  const old = current();
  old.message(snapshot);
  old.message(update(2));
  assert.equal(old.closed, true);
  mock.timers.tick(500);
  assert.equal(FakeWebSocket.instances.length, 2);
  current().message(snapshot);
  old.message(update(1));
  old.end();
  current().message(update(1));
  mock.timers.tick(500);
  assert.equal(FakeWebSocket.instances.length, 2);
  assert.deepEqual(received, [1]);
});

test("silence triggers recovery even without a close event", () => {
  socket.connect();
  current().message(snapshot);
  mock.timers.tick(4999);
  assert.equal(current().closed, false);
  mock.timers.tick(1);
  assert.equal(current().closed, true);
  mock.timers.tick(500);
  assert.equal(FakeWebSocket.instances.length, 2);
});

test("retry backoff increases and resets only after a snapshot", () => {
  socket.connect();
  current().end();
  mock.timers.tick(500);
  current().end();
  mock.timers.tick(999);
  assert.equal(FakeWebSocket.instances.length, 2);
  mock.timers.tick(1);
  assert.equal(FakeWebSocket.instances.length, 3);
  current().message(snapshot);
  current().end();
  mock.timers.tick(500);
  assert.equal(FakeWebSocket.instances.length, 4);
});

test("disconnect cancels a pending retry and ignores late close events", () => {
  socket.connect();
  const old = current();
  old.end();
  socket.disconnect();
  old.end();
  socket.retryNow();
  mock.timers.tick(60_000);
  assert.equal(FakeWebSocket.instances.length, 1);
});

test("disconnect also cancels silence recovery for an active socket", () => {
  socket.connect();
  socket.disconnect();
  mock.timers.tick(60_000);
  assert.equal(FakeWebSocket.instances.length, 1);
  assert.equal(current().closed, true);
});

test("session-ended closes stop retries and notify auth", () => {
  let ended = 0;
  handlers.onSessionEnded = () => { ended++; };
  socket.connect();
  current().end(4401);
  mock.timers.tick(60_000);
  assert.equal(ended, 1);
  assert.equal(FakeWebSocket.instances.length, 1);
});

test("failed initial connections notify the session checker, live disconnects do not", () => {
  let checks = 0;
  handlers.onConnectFailed = () => { checks++; };
  socket.connect();
  current().end();
  assert.equal(checks, 1);
  socket.retryNow();
  current().message(snapshot);
  current().end();
  assert.equal(checks, 1);
});

test("unavailable still retries and retryNow does not leave a second retry pending", () => {
  const statuses: string[] = [];
  handlers.onStatus = status => statuses.push(status);
  socket.connect();
  for (let i = 0; i < 6; i++) {
    current().end();
    if (i < 5) socket.retryNow();
  }
  assert.ok(statuses.includes("unavailable"));
  const count = FakeWebSocket.instances.length;
  mock.timers.tick(9999);
  assert.equal(FakeWebSocket.instances.length, count);
  mock.timers.tick(1);
  assert.equal(FakeWebSocket.instances.length, count + 1);
  current().message(snapshot);
  current().end();
  socket.retryNow();
  current().message(snapshot);
  mock.timers.tick(1000);
  assert.equal(FakeWebSocket.instances.length, count + 2);
  assert.equal(statuses.at(-1), "live");
});
