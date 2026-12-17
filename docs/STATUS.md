# Status: claw-core

**Updated:** 2026-12-17 · **State:** Active
**One line:** The shared minigame engine behind HundredBlockDash and CLAWGames: 43 live minigames, the manager, the 3D stage kit, the character rig and the phone-to-phone transport.

This is the hand-off. Read it first; update it in the same PR as the work (see `CLAUDE.md`, Session protocol). History goes in [`LOG.md`](LOG.md).

## In flight

- FINAL SCORE screen before the coins in every game (branch `claude/final-score-screen`); HBD pointer bump follows.
- Load cover between GO! and the first frame, game file fetched during the intro card (branch `claude/mg-load-cover`, stacked on the final score branch).
- Speed Boat river map during the race and on the FINAL SCORE screen (branch `claude/speedboat-map`, stacked on the load cover branch); HBD's online results draw it from `MG_COURSE`.

## Next up (ranked)

1. Minigame plan Phase 1: the match lab plus scorecard (`minigames/PLAN.md` §7).
2. Phase 2: finish the `Match.js` pilot (Express, Light Cycles, Lily Pad, Rooftop Run moved onto it; browser check pending).
3. Phase 3: batches of about 4 games, worst first, one PR each, then the HBD and CLAWGames submodule bumps.

## Later / ideas

Nothing recorded.

## Waiting on Caleb

- Play-test each batch after it merges (the plan's step 5).
- Which unmerged golf branches to keep (listed in the repo-standard PR).

## Known issues

- A new game must call `reportScore()` before `onWin`, or it skips the FINAL SCORE screen; `node minigames/tools/finalscore.test.mjs` catches it.

## Read more

- `minigames/PLAN.md`: the roster plan, rubric and gates.
