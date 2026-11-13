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
