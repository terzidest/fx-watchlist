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

  ## 5 — Client: fast data outside React, one socket, one flush per frame
  - Prices never go through React state. The latest row per pair lives in a plain module
    (`rows.ts`) and is pushed to AG Grid with `applyTransaction`, so a price change
    repaints cells without a React render. Zustand holds only slow state (connection
    status, later pause/search/favourites).

  - Changed rows are buffered in a Map keyed by symbol and flushed once per animation
    frame. The buffer cannot exceed one entry per pair, even in a background tab where
    frames are paused.

  - A single socket manager (`priceSocket.ts`) lives outside React. `connect()` is a no-op
    while a socket exists, which prevents duplicate connections (including under StrictMode).

  - Every message is JSON-parsed in a try/catch and validated; invalid ones are counted and
    logged, never applied. A sequence gap triggers a reconnect and a fresh snapshot.

  - Reconnect uses exponential backoff with jitter (0.5 s up to 10 s). After 5 failures the
    status becomes "unavailable" but retries continue. 5 s of silence on an open socket is
    treated as a dead connection.

  - Changed cells get a short, faint tint on Bid/Ask/Spread only; direction is shown as an
    arrow plus a word. AG Grid's default flash made the table unreadable at this update rate.

    ## 6 — Operational UI: one derived display state, pause without disconnecting, validated favourites

  - Connection status, paused and recovered are reduced to a single display state by one
    selector. The status pill, the notices and the dimming of stale values all read it.

  - Every state has an icon and wording of its own; nothing is signalled by colour alone.
    While prices are not current (connection lost or paused) the live values are dimmed
    and a notice says since when.

  - Pause only stops the table repainting. The socket stays open and the latest prices
    keep being tracked, so resume is instant and needs no resync.

  - Search and "favourites only" are an AG Grid external filter, so hidden rows keep
    updating. Search ignores case, slashes and spaces.

  - Favourites are stored in localStorage as a list of symbols. Stored data is validated
    on read and falls back to none; a failed save is reported to the user.

  - A "Demo controls" menu, visually separate from the product UI, lets a reviewer trigger
    a dropped connection, timed outages and a server error.

  ## 7 — Authentication: server-side sessions in an HttpOnly cookie
  - Login creates a random session id stored in server memory and sent as a cookie
    (HttpOnly, SameSite=Strict, Secure in production, 8 h). No JWT: a cookie is sent on
    the WebSocket upgrade automatically, cannot be read by scripts, and is revoked by
    deleting the server entry.

  - The WebSocket upgrade is refused with 401 without a valid session. Snapshot and
    updates both travel on that socket, so this protects all price data. The debug
    endpoints require a session too.

  - The upgrade also checks the Origin header against the host, because browsers send
    cookies on cross-site WebSocket requests and the same-origin policy does not apply.

  - The heartbeat rechecks the session, and logout closes the session's sockets, with
    close code 4401. The client treats 4401 as "sign in again", not as a network error.

  - A browser cannot see why an upgrade was refused, so after a failed attempt the client
    asks GET /api/session; a 401 sends the user to the login screen instead of retrying.

  - The demo account comes from DEMO_USER / DEMO_PASSWORD (with defaults). Credentials are
    compared in constant time, The client stores nothing about the login.

  ## 8 — Pair details: history requested once over the socket, then extended locally
  - Clicking a pair opens a side panel, not a dialog, so the table stays visible.

  - The client asks for the pair's history with a `history` message on the existing
    WebSocket; the server replies with its last 60 one-per-second midpoints. After that
    the client adds one point a second from prices it already receives, so an open chart
    costs no extra traffic.

  - This is the only client-to-server message. The server validates it with
    `parseClientMessage`; a bad request gets an `error` reply and the connection stays open.

  - Only the open pair has history in the browser, trimmed to 60 seconds. Sampling stops
    when the panel closes.

  - The chart freezes and dims while prices are not current, and is refetched when they
    are again, so it never joins points across a gap.
