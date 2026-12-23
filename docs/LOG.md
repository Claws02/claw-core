# Work log: claw-core

Newest first. One entry per piece of work, written in the same PR as the work:
what was done, how it was checked, and what's left. Plans live in [`STATUS.md`](STATUS.md).

## 2026-12-23 · Twelve on a TV: Bumper Cars, Tag, Musical Chairs, Snowball Fight, Block Party, Sack Race

- **Did:** Caleb asked (Dec 23) for more games that can be 12-player. In screen mode (a CLAWGames TV, where every player has their own phone) these four now seat up to 12, as Sumo Spheres does; phones and HundredBlockDash still stop at four. StageKit: `seatSpan(slot)` (where along its edge a seat sits, from the TV's zone grid past four) and `maxSeats()` (4, or 12 on a TV). Bumper Cars: the rink grows with the square root of the count past four. Tag: the yard as it is, runners start under their own zones. Musical Chairs: already a chair each less one; only the cap moved. Snowball Fight: the yard widens by a whole 10-wide yard, walls and all, for every two seats a side past four, with a trodden line between neighbours. Block Party: a line of up to twelve smaller dancers closer together, the camera further back, each cue card's marks in two rows of six. Sack Race: up to twelve narrower lanes, smaller racers, the camera higher and further back.
- **Verified:** `node --check`. In CLAWGames (`claude/tv-twelve`, pinned here): `qa/tvsweep.js` runs each at 12 phones on a 1280x720 TV with a picture. Phones untouched (every change is behind `isScreen()`).
- **Left:** real 12-player feel: Tag's yard may be crowded at 12, Musical Chairs at 12 is 11 rounds (about 2 minutes), Bumper Cars' knockout target, whether Block Party's dancers and Sack Race's far lanes read from a sofa.

## 2026-12-23 · Screen mode: the second player upright on a TV, in 12 more games

- **Did:** CLAWGames' TV runs games with the phones as touchpads (CLAWGames `docs/TV_GAMES.md`, Caleb asked Dec 23 for every game to work like Sumo Spheres). Its sweep's pictures showed 12 claw-core games drawing the second player's half, or its words, turned round for the far end of a phone, which is upside down on a TV. In screen mode only (`MinigameLayout.isScreen()`, which HundredBlockDash never turns on), these now draw P2 upright and take P2's touches the right way up: Mine Cart Mayhem and Vault Heist (HUD halves), Shape Snap (the top label), Speed Boat, Bowling and Tree Climb (P2's camera no longer rolled; steering, the flick and left/right taps unflipped to match), Clear Out, Orb Deflect and Puck (P2's canvas words drawn upright in P2's half), Four in a Row (P2's arrows still point into the board, the words upright along the top), Memory Match (P2's HUD upright above the grid), Rhythm Forge (the board never turns and the lanes aren't mirrored). StageKit `seatEdge`: on a TV it said 'bottom' for every seat, so every game that starts a seat on its own side (Snowball Fight, Bumper Cars, Tag, Turf War, Lily Pad Leap, Red Light, Coin Rush, Sky Fall, Sweeper) put every player on the near side; it now gives the seat's zone edge (the top half at two, the top row past four), and nothing is turned. Tank Clash: P2's stick-and-fire half is no longer turned on a TV (CLAWGames gives Tank Clash a two-finger pad). Shell Game: two players on a TV get upright zones like three or four (at two, P2's LEFT/MIDDLE/RIGHT row was turned and its LEFT landed on the table's right), and on a TV a pick no longer lights its button before the reveal, because every player sees every button.
- **Verified:** `node --check` on every file. In CLAWGames, pinned to this branch: `qa/tvsweep.js` pictures of each game on a 1280x720 TV, and `qa/tvlive.js`, on GitHub Actions (CLAWGames `claude/tv-upright`). Phones are untouched (every change is behind `isScreen()`).
- **Left:** real TV and phones. Shell Game's phone pad doesn't show your own pick.

## 2026-12-21 · Three fast minigames: Sweeper, Coin Rush, Sky Fall

- **Did:** Caleb asked for faster-paced minigames for both apps. Pitched eight; built the top three on the 3D stage (face-off hold, overhead camera, live at 2-4 seats, bots in empty seats). `minigames/Sweeper.js`: a striped crane arm sweeps a turntable at ankle height; tap to jump; it speeds up, a second arm joins at 12 s (2.65 rad behind, so two seats across the deck are not hit on one frame), and it reverses after an amber warning (2.5 flashes/s). Three hearts; last one standing; ends itself near 28 s, 40 s net. `minigames/CoinRush.js`: 20 s on the fountain park lawn; drag to run, tap to dash; a dash into a rival spills up to 3 of their coins; showers from the fountain every 5 s; gems worth 3; coin game (R6b, payout capped at 30); pop rate scales with seats. `minigames/SkyFall.js`: meteors with growing shadows and a blast ring, some aimed at players; two hearts; from 22 s the METEOR STORM aims every rock and the rope pulls in to 40% by 33 s; 40 s net. Both elimination games report hits taken (lower is better) so the FINAL SCORE screen never reads "level". Registry rows in every table (`MG_TYPES`, `MG_INFO` with `descPlain` for Coin Rush, `MG_NET 'local'`, `MG_SHAPE 'arena'`, `MG_ORIENTATION_MAP 'faceoff'`, `MG_PROFILE live seats [2, 4]`) and `MG_MODULES`. Also merged `6fe45ff` so #47/#48 (stranded on stacked branches) reach main.
- **Verified:** through both apps, per CLAUDE.md. HBD: `qa/sweeper.js`, `qa/coinrush.js`, `qa/skyfall.js` (real taps and drags, each rule, a hard bot beats an idle player, no leaks, no errors), `qa/fourstage.js` (each of four seats drives only its own figure), `QA_ONLY=... qa/livegames.js 3 4` (55/55), `qa/arcade.js` (FINAL SCORE then coins, no mesh drift), `qa/surfaces.js` (the one failure, MG_NET vs wire for six parallel games, predates this), `npm run check`, `qa/ci-smoke.js`. CLAWGames: `QA_ONLY=... qa/smoke.js` (all three end to end). `node minigames/tools/finalscore.test.mjs` (46/46), `node net/transport.test.mjs`. Four-bot rounds measured by game clock: Sweeper 13-21 s, Coin Rush 20 s, Sky Fall 28-33 s.
- **Left:** phone play-tests (STATUS, Waiting on Caleb). No intro clips yet (both apps fall back to the still card). Local only: not playable across phones; Coin Rush is the best candidate for `parallel` later.

## 2026-12-19 · Steadier matchmaking: an app's own relay list and a real fallback

- **Did:** `net/NetTransport.js`: an app can name the Nostr relays its rooms signal through (`RELEASE.nostrRelays`, `wss://` only); without one, Trystero keeps picking 5 of its built-in relays from the app id, as before (HBD unchanged). After joining over Nostr, a join now waits up to 6 s (`SIGNAL_WAIT_MS`) for one relay socket to open and moves to the BitTorrent trackers if none does. Before, `joinRoom` never threw on dead relays, so the torrent fallback could never run. New `signal()` reports the strategy and how many relay sockets are open, for a "can't reach matchmaking" hint.
- **Verified:** `node net/transport.test.mjs` (13 checks, stubbed Trystero: list passed through, non-wss entries dropped, fallback after the wait, early exit when a relay opens, forced strategy never falls back, no list = no change). `node --check`. CLAWGames runs its probes on the pointer bump.
- **Left:** Real-network proof is CLAWGames' new online CI job and a phone test. Two phones meet only on the same strategy, so a phone that fell back to torrent can't see one that stayed on Nostr.

## 2026-12-17 · Speed Boat river map, in the race and on the end screen

- **Did:** New `minigames/CourseMap.js`: a strip from the start to the flag with a dot and name for each racer. Speed Boat draws it during the race: two players on one phone get two strips back to back where the halves meet, each turned to face its own player; one boat per phone gets one strip along the top with the other phones' boats. `reportScore` takes an optional `track` (0..1 per seat) and the FINAL SCORE screen draws the same map under the scores; Speed Boat sends it. `MG_COURSE.speedboat` in the registry turns an online score back into a course position so HBD's online results can draw the map too.
- **Verified:** `node minigames/tools/finalscore.test.mjs` (new cases: positions pass through, are kept on the river, a short list is dropped) and `match.test.mjs`; every changed file parses. Pictures come from HBD's Speed Boat-only sweep on the pointer bump.
- **Left:** Phone check: a two-player race on one phone, and an online race.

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
