// node minigames/tools/finalscore.test.mjs
//
// Every live minigame has to report its score for the FINAL SCORE screen, or
// the table goes straight to the coins without seeing how close it was. This
// fails if a game registered in MinigameManager never calls reportScore(), and
// checks the margin wording the screen prints.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { normalise, marginLine } from '../FinalScore.js';

const dir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const mgr = fs.readFileSync(path.join(dir, 'MinigameManager.js'), 'utf8');
const files = [...mgr.matchAll(/:\s*\(\)\s*=>\s*import\('\.\/([A-Za-z0-9_]+\.js)'\)/g)].map(m => m[1]);
let fail = 0;
const missing = files.filter(f => !/\breportScore\(/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
if (missing.length) { fail++; console.log('NO SCORE REPORTED:', missing.join(', ')); }
console.log(`${files.length} live games, ${files.length - missing.length} report a score`);

const eq = (got, want, what) => { if (got !== want) { fail++; console.log(`FAIL ${what}: got "${got}", want "${want}"`); } };
const N = ['Red', 'Blue', 'Green'];
eq(marginLine(normalise([3, 1], { unit: 'goals', one: 'goal' }), 0, N), 'Red won by 2 goals', 'two goals');
eq(marginLine(normalise([2, 3], { unit: 'goals', one: 'goal' }), 1, N), 'Blue won by 1 goal', 'one goal');
eq(marginLine(normalise([2, 2], { unit: 'rounds', one: 'round' }), -1, N), 'Dead level at 2 rounds', 'draw');
eq(marginLine(normalise([31.2, 29.7], { lower: true, fmt: v => v.toFixed(1) + 's' }), 1, N), 'Blue won by 1.5s', 'time');
eq(JSON.stringify(normalise([40.1, '63% down river'], { lower: true, track: [1, 0.634] }).track), '[1,0.634]', 'course map positions pass through');
eq(normalise([40.1, 50], { track: [2, -1] }).track.join(), '1,0', 'course map positions stay on the river');
eq(normalise([40.1, 50], { track: [1] }).track, null, 'a short course list is dropped');
eq(marginLine(normalise([5, 9, 7], { unit: 'pins', one: 'pin' }), 1, N), 'Blue won by 2 pins over Green', 'three seats');
eq(marginLine(normalise([42.1, '80% round'], { lower: true }), 0, N), 'Red finished first', 'did not finish');
eq(marginLine(normalise([4, 4], { unit: 'rounds', one: 'round' }), 0, N), 'Level at 4 rounds, Red took it on the tiebreak', 'tiebreak');
console.log(fail ? `${fail} problem(s)` : 'final score: ok');
process.exit(fail ? 1 : 0);
