# Decisions fx watchlist

## 1 — Monorepo with npm workspaces (shared, server, client)

- The assignment asks for a React client and a Node/Express server that agree on a
  client/server contract.

- One repository with three npm workspaces. `shared` holds the wire contract
  and is imported by both `server` and `client`
  as `@fx/shared`.

- The contract has a single definition, so client and server cannot drift apart.

- One `npm install` and one `npm run dev` start the whole application, making it easier
  for both the developer and the reviewer

## 2 — Wire contract: derived values stay off the wire, messages validated as a whole

- A quote on the wire is only `symbol`, `bid`, `ask`, `ts`. Spread and midpoint are
  calculated by `spread()` and `mid()` in `shared`, used by both client and server,
  so there is one formula and no way to receive a spread that disagrees with its prices.

- Static pair data (`decimals`) is sent once in the snapshot, not on every update.

- Every message carries a `seq` counter so the client can drop duplicates and detect gaps.

- The client validates every message with a hand-written guard (`parseServerMessage`).
  A message with any invalid quote is rejected entirely rather than partly applied.

- No validation library: three message shapes did not justify the dependency.

## 3 — Price engine: one shared generator, integer ticks, bounded history

- A single `PriceEngine` runs for the whole server and knows nothing about HTTP or
  WebSockets. Clients subscribe to it; its cost does not grow with the number of clients.

- Prices are stored as integer ticks (units of the last decimal) and converted to
  decimals in one place, which avoids floating-point drift from repeated additions.

- The engine stores midpoint and half-spread, so `ask >= bid` holds by construction.

- Prices follow a random walk of 1-3 ticks, kept within 20% of their starting value so
  a long-running server cannot drift to nonsense prices.

- Changes are emitted as one batch per 100 ms tick, not one event per price.

- Chart history is sampled once per second and capped at 60 points per pair.

## 4 — WebSocket layer: snapshot then updates, per-connection seq, cut slow or dead clients

- Each connection gets a full snapshot (seq 0), then one batched update per engine tick.
  Snapshot and subscription happen in the same synchronous block, so no update can be
  missed or duplicated in between.

- `seq` is per connection. The quotes of a tick are serialised once and shared by all
  clients; only the seq differs.

- A client that falls too far behind (over 1 MB queued) is disconnected rather than
  having updates skipped, so it resyncs from a snapshot instead of silently showing
  stale prices.

- A ping every 15 s detects clients that vanished without closing.

- All per-client cleanup runs from the socket's `close` event, the one event that fires
  for every way a connection can end.

- The upgrade request is handled manually so a connection can be refused with an HTTP
  status (404, 503, later 401) before it becomes a WebSocket.

- `POST /api/debug/drop-connections?seconds=N` simulates an outage for the reviewer.
