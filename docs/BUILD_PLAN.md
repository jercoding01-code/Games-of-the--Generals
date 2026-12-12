# Build plan

Work **one phase at a time**. At the end of each phase: run all tests, tell the owner what to try by hand, and wait for a go-ahead.

Each phase has a goal, tasks, acceptance criteria and a starter prompt the owner can paste.

---

## Phase 0: Set up the project (Done)

**Goal:** One repo where the rules engine is shared and tested under Node/Vitest.

Tasks:
- Create the monorepo layout (`packages/engine`, `apps/web`, `apps/server`) using npm workspaces.
- Move `engine.ts` and `engine.test.ts` into `packages/engine` (migrated to Vitest) and fix MVP secrecy/validation bugs (`flagRace` secrecy, shuffled piece IDs, integer/rank validation).
- Add `apps/web` (React + Vite + TypeScript) and `apps/server` (Node + TypeScript + Socket.IO), both importing `@generals/engine`.
- `npm run check` runs TypeScript type-checking (including tests) and Vitest across all packages.

Accept when: all engine tests pass from `packages/engine` and `apps/web` and `apps/server` both import `@generals/engine` without copying it.

---

## Phase 1: Pass-and-play in React (Done)

**Goal:** The pass-and-play game, rebuilt as React components and polished.

Tasks:
- Port setup, the cover ("pass the device") screen, board, clash feedback, concede and game-over screens.
- Add a short tutorial and the rank guide, theme toggle, and setup wipe safeguards.
- PWA manifest and icons.
- Missing engine rules still awaiting owner decision: repeated-move rule **(open)**.

Accept when: two people can play a full game on one phone, enemy ranks never appear on screen, and the page works at 360px wide.

---

## Phase 2: Online 1v1 with room codes (guests) (Done)

**Goal:** Two people on different devices play a full game, no accounts.

Tasks:
- Socket.IO server holding matches in memory, using `@generals/engine`.
- `room:create` / `room:join`, `setup:submit`, `move`, `concede`, `match:rematch`.
- Send each player only `viewFor` (including hidden `flagRace` and shuffled IDs).
- Turn timer (60s/90s/Off in rooms), 2-minute rejoin window, forfeit on expiry, cancel on double disconnect.
- Preset messages with mute and cooldown.

Accept when: server tests prove a client cannot see enemy ranks before the end and cannot make illegal moves; a dropped player can rejoin within 2 minutes; the same React app works for online multi-device play and local pass-and-play.

---

## Phase 3: Accounts and persistence

**Goal:** Sign-in, saved results and profiles.

Before starting Phase 3: ask the owner to read the privacy notes in `PRODUCT_SPEC.md` section 7 and decide the child-matchmaking and child-login questions (`OPEN_DECISIONS.md` #3, #4, #9, #11).

Tasks:
- Supabase Auth: adult email or Google sign-in.
- Parent-managed child profiles (nickname and password only, using synthetic internal identifiers via Admin API rather than child emails).
- Tables and row-level security from `ARCHITECTURE.md` (with `public_profiles` view so `profiles.kind`/`parent_id` never leak). Only the server writes results.
- Save finished matches (including `setup0`, `setup1`, `first_player`) and the move log.
- Block and report tools.
- Guests can still play with room codes.

Accept when: a normal signed-in user cannot write wins, medals or rank directly (proved by tests), and a child profile collects no real name, birthday, photo or email.

---

## Phase 4: Ranked play and the ladder

**Goal:** Every online match is ranked, with challenges and Quick Match.

Tasks:
- Online presence list (nickname and rank only).
- Direct challenges and Quick Match (similar rank first, widen over time).
- Rank ladder from a single config file; server awards promotions.
- Anti-farming: same-opponent daily cap, minimum-move rule, instant forfeits give nothing.
- Rank badge, progress to next rank, profile page.

Accept when: scoring tests pass (thresholds, caps, minimum moves) and ranks cannot be edited by a client.

---

## Phase 5: Medals and daily missions

**Goal:** Free cosmetic rewards and the first missions.

Tasks:
- Append-only medal ledger. No buying, selling, trading, gifting or cashing out.
- First missions only: Report for Duty, Victory, Spy Hunter. 3 per day, midnight reset on the server in the player's time zone, 10-medal completion bonus.
- Reveal clash-based mission progress only after the match ends.
- Cosmetic unlocks (board themes, piece designs, badges). No gameplay effect.

Accept when: changing the device clock gives no extra rewards, and cosmetics change nothing about the rules.

Do **not** build stakes or "bets" here. See `OPEN_DECISIONS.md`.

---

## Phase 6: Safety and launch checks

Tasks:
- Review every screen for kid safety. No free chat, filtered nicknames, mute/block/report work.
- Privacy policy and parental-consent flow, after the owner has checked PIPEDA and COPPA requirements.
- Rate limits and abuse checks on the server.
- App rating notes: simulated betting can affect ratings, so keep stakes out unless decided.
- Name and trademark check on the final title.

Accept when: the owner signs off the safety checklist.

---

## Phase 7 (later updates)

In this order, one at a time, each with its own spec confirmation:

1. Remaining missions (Top Secret, Flag Guardian, Breakthrough, Good Sport).
2. "Win Streak Medals", weekly free-entry tournaments, or "Battle Stakes", if the owner picks one.
3. Replays and spectating.
4. Computer opponent.
5. **4-player free-for-all** (unranked), as described in `PRODUCT_SPEC.md`.
