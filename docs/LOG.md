# Work log: claw-core

Newest first. One entry per piece of work, written in the same PR as the work:
what was done, how it was checked, and what's left. Plans live in [`STATUS.md`](STATUS.md).

## 2026-12-19 · Steadier matchmaking: an app's own relay list and a real fallback

- **Did:** `net/NetTransport.js`: an app can name the Nostr relays its rooms signal through (`RELEASE.nostrRelays`, `wss://` only); without one, Trystero keeps picking 5 of its built-in relays from the app id, as before (HBD unchanged). After joining over Nostr, a join now waits up to 6 s (`SIGNAL_WAIT_MS`) for one relay socket to open and moves to the BitTorrent trackers if none does. Before, `joinRoom` never threw on dead relays, so the torrent fallback could never run. New `signal()` reports the strategy and how many relay sockets are open, for a "can't reach matchmaking" hint.
- **Verified:** `node net/transport.test.mjs` (13 checks, stubbed Trystero: list passed through, non-wss entries dropped, fallback after the wait, early exit when a relay opens, forced strategy never falls back, no list = no change). `node --check`. CLAWGames runs its probes on the pointer bump.
- **Left:** Real-network proof is CLAWGames' new online CI job and a phone test. Two phones meet only on the same strategy, so a phone that fell back to torrent can't see one that stayed on Nostr.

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
