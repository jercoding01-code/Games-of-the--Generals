# Product spec

What to build, in the owner's words and decisions. Anything marked **(open)** is also in `OPEN_DECISIONS.md`: ask before building it.

## 1. Platform

- A **web app**, not a native app. Works on phones, tablets and computers from one codebase.
- Installable to the home screen as a PWA. Wrapping it for app stores later (for example with Capacitor) is a possible future step, not part of this build.
- Language: TypeScript for the whole project.

## 2. Game modes

### Ranked 1v1 (primary signed-in mode at launch)

- **Every signed-in Quick Match and timed 1v1 challenge is ranked.** There is no separate unranked public queue in the first versions.
- Guest private room-code games and untimed family games are **unranked** (players earn rank only when signed in).
- A player can **challenge anyone online** (see who is online with nickname and rank, send a challenge, the other accepts or declines).
- **Quick Match** pairs a player automatically, ideally with someone of similar rank.
- Original rules only (see `GAME_RULES.md`).

### Pass-and-play (already built)

- Two players, one device, with a "pass the device" cover screen between turns.
- Keep it as an offline practice and demo mode. It does not count for rank.

### 4-player free-for-all (later update, unranked)

Built last. Designed here so the engine does not block it.

- Four players at the same time, last Flag standing wins. Group games are **unranked**.
- Square or cross-shaped board with one setup zone per player; same 21 pieces each; clockwise turns with a 30-60 second timer.
- Only the two players in a clash learn the outcome in detail. Others see that a clash happened and which piece left, never ranks.
- A player is out when their Flag is captured. Their remaining pieces are removed from the board.
- A quitter's pieces are removed and play continues.
- Eliminated players can watch.
- Room codes for family games. Open lobbies for adults only.
- The "Flag reaches the far side" win needs a new definition on a four-sided board. Leave it out at first.
- Group games may still give medals toward daily missions.

## 3. Leaving, disconnecting and timers

- **A player cannot leave a ranked match until it is finished, except by conceding.**
- **Concede** is a button with an "Are you sure?" check. It counts as a loss for the player who conceded and ends the match.
- Closing the app or losing connection: the player has about **2 minutes to rejoin** the same match, otherwise they forfeit.
- **Turn timer** so nobody can stall: default **60 seconds** per turn in online play (with 90s and Off/untimed options in private room-code games). **On expiry, the active player forfeits the match (`timeout`).** **(open: exact ranked length, setup timer duration, and whether ranked uses instant forfeit or strikes)**
- Both players disconnect, or the server fails: **cancel the match** with no win or loss.
- A match that ends before both sides have made a minimum number of moves counts **no win** (anti-farming).

## 4. Rank ladder (the progression)

Players climb from **Private up to General**. Rank is earned by **defeating other players in ranked matches**. Losses never remove wins and never demote a player.

| Rank | Total ranked wins |
|---|---|
| Private | 0 |
| Sergeant | 5 |
| 2nd Lieutenant | 12 |
| 1st Lieutenant | 20 |
| Captain | 30 |
| Major, Lieutenant Colonel, Colonel, then General | **(open)** continue with growing gaps |

- Keep the thresholds in one config file so they are easy to tune.
- **(open)** Is "General" the single final rank, or do players climb 1-Star through 5-Star General?
- Rank is only a title, badge and board/piece theme unlock. **It never changes the army or the rules.** Everyone plays the same 21 pieces.
- The **server** awards rank. Clients cannot write wins.

### Anti win-farming

- Limit how many wins against the **same opponent** count per day.
- Quick Match makes arranged easy wins harder.
- A concession before each side has made a minimum number of moves counts no win.
- Instant forfeits give no points.

## 5. Medals and daily missions

Medals are a **free, non-cash reward currency**.

- Medals **cannot be bought, sold, traded, gifted or cashed out**. They only unlock cosmetics (board themes, piece designs, badges).
- Medals never affect rank. Promotions depend only on wins.
- The server awards all medals.

### Daily missions

- Each player gets **3 missions a day**: one easy (Report for Duty) and two others.
- Missions reset at midnight in the player's local time, **handled by the server**, so changing the device clock gives nothing.
- Completing all three gives a **10-medal bonus**.
- Missing a day costs nothing. Do not add streak pressure for kids.
- Conceded matches count only if both sides made enough moves. Limit mission progress from repeat games against the same opponent.
- Reveal clash-based mission progress **only after the match ends**, so "Spy Hunter complete!" does not leak a piece's identity.

| Mission | Medals |
|---|---|
| Report for Duty: finish 1 match | 10 |
| Victory: win 1 match | 20 |
| Spy Hunter: eliminate a Spy with a Private | 15 |
| Top Secret: take out a higher officer with a Spy | 15 |
| Flag Guardian: win with both Spies still alive | 20 |
| Breakthrough: move your Flag to the far row and win | 30 |
| Good Sport: send "Good game!" after a match | 5 |

**First version ships only** Report for Duty, Victory and Spy Hunter. Add the rest in updates.

### "Bets" idea (open)

The owner wants ranked matches to be different from existing apps and floated allowing bets. Decision so far:

- **Real-money or cashable bets are out of scope.** Canadian gambling law (Criminal Code Part VII) treats games with any element of chance as mixed chance and skill, and skill games are not automatically legal to wager on. A gaming lawyer must review before anything like this is built.
- Safer options to choose from **(open)**: **"Battle Stakes"** (both players agree to stake the same number of free medals, winner takes them, medals have no cash value) or **"Win Streak Medals"** and weekly free-entry tournaments with badge rewards.
- If built, stakes are **off for child profiles**, with no casino wording or graphics.
- Do not build any of this until the owner chooses.

## 6. Accounts and sign-in

Three ways in:

1. **Guest**: join a friend's game with a **private room code**. No account, no saved rank.
2. **Adult account**: email or Google sign-in. Keeps rank, stats, history, friends.
3. **Child profile**: created and managed by a parent. Nickname and password only. No real name, birthday, photo or child email.

Rules:

- Use **Supabase Auth**. Never roll your own login or password storage.
- Kids' logins need a nickname + password (or PIN with attempt limits and a family code or remembered device). Plan the extra setup this needs.
- Ship **guest play with private room codes first**. Add accounts once the game is fun and stable.
- Players earn rank only when signed in.

**(open)** Can children challenge anyone online, or only parent-approved opponents? See OPEN_DECISIONS.

## 7. Safety and privacy

- **No free-text chat.** Use preset messages only: "Good luck!", "Nice move!", "Well played!", "Good game!", "Thanks!".
- Give every player **Mute**, **Block** and **Report**, plus a short cooldown on preset messages.
- Nicknames are filtered. No real names or photos.
- Keep **child profiles apart from strangers** unless the owner decides otherwise: child profiles only face family or parent-approved players. Any public matchmaking is adults only. Self-entered age is not proof of age.
- If free chat is ever added: only between verified adults, off by default, with reporting and moderation. A self-entered age does not count as verification.
- Privacy law: in Canada **PIPEDA**, and **COPPA** for US children under 13. Verifiable parental consent and a clear privacy policy may be required. **Check before opening to the public.** The agent is not a lawyer; flag it and move on.
- Stakes and betting-like features are off for children.

## 8. Differentiation notes

Existing apps already offer online and ranked Game of the Generals (for example an iOS app with ranked matches, replays and leaderboards). This product should stand out through:

- Plays instantly in a browser, nothing to install.
- Kid-safe by design: no chat, parent-managed profiles.
- A clear beginner tutorial and rank guide.
- The Private-to-General promotion ladder and daily missions.
- Do not copy their name, art or code.

## 9. Content and legal reminders

- Confirm whether the name "Game of the Generals" can be used commercially. Use the working title **Generals** until the owner decides.
- Use original artwork, original code and original sounds.
