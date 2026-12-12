# Generals (Game of the Generals)

Multi-device online and local pass-and-play web app for **Game of the Generals (Salpakan)**.

## Workspace Layout

- `packages/engine` (`@generals/engine`) — Pure TypeScript rules engine, constants, and Vitest suite. Single source of truth used by both server and browser.
- `apps/server` (`@generals/server`) — Authoritative Node.js + Socket.IO game server (rooms, hidden-information filtering via `viewFor`, turn timers, 2-minute rejoin, preset emotes, rematch).
- `apps/web` (`@generals/web`) — Mobile-first React + Vite PWA client supporting **multi-device online rooms** (with shareable room codes/links) and **local pass-and-play**.
- `docs/` — Game rules, product spec, architecture, build plan, and open decisions.

## Getting Started

```bash
npm install
npm run dev
```

- Open `http://localhost:5173` on your computer.
- To play across two devices on the same Wi-Fi network, open `http://<YOUR-LOCAL-IP>:5173` on the second phone/laptop (Vite proxies `/socket.io` automatically to the server on port `3001`), create a room on device 1, and open the invite link or enter the 6-character room code on device 2.

## Verification & Production Build

```bash
npm run check   # TypeScript type-checking (including tests) + Vitest suite
npm run build   # Builds @generals/engine, @generals/server, and @generals/web
```

To serve the production build from a single Node process:

```bash
SERVE_STATIC=true PORT=3001 npm run start
```
