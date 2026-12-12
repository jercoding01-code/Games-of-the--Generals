# Open decisions

Things the owner has not settled. The agent must **ask**, not guess. Delete an item once it is decided and move the answer into `PRODUCT_SPEC.md`.

## Product

1. **Final rank.** Is "General" the single top rank after Colonel, or do players climb 1-Star through 5-Star General? Also set the win thresholds for Major, Lieutenant Colonel, Colonel and above (suggested: growing gaps after Captain at 30 wins).
2. **Bets in ranked matches.** Choose one:
   - "Battle Stakes": both players stake the same free, non-cash medals, winner takes them.
   - "Win Streak Medals" or weekly free-entry tournaments with badge rewards.
   - Nothing for now.
   Real-money or cashable bets are **not** an option without legal advice from a gaming lawyer.
3. **Kids and "challenge anyone".** Can child profiles challenge any online player, or only family and parent-approved opponents? (Recommended: approved opponents only, with preset messages, block and report.)
4. **Who the game is for at launch.** Family only (invite-only room codes), or open to the public including other families' children? Public launch triggers PIPEDA and COPPA checks.
5. **Turn timer & setup timer length** for ranked play (suggested 60s turn timer; decide whether timeout is instant forfeit or multi-strike, setup timeout duration, and whether family games can turn timers off).
6. **Repeated-move rule** to stop endless games, and whether draws exist.
7. **Same-opponent daily win cap** and the **minimum moves** before a result counts. (Suggested: a few wins per opponent per day; a small minimum number of moves per side.)

## Name and legal

8. **Game name.** "Generals" is a working title. Check whether "Game of the Generals" can be used commercially before launch.
9. **Privacy and children's rules** (PIPEDA, COPPA): decide with proper advice whether parental consent, a privacy policy and age checks are needed.

## Technical

10. **Hosting choices.** Which static host, which Node host, and whether Supabase's free tier is enough. Check current limits before choosing.
11. **Child login method.** Nickname + password, or PIN with a family code or remembered device.
12. **Rating beyond wins.** Rank is based on total wins. Decide later whether Quick Match also uses a hidden skill rating.
