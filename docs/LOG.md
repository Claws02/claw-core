# Work log: claw-core

Newest first. One entry per piece of work, written in the same PR as the work:
what was done, how it was checked, and what's left. Plans live in [`STATUS.md`](STATUS.md).

## 2026-12-16 · A cover between GO! and a minigame's first frame

- **Did:** After GO! a minigame's file was fetched (over the network on its first play), its scene built in one blocking go, and its materials compiled the first time it drew: a beat of the empty ready board, then the game in one jump with a stutter. The intro card now starts fetching the game's file while it is read, and `_launchGame` puts a cover with the game's icon and name over the layer, lets it reach the screen, builds the game, and fades it after the game has drawn twice (`#mg-load-cover`, `loadCoverUp()` for QA). The cover is taken down on any end, including a failed launch.
- **Verified:** The module parses; HBD's arcade sweep checks the cover never stays up more than 3 s into a game.
- **Left:** Phone check: the first play of a 3D game (Kart, Tank Clash) after a fresh install.

## 2026-12-16 · FINAL SCORE screen before the coins, in every game

- **Did:** New `minigames/FinalScore.js`: after every minigame the table sees each player's exact score in the game's own unit and the margin ("Red won by 2 goals", "Dead level at 3 rounds"), mirrored for both ends, then the coins scoreboard as before. Games report with `MinigameManager.reportScore(values, { unit, one, lower, fmt, label })` just before `onWin`; all 43 live games now do (races report finish times, golf strokes, Four in a Row the longest line, and so on). Works in a match, in the arcade, and with 3-4 seats. The coins screen's subtitle now says "Coins by place". Both templates call `reportScore`.
- **Verified:** `node minigames/tools/finalscore.test.mjs` (every registered game calls `reportScore`; margin wording for goals, times, three seats, draws, tiebreaks and a did-not-finish). Every changed file parses as a module. HBD probes run on the pointer bump.
- **Left:** Online rounds (HBD `SoloRound`) still show score and coins on one screen; a playthrough on a phone.

## 2026-12-12 · Adopt the CLAW repo standard

- **Did:** Added `docs/STATUS.md` (this repo's hand-off), `docs/LOG.md`, the session protocol in `CLAUDE.md` and the `.claude/hooks/docs-check.sh` Stop hook, which stops a session once if it changed files but not these two docs. Added `CLAUDE.md` session protocol.
- **Verified:** The hook was run against a scratch repo: clean tree passes, a code change without docs is stopped with the message, the second stop is let through, work plus docs passes. Links in moved files were checked with grep.
- **Left:** See STATUS Next up.

## Before this log

Last change: Nov 21, 2026 (TV screen mode, up to twelve seats). Earlier history is in git log and PR descriptions.
