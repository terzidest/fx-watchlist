# FX Watchlist

A full-stack application for monitoring 100 fictional currency pairs in real time.
The project focuses on a readable price table, efficient updates, and clear
feedback when a connection is interrupted or prices are paused.

All market data is generated locally; no external services or database are needed.

## Features

- Live bid, ask, spread, midpoint, direction and update time for each pair.
- Search and favourites persisted in browser storage.
- Pause and resume visible updates while continuing to receive prices.
- A rolling 60-second midpoint chart for the selected pair.
- Automatic reconnection, stale-price indicators and recovery notifications.
- Cookie-based demo login and controls for simulating outages and server errors.

## Stack

TypeScript throughout. **Client:** React, Vite, AG Grid, AG Charts, Zustand, Radix
and Tailwind. **Server:** Node.js, Express and `ws`. npm workspaces connect the
client, server and shared contract.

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

```sh
npm run typecheck  # Check all workspaces
npm run build     # Build the client into client/dist
npm test          # Run the unit tests
```

Tests use Node's built-in runner with `tsx`. They cover message validation, socket
recovery and cleanup, and row batching with pause/resume. Socket tests use a fake
WebSocket and controlled timers; they do not exercise a real browser or server.

## Try a connection interruption

Use **Demo controls** in the toolbar:

- **Drop connection** reconnects with a fresh snapshot.
- **10-second outage** shows stale prices and automatic recovery.
- **30-second outage** also reaches the unavailable state, with **Retry now**.
- **Trigger server error** displays an error and reconnects.

These actions affect all connected clients. Restarting the server clears sessions,
so the app returns to login instead of restoring the old connection. Vite may log
`ECONNRESET` during simulated outages.

## How it works

One WebSocket at `/ws` carries an initial snapshot, then batches of changed quotes
every 100 ms. Snapshot and update messages have per-connection sequence numbers;
a gap triggers a fresh connection and snapshot. Incoming messages are validated.
Reconnection uses exponential backoff with jitter, while heartbeat and silence
checks detect dead links.

The row store keeps the latest price per pair and batches grid updates once per
animation frame, independently of React state. Zustand holds UI state such as
connection status, filters and the selected pair. Pause freezes visible updates;
resume applies the latest received prices.

The chart requests recent history over the same socket, then samples received
prices once a second. It refetches history after reconnect or resume. Authentication
and demo controls use HTTP.

```text
client/src/  React components, UI stores, socket lifecycle, row batching and history
server/src/  Price generation, WebSocket handling, sessions and HTTP routes
shared/src/  Message types, runtime validators and price calculations
```

Server and client consume `shared` as TypeScript source.

## Table design

- Right-aligned tabular numerals and per-pair precision keep prices easy to scan.
  Bid/Ask have the strongest emphasis; derived values, headers and timestamps are
  quieter. Changes briefly tint the digits instead of filling cells.
- Outages and pause dim prices and show an explanatory notice. Status and direction
  use text and symbols alongside colour.
- Pair identifiers stay pinned during horizontal scrolling. Details sit beside the
  table on wide screens and below it on smaller screens. Search and favourites
  share a filter, with a visible pair count.

## Authentication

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
- Browser/server integration, slow-client handling and full session expiry are not
  covered by the unit tests. Slow-client handling and full expiry have not been
  exercised manually either.
- Each start selects 100 of 120 possible pairs, so saved favourites may be absent.

## Possible improvements

Keyboard and screen-reader support for row actions, integration tests against a real
server, login rate limiting, and durable sessions. A production setup would
also serve the built client and disable demo controls by default.
