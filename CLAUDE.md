# Generals: project instructions for the AI agent

You are building **Generals**, an online version of the Filipino board game *Game of the Generals* (also called Salpakan). "Generals" is a working title and must be easy to change (keep it in one constant: `APP_NAME` in `packages/engine/src/constants.ts`).

The owner is Jai, a freelancer (brand: Blue Collar Digitals) who is directing the build with AI help. Explain decisions in plain language. Prefer small, working steps over big rewrites.

## What the game is

A 1v1 strategy game on a 9x8 board. Each player secretly arranges 21 pieces. You see your own ranks and never the opponent's. A neutral arbiter (the server) settles every clash without revealing ranks. Bluffing and deduction are the point.

Players will be **kids and adults**, so safety and privacy are first-class requirements, not extras.

## Read these first, in this order

1. `docs/GAME_RULES.md` - the exact rules. The engine must match this file.
2. `docs/PRODUCT_SPEC.md` - what to build: modes, ranks, missions, safety, accounts.
3. `docs/ARCHITECTURE.md` - stack, server-authoritative design, data, protocol.
4. `docs/BUILD_PLAN.md` - the phases. Work one phase at a time.
5. `docs/OPEN_DECISIONS.md` - things the owner has not decided. Do not guess; ask.

## Monorepo structure (Phases 0–2 implemented)

- `packages/engine` - pure TypeScript rules engine, constants, and Vitest tests (`src/engine.ts`, `src/constants.ts`, `src/engine.test.ts`). No browser code.
- `apps/web` - mobile-first React + Vite PWA front end (`src/`), supporting multi-device online rooms and local pass-and-play.
- `apps/server` - Node.js + Socket.IO authoritative game server (`src/`).
- Root scripts (`package.json`, `tsconfig.base.json`, `vitest.config.ts`) - npm workspaces, TypeScript checking, Vitest tests, and concurrent dev servers.

Keep `packages/engine` as the single source of truth for rules. Both `apps/web` and `apps/server` import `@generals/engine`. Do not rewrite the rules in a second place.

## Stack (decided)

- **TypeScript everywhere.** The owner chose it.
- **Tooling:** Node.js + npm workspaces + Vitest (migrated from the Bun/Python MVP script).
- Front end: React + Vite, mobile first, installable as a PWA. A web app, not a native app.
- Live matches: Node.js + Socket.IO (WebSockets).
- Accounts and data (Phase 3+): Supabase (Auth + PostgreSQL with row-level security).
- Do not write your own password or login handling.

## Hard rules (never break these)

1. **The server is the arbiter.** It holds every piece's rank, validates every move, resolves clashes, and awards every win, rank point and medal. A client can only ask to move.
2. **Never send enemy ranks to a browser** until the match is over. Send each player only `viewFor(state, player)`. Test this.
3. **No real-money bets, ever.** Not coins that can be bought, sold, traded, gifted or cashed out. See `docs/PRODUCT_SPEC.md` section on medals.
4. **No free-text chat.** Preset messages only. Block and report must exist before public launch.
5. **Collect the minimum from kids.** Nickname and password. No real name, birthday, photo or child email.
6. **Do not copy the name, artwork or code of any existing Game of the Generals app.** Original art and code only.
7. Every rules change needs a test. Run `npm run check` (type-check + all Vitest tests) and `npm run build` before saying a phase is done.
8. Never store secrets in the repo or ship them to the browser. Use environment variables.

## How to work

- Start each phase by restating its goal and acceptance criteria from `docs/BUILD_PLAN.md`.
- Write tests first for rules, matchmaking, timers and scoring.
- After each phase, say what works, what does not yet, and what the owner should try by hand.
- If a requirement is unclear or listed in `docs/OPEN_DECISIONS.md`, stop and ask instead of choosing.
- Keep the UI usable on a 360px-wide phone, with 48px touch targets and readable text for children.
- Respect `prefers-reduced-motion` and keep colour contrast accessible.

## Out of scope until the owner says so

- 4-player free-for-all group mode (designed in `docs/PRODUCT_SPEC.md`, built last).
- Open public chat, voice, or user-uploaded images.
- Anything that handles real money.
