# Status: claw-core

**Updated:** 2026-12-23 · **State:** Active
**One line:** The shared minigame engine behind HundredBlockDash and CLAWGames: 46 live minigames, the manager, the 3D stage kit, the character rig and the phone-to-phone transport.

This is the hand-off. Read it first; update it in the same PR as the work (see `CLAUDE.md`, Session protocol). History goes in [`LOG.md`](LOG.md).

## In flight

- **Twelve on a TV** (branch `claude/tv-twelve`, on top of `claude/tv-upright`, Dec 23): Bumper Cars, Tag, Musical Chairs, Snowball Fight, Block Party and Sack Race seat up to 12 on a CLAWGames TV.
- **Screen mode upright** (branch `claude/tv-upright`, Dec 23): 12 games draw their second player upright on a CLAWGames TV, and Shell Game keeps picks hidden there. Behind `isScreen()`, so HundredBlockDash is unchanged. Then CLAWGames pins it.

## Next up (ranked)

1. Play-test the three fast games on a phone (below), then the next fast ones from the Dec 21 pitch if Caleb wants them: King of the Hill, Team Tug (the first team game), Whack Attack, Floor Is Lava, Stampede Count.
2. Minigame plan Phase 1: the match lab plus scorecard (`minigames/PLAN.md` §7).
3. Phase 2: finish the `Match.js` pilot (Express, Light Cycles, Lily Pad, Rooftop Run moved onto it; browser check pending).
4. Phase 3: batches of about 4 games, worst first, one PR each, then the HBD and CLAWGames submodule bumps.

## Later / ideas

Nothing recorded.

## Waiting on Caleb

- Merge the fast-minigames PR here, then the HBD and CLAWGames bumps. Phone checks: Sweeper's jump on a tap (not too late on a real touch screen), Coin Rush's dash on a tap while friends drag, Sky Fall at four on an iPhone (frame rate with many rocks).
- Play-test each batch after it merges (the plan's step 5).
- Which unmerged golf branches to keep (listed in the repo-standard PR).

## Known issues

- A new game must call `reportScore()` before `onWin`, or it skips the FINAL SCORE screen; `node minigames/tools/finalscore.test.mjs` catches it.

## Read more

- `minigames/PLAN.md`: the roster plan, rubric and gates.
