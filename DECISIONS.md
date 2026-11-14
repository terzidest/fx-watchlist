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
