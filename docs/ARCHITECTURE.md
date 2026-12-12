# Architecture

## Principle: the server is the arbiter

The server holds the full game state. A browser only ever receives its own player's view. Treat the client as untrusted.

```
Browser (React + Vite, PWA)
   |  WebSocket (Socket.IO)             |  HTTPS
   v                                    v
Node.js game server  <------------>  Supabase (Auth + PostgreSQL)
 - matches in memory                  - profiles, ranks, medals, missions
 - engine.ts (shared)                 - row-level security
 - matchmaking, timers, rejoin
```

## Repo layout (monorepo, npm workspaces)

```
packages/engine     engine.ts + tests. Pure TypeScript. Imported by web and server.
apps/web            React + Vite front end
apps/server         Node + Socket.IO game server
supabase/           SQL migrations and row-level-security policies
docs/               these files
```

The rules engine lives in `packages/engine` with critical security fixes applied (shuffled piece IDs per match, `flagRace` hidden from the defending opponent, and strict integer coordinate/rank validation). The pass-and-play logic from the original prototype has been ported into reusable React components under `apps/web`.

## Durability & Hosting Notes

- Matches currently live in memory on a single Node.js process (`apps/server`); a server restart or deploy drops active in-memory matches (add Redis or DB snapshots before horizontal scaling).
- Static host for `apps/web` (free tiers are usually enough for family-scale use; check current limits).
- A host that can **keep a Node process running** for `apps/server` (WebSockets need a long-lived process), or serve `apps/web/dist` directly from the Node server (`SERVE_STATIC=true`).
- Supabase for Auth and PostgreSQL (Phase 3+).
- Secrets live in environment variables only.

## Server responsibilities

- Authenticate the socket (Supabase JWT, or a guest token for room-code play).
- Hold each match's `GameState` in memory. Persist the result and the move log when it ends.
- Validate every message. Use `engine.applyMove`, never trust a client's claim about the result.
- Send each player `viewFor(state, player)` plus: whose turn it is, timer deadlines, and what changed.
- Matchmaking: Quick Match queue (similar rank first, widen over time) and direct challenges.
- Timers: turn timer, 2-minute reconnect window, forfeit on expiry.
- Award wins, rank, medals and mission progress **after the match ends**, once, in one transaction.
- Anti-farming checks before awarding (same-opponent daily cap, minimum moves).
- Rate-limit messages, challenges and preset chat. Cap simultaneous matches per account.

## Realtime protocol (implemented for Phase 2 + planned for Phase 4)

Client to server:

| Event | Payload |
|---|---|
| `room:create` | `{ nickname?, turnSeconds? }` |
| `room:join` | `{ roomCode, nickname? }` |
| `room:leave` | `{ roomCode }` |
| `setup:submit` | `{ roomCode, placements }` |
| `move` | `{ roomCode, from, to }` |
| `concede` | `{ roomCode }` |
| `emote` | `{ roomCode, emoteId }` |
| `rejoin` | `{ roomCode, rejoinToken }` |
| `match:rematch` | `{ roomCode }` |
| `queue:join` / `queue:leave` | none (Phase 4) |
| `challenge:send` | target player id (Phase 4) |
| `challenge:respond` | challenge id, accept or decline (Phase 4) |

Server to client:

| Event | Payload |
|---|---|
| `room:created` | `{ roomCode, matchId, seat, rejoinToken, turnSeconds, nickname }` |
| `room:joined` | `{ roomCode, matchId, seat, rejoinToken, turnSeconds, phase, players, ready }` |
| `setup:status` | `{ roomCode, matchId, ready: [boolean, boolean], ownPlacements? }` |
| `match:found` | `{ matchId, opponentNickname, opponentRank? }` |
| `match:state` | `{ roomCode, matchId, seat, phase, turnSeconds, turnDeadline, players, view }` |
| `match:end` | `{ roomCode, matchId, winner, reason, view }` |
| `opponent:status` | `{ connected, reconnectDeadline }` |
| `emote` | `{ fromSeat, emoteId, text, sentAt }` |
| `rematch:status` | `{ votes: [boolean, boolean] }` |
| `presence` | online players (nickname, rank only; Phase 4) |
| `error` | `{ code, message }` |

Never include enemy ranks, `enemyLost`, opponent `flagRace`, or enemy setup placements in `setup:status` or `match:state` before `match:end`.

## Data model (PostgreSQL, sketch for Phase 3+)

- `profiles`: id, nickname, kind (`adult` or `child`), parent_id (for child), timezone, created_at.
- `public_profiles` (view / separate public projection): id, nickname, rank_key.
- `friendships`: profile_id, friend_id, approved_by_parent (boolean), status, created_at.
- `player_stats`: profile_id, ranked_wins, ranked_losses, rank_key (derived from wins).
- `matches`: id, player0 (nullable for guest), player1 (nullable for guest), first_player, setup0 (jsonb), setup1 (jsonb), winner, reason, started_at, ended_at, move_count, counted_for_rank (boolean).
- `match_moves`: match_id, ply, from, to, result. (With `setup0`, `setup1`, and `first_player` on `matches`, enables full replays later.)
- `medal_ledger`: id, profile_id, amount, reason, match_id or mission_id. Balance is the sum. Append-only.
- `daily_missions`: profile_id, day (server date for the player's time zone), mission_key, progress, done. (Rate-limit profile timezone edits to prevent double-claims.)
- `blocks`, `reports`: for safety tools.
- `cosmetics_owned`: profile_id, item_key.

Row-level security & auth notes:

- Players can read their own `profiles` row, and read others' nickname/rank **only through `public_profiles`** — never grant broad `SELECT` on `profiles` to other users, because RLS restricts rows (not columns) and would leak `kind` (`child`) and `parent_id`.
- **Players cannot write** `player_stats`, `medal_ledger`, `matches` or `daily_missions`. Only the server (service role) writes them.
- Parents can manage their child profiles and nothing else about other accounts.
- **Child auth under Supabase Auth:** Supabase Auth requires an identifier for `auth.users`. For email-less child profiles, create managed accounts via the server using Supabase Admin API with synthetic internal identifiers (never collecting real child emails) or parent-scoped sub-profile tokens.

## Front end notes

- Mobile first, 360px minimum width, 48px touch targets, readable text for kids.
- The board component takes a `PlayerView` and renders it; it never needs hidden information.
- Pass-and-play uses the engine locally. Online mode uses the same board component with data from the server.
- Respect `prefers-reduced-motion`. Keep contrast accessible.
- PWA: manifest, icons, offline shell for the menu and pass-and-play.

## Testing

- Engine: unit tests for every clash and win condition, plus random playouts (already exist).
- Server: tests that a client can never receive enemy ranks before the end, illegal moves are rejected, timers and rejoin behave, concessions end the match once.
- Scoring: tests for wins, rank thresholds, same-opponent daily cap, minimum-move rule, mission progress and midnight reset in the player's time zone.
- Security: tests that a normal user cannot write wins, medals or rank directly.

## Future (not now)

- Replays and spectating (`match_moves` makes this possible).
- Computer opponent for practice.
- 4-player free-for-all (see PRODUCT_SPEC). The engine's board and turn logic should stay data-driven so a second board layout is possible.
