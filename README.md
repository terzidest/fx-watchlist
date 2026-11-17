# FX Watchlist

A live table of 100 fictional currency pairs, with favourites, search, pause, demo
login, and a midpoint history chart.

TypeScript throughout. React, Vite, AG Grid, AG Charts, Zustand, Radix and Tailwind
on the client; Express and `ws` on the server.

## Run locally

Requires Node.js 22.12 or newer.

```sh
npm install
npm run dev
```

Open [localhost:5173](http://localhost:5173) and sign in with **demo / demo1234**.
The server runs on port 4000. Vite proxies `/api` and `/ws`, using one browser origin.

Optional configuration lives in the root `.env`. Copy `.env.example` to change
`PORT`, `DEMO_USER`, or `DEMO_PASSWORD`; shell variables take priority. Restart the
dev command after changing configuration.

`npm run typecheck` checks all workspaces. `npm run build` builds the client.

## Try a connection interruption

Use **Demo controls** in the toolbar:

- **Drop connection** reconnects with a fresh snapshot.
- **10-second outage** shows stale prices and automatic recovery.
- **30-second outage** also reaches the unavailable state, with **Retry now**.
- **Trigger server error** displays an error and reconnects.

These actions affect all connected clients. Restarting the server clears sessions,
so the app returns to login instead of restoring the old connection. Vite may log
`ECONNRESET` during simulated outages.

## Communication and structure

One WebSocket at `/ws` carries an initial snapshot, then batches of changed quotes
every 100 ms. Snapshot and update messages have per-connection sequence numbers;
a gap triggers a fresh connection and snapshot. Incoming messages are validated. Reconnection uses exponential backoff with jitter, while heartbeat and
silence checks detect dead links.

The chart requests recent history over the same socket, then samples received
prices once a second. It refetches history after reconnect or resume. Authentication
and demo controls use HTTP.

```text
client/src/  React components, UI stores, socket lifecycle, row batching and history
server/src/  Price generation, WebSocket handling, sessions and HTTP routes
shared/src/  Message types, runtime validators and price calculations
```

npm workspaces links the packages; server and client consume `shared` as TypeScript source.

## UI decisions

- Right-aligned tabular numerals and per-pair precision keep prices easy to scan.
  Bid/Ask have the strongest emphasis; derived values, headers and timestamps are
  quieter. Changes briefly tint the digits instead of filling cells.
- Row updates bypass React state and reach AG Grid once per animation frame,
  avoiding React renders for each quote.
- Pause keeps receiving prices while freezing the table. Outages and pause dim
  prices and show an explanatory notice. Status and direction use text and symbols
  alongside colour.
- Pair identifiers stay pinned during horizontal scrolling. Details sit beside the
  table on wide screens and below it on smaller screens. Search and favourites
  share a filter, with a visible pair count.

## Security decisions

Sessions use random IDs in `HttpOnly`, `SameSite=Strict` cookies, with `Secure`
enabled in production. WebSocket upgrades and debug routes require a valid session.
The upgrade checks the Origin host and port against the request Host. Logout closes
that session's sockets; heartbeat checks also enforce expiry. Login failures use a
generic response, credentials are compared using hashed buffers and
`timingSafeEqual`, and request sizes and the session store are bounded. The password
is never stored in the browser; the only stored data is the favourites list.

## Known limitations

- One demo account, no password-hashed user database or login rate limiting.
  CSRF protection relies on `SameSite=Strict`; debug routes remain enabled.
- Sessions are held in memory. The server does not serve the production client build.
- Table row actions are mouse-only. Keyboard users can reach controls and headers,
  but cannot favourite pairs or open details from rows.
- No automated test suite. Slow-client handling and full session expiry are
  implemented but were not exercised.
- Each start selects 100 of 120 possible pairs, so saved favourites may be absent.

## With more time

Priorities would be keyboard and screen-reader support, automated coverage for validation and reconnect behavior, login rate limiting, durable sessions, and a production setup that serves the built client with demo controls disabled by default.

## Approximate time spent

Approximately 16 hours across several days.

- Initial implementation, including login and chart ~ 8 hours
- File-by-file review, simplification, and fixes ~ 6 hours
- Table design and interaction adjustments ~ 1 hour
- Documentation and final checks ~ 1 hour
