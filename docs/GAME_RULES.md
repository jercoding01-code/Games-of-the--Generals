# Game rules (source of truth for the engine)

Every rule here is already implemented and tested in `src/engine.ts`. If a rule changes, change this file, the engine and the tests together.

## Board

- 9 columns by 8 rows. Coordinates are `board[row][col]`, rows 0-7, columns 0-8.
- Player 0 starts in rows 5-7 and advances toward row 0. Player 1 starts in rows 0-2 and advances toward row 7.
- The UI turns the board around for Player 1 so their army is always at the bottom.

## Pieces (21 per player)

| Piece | Short | Count |
|---|---|---|
| 5-Star General | 5★ | 1 |
| 4-Star General | 4★ | 1 |
| 3-Star General | 3★ | 1 |
| 2-Star General | 2★ | 1 |
| 1-Star General | 1★ | 1 |
| Colonel | COL | 1 |
| Lieutenant Colonel | LTC | 1 |
| Major | MAJ | 1 |
| Captain | CPT | 1 |
| 1st Lieutenant | 1LT | 1 |
| 2nd Lieutenant | 2LT | 1 |
| Sergeant | SGT | 1 |
| Private | PVT | 6 |
| Spy | SPY | 2 |
| Flag | FLAG | 1 |

Officer strength, highest first: 5★ > 4★ > 3★ > 2★ > 1★ > COL > LTC > MAJ > CPT > 1LT > 2LT > SGT.

## Setup

- Each player secretly places all 21 pieces inside their own three rows (27 squares, 6 stay empty).
- One piece per square. The exact set of 21 must be used.
- Players never see the other side's setup.
- Who moves first is decided randomly.

## Moves

- Players alternate turns. A turn is one piece moving one square forward, backward, left or right.
- No diagonal moves, no jumps, no passing.
- You cannot move onto your own piece or off the board.
- Moving onto an enemy piece is a **challenge** (a clash).

## Clashes (who is removed)

Checked in this order, where "attacker" is the piece that moved:

1. Any piece that challenges a **Flag** wins. This includes a Flag challenging the other Flag.
2. A **Flag** that challenges anything except a Flag loses.
3. **Spy vs Spy**: both removed.
4. **Spy vs Private**: the Private wins, whoever attacked.
5. **Spy vs any officer**: the Spy wins, whoever attacked.
6. Otherwise the higher rank wins. Every officer beats a Private. Equal ranks are both removed.

When the attacker wins, it takes the defender's square. When the defender wins, it stays put and the attacker is removed.

## What each player is told after a clash

- Both players learn only the **outcome**: attacker won, defender won, or both removed.
- A player is told the rank of **their own** piece that was involved ("Your Captain was eliminated"), never the enemy's.
- Piece IDs exposed in `PlayerView` are shuffled per match in `createGame()` so IDs never leak setup array order or piece ranks.
- The board shows the last move's origin and destination squares.
- When the game ends (except when cancelled on double disconnect), both armies, eliminated pieces, and the final clash's opposing rank are revealed.

## Winning

A player wins when any of these happens:

1. **Flag captured.** They capture the enemy Flag. If a player's own Flag is removed in any clash, they lose.
2. **Flag crosses the board.** Their Flag reaches the far row (row 0 for Player 0, row 7 for Player 1).
   - If no enemy piece is orthogonally next to it (diagonals do not count), they win immediately.
   - If an enemy piece is next to it, the enemy gets exactly one turn. **The arbiter does NOT announce to the opponent that the piece is a Flag** — only the Flag's owner sees the survival status in `PlayerView.flagRace`. If the Flag is still on the board after that turn, its owner wins. If the enemy captures it, the enemy wins.
3. **Opponent cannot move.** The player to move has no pieces left that can move.
4. **Concession.** A player concedes (see PRODUCT_SPEC for the leave and disconnect rules).
5. **Timer / Disconnect forfeit (server matches).** A player's turn timer expires (`timeout`), or a disconnected player fails to rejoin within the 2-minute reconnect window (`disconnect`).
6. **Cancelled match (no winner).** If both players disconnect past the grace window or the server aborts before completion (`cancelled`), `winner` is `null` and armies remain hidden.

## Not in the core engine yet (to add when decided)

- Repeated-move rule to stop endless games. Pick a simple rule (for example a draw or loss after the same position repeats a set number of times) and ask the owner before choosing.
- Draw handling, if the repeated-move rule creates draws.
