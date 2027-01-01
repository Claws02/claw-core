// ============================================================
// LIGHT CYCLES — spatial denial. Two trails, one arena, no way to share.
//
// The roster's fourth structural gap (docs/MINIGAME_BACKLOG.md): a game you win
// by taking space away from the other player rather than by out-scoring them.
// Both cycles move continuously and leave a solid wall behind. Crash into any
// wall — yours, theirs, or the arena's — and you lose the round.
//
// Every metre you take is a metre they cannot have, which is about as direct as
// interaction gets. The read is instant from across the room: two lines, one
// stops.
//
// Steering is a floating joystick per half — the same control Sumo Spheres uses.
// It appears wherever your thumb lands and you push the direction you want to
// go: up, down, left, right, in real screen terms. The first version asked you
// to tap to the left or right OF YOUR CYCLE, relative to the way it was facing,
// which meant working out your own heading before every turn and inverting the
// whole control every time you drove downward. Absolute directions need no
// mental arithmetic and read the same for both players once their half is
// turned around.
//
// Best of 3 rounds. The arena shrinks each round so a stalemate can't run long,
// and each round opens with a brief grace period so one twitch at the start is
// never the whole match.
//
// On a TV up to twelve (a big room): a finer grid between two rows of score
// strips, everybody in their own colour with their name by them, the walls
// closing in for real once a round has run a while, and three rounds with a
// point for every rider you outlast (Match.js, createTally).
// ============================================================

import { state } from '../../AppHost.js';
import { sfx, haptic } from '../engine/AudioManager.js';
import { registerMinigameCleanup, slotCount, isBotSlot, seatFor, reportScore, extendWatchdog } from './MinigameManager.js';
import { zonesFor, isScreen } from '../config/MinigameLayout.js';
import { accent, seat, place, maxSeats, bigRoom, padScale, hidePill, inkOn, edgeH } from '../engine/StageKit.js';
import { createMatch, createTally } from './Match.js';

// ── Tunables ────────────────────────────────────────────────────────────────
const WIN_ROUNDS  = 2;      // best of 3
const MAX_ROUNDS  = 3;
const CELL0       = 26;     // grid cell size in css px (trail thickness)
const BIG_ROWS    = 30;     // a big room's grid: this many rows on any TV
let   CELL        = CELL0;
const SPEED       = 5.4;    // cells per SECOND (R1)
const CLOSE_AT    = 18, CLOSE_EVERY = 0.9;   // big room: s into a round, and s per cell, the walls close in
const GRACE       = 0.9;    // s at round start where a crash is undone
// No round clock. A round ends when somebody crashes, full stop — cutting it
// off at 15 s and awarding it on floor area decided rounds that were still
// being played, and "more ground" is not what anybody thinks they are competing
// for while they are dodging a wall.
//
// It still terminates on its own: the grid is finite, every step fills a cell
// permanently, and the arena closes in a further slice each round, so the space
// available strictly shrinks until a crash is forced.
const GAP         = 1250;   // ms between rounds
// Wall closed in per round, as a FRACTION of each axis rather than a cell
// count. This was [0, 2, 4] cells, which is not the same squeeze on every
// screen: CELL is a fixed 26 css px, so a tablet lays out around 31 columns and
// loses 13% of its width by round three, while a phone lays out around 15 and
// loses more than half of it. The round-three arena on a phone was a corridor.
// Taken per axis and proportionally, every screen loses the same share of the
// same shape, and the tablet's numbers — which are the ones this was tuned on —
// come out unchanged.
const MARGIN_FRAC = [0, 0.065, 0.13];
const JOY_R       = 50;     // joystick base radius, css px

// ── Module state ────────────────────────────────────────────────────────────
let _done = false, _onWin = null, _isBot = false, _botSkill = 0.55;
let _overlay = null, _canvas = null, _ctx = null, _dpr = 1;
let _af = null, _last = 0;
let _W = 0, _H = 0, _cols = 0, _rows = 0, _ox = 0, _oy = 0;
let _n = 2;                       // slots, not seats
let _grid = null;                 // Int8Array: 0 empty, slot+1 = that slot's trail
let _cycles = [];                 // { cx, cy, dir, fx, fy, alive }
let _wins = [], _match = null;
let _zones = [];                  // input quadrants — the ARENA stays whole
let _round = 0;
let _roundT = 0, _graceT = 0;
let _between = false;
let _mx = 0, _my = 0;        // wall thickness in cells, per axis
let _mFrac = 0;              // this round's share, re-applied on resize
let _flash = 0, _flashMsg = '';
let _botCd = [];                  // one cooldown per bot
let _sticks = [];
let _big = false, _band = 0, _shut = 0, _tint = [];   // big room: the strips' height, cells closed in, colours
const _cleanups = [];
const _timers   = [];

// Direction indices: 0 up, 1 right, 2 down, 3 left.
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];

// What a rider is drawn in: their player's own colour, the head paler.
function _colours(i) {
    const c = state.players[seatFor(i)]?.color ?? 0xffffff;
    const mix = k => '#' + [16, 8, 0].map(s => { const v = (c >> s) & 255; return Math.round(v + (255 - v) * k).toString(16).padStart(2, '0'); }).join('');
    return { text: mix(0.15), trail: mix(0), head: mix(0.45) };
}

function _after(fn, ms) {
    const id = setTimeout(() => { _timers.splice(_timers.indexOf(id), 1); fn(); }, ms);
    _timers.push(id);
    return id;
}

// ── Lifecycle ───────────────────────────────────────────────────────────────
export function start(isBot, onWin, botSkill = 0.55) {
    if (!state.mgActive) return;
    _done = false; _onWin = onWin; _isBot = isBot; _botSkill = botSkill;
    _n = Math.max(2, Math.min(maxSeats(), slotCount()));   // up to 12 on a TV (screen mode)
    _wins = new Array(_n).fill(0); _botCd = new Array(_n).fill(0);
    // A round where everybody crashes doesn't use one up; level after three is sudden death.
    _big = bigRoom(); _shut = 0;
    _tint = Array.from({ length: _n }, (_, i) => _colours(i));
    _match = _big ? createTally({ seats: _n, rounds: MAX_ROUNDS, type: 'lightcycles' })
        : createMatch({ seats: _n, firstTo: WIN_ROUNDS, maxRounds: MAX_ROUNDS, type: 'lightcycles' });
    _round = 0; _last = 0; _between = false;
    _mFrac = 0; _mx = 0; _my = 0;
    _flash = 0; _flashMsg = ''; _sticks = [];
    registerMinigameCleanup(_destroy);   // R3
    if (_big) _cleanups.push(hidePill());
    _build();
    requestAnimationFrame(() => requestAnimationFrame(() => {
        if (_done) return;
        _resize();
        _startRound();
        _af = requestAnimationFrame(_tick);
    }));
}

// ── DOM (R2) ────────────────────────────────────────────────────────────────
function _build() {
    const mg = document.getElementById('minigame-layer');
    if (_overlay) { _overlay.remove(); _overlay = null; }

    _overlay = document.createElement('div');
    _overlay.style.cssText =
        'position:absolute;inset:0;overflow:hidden;touch-action:none;background:#05070f;';

    _canvas = document.createElement('canvas');
    _canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
    _overlay.appendChild(_canvas);
    _ctx = _canvas.getContext('2d');

    _buildSticks();

    const onResize = () => _resize();
    window.addEventListener('resize', onResize);
    _cleanups.push(() => window.removeEventListener('resize', onResize));

    mg.appendChild(_overlay);
    document.getElementById('mg-neutral').textContent = 'STEER WITH YOUR STICK — DON\'T CRASH!';
}

// A floating joystick per player. The ring appears under the thumb and the knob
// swings around it; pushing past a dead zone picks the nearest of the four
// compass directions, in the player's own frame.
//
// THE ARENA IS NOT DIVIDED. This is the shape the layout module calls ARENA: one
// grid the size of the screen that everybody rides on, because carving it into
// quarters would make four private mazes rather than one contested space — and
// cutting the other rider off is the entire game. What IS divided is the INPUT:
// zonesFor() hands out a quadrant each, and a thumb in your quadrant steers your
// cycle. The trails still cross the whole screen.
function _buildSticks() {
    _sticks = [];
    const w = _overlay.clientWidth || window.innerWidth;
    const h = _overlay.clientHeight || window.innerHeight;
    const zones = zonesFor(_n, w, h);
    for (let pid = 0; pid < _n; pid++) {
        const color = _tint[pid].text;
        const zr = zones[pid].rect;
        const far = zones[pid].rot === 180;

        const zone = document.createElement('div');
        zone.style.cssText = [
            'position:absolute;z-index:5;',
            `left:${zr.x}px;top:${zr.y}px;width:${zr.w}px;height:${zr.h}px;`,
        ].join('');

        const base = document.createElement('div');
        base.style.cssText = [
            'position:absolute;left:50%;top:calc(100% - 84px);transform:translate(-50%,-50%);',
            `width:${JOY_R * 2}px;height:${JOY_R * 2}px;border-radius:50%;`,
            'background:rgba(255,255,255,0.05);border:2px solid rgba(255,255,255,0.15);',
            'pointer-events:none;opacity:.35;',
            'transition:left .16s ease, top .16s ease, opacity .16s ease;',
        ].join('');
        const knob = document.createElement('div');
        knob.style.cssText = [
            'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);',
            'width:42px;height:42px;border-radius:50%;pointer-events:none;',
            `background:${color};box-shadow:0 0 14px ${color};opacity:.88;`,
            'transition:transform .05s;',
        ].join('');
        base.appendChild(knob);
        if (_big) base.style.display = 'none';       // twelve sticks over the arena, and the thumbs are on the phones
        zone.appendChild(base);
        _overlay.appendChild(zone);
        _sticks[pid] = { base, knob, zone, origin: null, pointerId: null };

        // The stick rests at the player's own outer edge, where their thumb is.
        const restTop = far ? '84px' : 'calc(100% - 84px)';

        const park = () => {
            const st = _sticks[pid];
            if (!st) return;
            st.base.style.transition = 'left .16s ease, top .16s ease, opacity .16s ease';
            st.base.style.left = '50%';
            st.base.style.top  = restTop;
            st.base.style.opacity = '.35';
            st.knob.style.transform = 'translate(-50%,-50%)';
            st.origin = null; st.pointerId = null;
        };
        base.style.top = restTop;

        const onDown = e => {
            const st = _sticks[pid];
            if (_done || !st || st.pointerId !== null) return;
            if (isBotSlot(pid)) return;
            e.preventDefault();
            try { zone.setPointerCapture(e.pointerId); } catch (err) {}
            const r = zone.getBoundingClientRect();
            const cx = Math.max(JOY_R, Math.min(r.width  - JOY_R, e.clientX - r.left));
            const cy = Math.max(JOY_R, Math.min(r.height - JOY_R, e.clientY - r.top));
            st.base.style.transition = 'opacity .1s ease';
            st.base.style.left = cx + 'px';
            st.base.style.top  = cy + 'px';
            st.base.style.opacity = '1';
            st.pointerId = e.pointerId;
            // (On a big room's TV the zone is small: the stick is wherever the thumb is, edges included.)
            st.origin = _big ? { x: e.clientX, y: e.clientY } : { x: r.left + cx, y: r.top + cy };
        };
        const onMove = e => {
            const st = _sticks[pid];
            if (_done || !st || st.pointerId !== e.pointerId || !st.origin) return;
            e.preventDefault();
            let dx = e.clientX - st.origin.x, dy = e.clientY - st.origin.y;
            const dist = Math.hypot(dx, dy);
            const kOff = JOY_R - 21;
            const cl = dist > JOY_R ? JOY_R / dist : 1;
            st.knob.style.transform =
                `translate(calc(-50% + ${(dx * cl / JOY_R * kOff).toFixed(1)}px), ` +
                `calc(-50% + ${(dy * cl / JOY_R * kOff).toFixed(1)}px))`;
            // Dead zone, so resting a thumb doesn't steer.
            if (dist < JOY_R * 0.42 * padScale(false, _W, _H)) return;
            // The push direction IS the travel direction, for both players.
            //
            // P2's input used to be inverted on both axes on the reasoning that
            // their half is upside-down — but this arena is not split into
            // halves. It is ONE grid drawn once, unrotated, and both players are
            // looking at the same picture of it. So a thumb pushed toward a
            // patch of empty floor should send the cycle at that patch, whoever
            // pushed it. The inversion meant P2 pushing away from themselves
            // drove straight back at their own trail — every single time.
            const dir = Math.abs(dx) > Math.abs(dy)
                ? (dx > 0 ? 1 : 3)         // right : left
                : (dy > 0 ? 2 : 0);        // down  : up
            _steer(pid, dir);
            // Past the turn the stick follows the thumb, so the next one is a short push too.
            if (_big) st.origin = { x: e.clientX, y: e.clientY };
        };
        const onUp = e => {
            const st = _sticks[pid];
            if (!st || st.pointerId !== e.pointerId) return;
            e.preventDefault();
            try { zone.releasePointerCapture(e.pointerId); } catch (err) {}
            park();
        };

        zone.addEventListener('pointerdown',   onDown);
        zone.addEventListener('pointermove',   onMove);
        zone.addEventListener('pointerup',     onUp);
        zone.addEventListener('pointercancel', onUp);
        _cleanups.push(() => {
            zone.removeEventListener('pointerdown',   onDown);
            zone.removeEventListener('pointermove',   onMove);
            zone.removeEventListener('pointerup',     onUp);
            zone.removeEventListener('pointercancel', onUp);
        });
    }
}

// Point the cycle at an absolute direction. Reversing into your own neck is
// ignored rather than punished — the same forgiveness the tap control had.
function _steer(pid, dir) {
    const c = _cycles[pid];
    if (!c || !c.alive || _between) return;
    if (dir === c.dir) return;
    if (dir === (c.dir + 2) % 4) return;          // no instant U-turn
    c.dir = dir;
    sfx('seq_lit');
    if (pid === 0) haptic([8]);
}

function _resize() {
    if (!_canvas || !_overlay) return;
    _dpr = Math.min(window.devicePixelRatio || 1, 2);   // R4
    _W = _overlay.clientWidth; _H = _overlay.clientHeight;
    _canvas.width  = Math.round(_W * _dpr);
    _canvas.height = Math.round(_H * _dpr);
    _ctx.setTransform(_dpr, 0, 0, _dpr, 0, 0);
    _band = _big ? edgeH(_H) - 8 : 0;
    CELL = _big ? Math.max(8, Math.floor((_H - _band * 2) / BIG_ROWS)) : CELL0;
    _cols = Math.max(9, Math.floor(_W / CELL));
    _rows = Math.max(15, Math.floor((_H - _band * 2) / CELL));
    _ox = Math.round((_W - _cols * CELL) / 2);
    _oy = Math.round((_H - _rows * CELL) / 2);
    if (!_grid || _grid.length !== _cols * _rows) _grid = new Int8Array(_cols * _rows);
    _applyMargin();
}

// Cells of wall on each axis for this round's share. Re-derived on resize so a
// rotation mid-round keeps the arena the same proportion of the screen rather
// than the same number of cells. Any non-zero share is worth at least one cell:
// a shrink nobody can see is not a shrink.
function _applyMargin() {
    _mx = (_mFrac > 0 ? Math.max(1, Math.round(_cols * _mFrac)) : 0) + _shut;
    _my = (_mFrac > 0 ? Math.max(1, Math.round(_rows * _mFrac)) : 0) + _shut;
}

// ── Rounds ──────────────────────────────────────────────────────────────────
function _startRound() {
    if (_done) return;
    if (_big) extendWatchdog(90000);
    _shut = 0;
    const next = _match.begin();
    _round = next.round;
    _between = false;
    _roundT = 0;
    _graceT = GRACE;
    _mFrac = MARGIN_FRAC[Math.min(_round - 1, MARGIN_FRAC.length - 1)];
    _applyMargin();
    _grid.fill(0);
    // Facing the middle from each end: P1 comes up from the bottom, P2 comes
    // down from the top, so the first contested ground is dead centre.
    // Offset lanes on purpose. Head-to-head in the same column meant that doing
    // nothing produced a mutual head-on crash every single round — a boring
    // default that made the opening about chicken rather than about space.
    // Started apart, the first decision is where to cut the other one off.
    // Everybody starts on an edge facing the middle, spread so the first
    // contested ground is dead centre and nobody begins in anybody's path.
    // Four riders take the four edges; three take three of them.
    const lo = i => Math.max(1 + _mx, i);
    const hi = i => Math.min(_cols - 2 - _mx, i);
    const loR = i => Math.max(1 + _my, i);
    const hiR = i => Math.min(_rows - 2 - _my, i);
    const STARTS = [
        () => ({ cx: lo(Math.floor(_cols * 0.32)), cy: hiR(_rows - 3 - _my), dir: 0 }),  // bottom, up
        () => ({ cx: hi(Math.ceil(_cols * 0.68)),  cy: loR(_my + 2),         dir: 2 }),  // top, down
        () => ({ cx: lo(_mx + 2),                  cy: loR(Math.floor(_rows * 0.32)), dir: 1 }),  // left, right
        () => ({ cx: hi(_cols - 3 - _mx),          cy: hiR(Math.ceil(_rows * 0.68)),  dir: 3 }),  // right, left
    ];
    // A big room: half along the bottom heading up, half along the top heading
    // down, the two rows out of step so nobody is head-on with anybody.
    const line = i => {
        const p = place(i), inner = _cols - 2 * _mx;
        const cx = _mx + Math.min(inner - 1, Math.floor((p.i + (p.near ? 0.25 : 0.75)) / p.of * inner));
        return p.near ? { cx, cy: _rows - 3 - _my, dir: 0 } : { cx, cy: _my + 2, dir: 2 };
    };
    _cycles = Array.from({ length: _n }, (_, i) => ({ ...(_big ? line(i) : STARTS[i]()), alive: true, outAt: Infinity }));
    _cycles.forEach((c, i) => _set(c.cx, c.cy, i + 1));
    _flash = 0.9; _flashMsg = next.label;
    sfx('go');
    const neu = document.getElementById('mg-neutral');
    if (neu) neu.textContent = _big ? next.label : `ROUND ${_round}   ${_wins.join(' · ')}`;
}

function _idx(x, y) { return y * _cols + x; }
function _get(x, y) {
    if (x < _mx || y < _my || x >= _cols - _mx || y >= _rows - _my) return -1;  // wall
    return _grid[_idx(x, y)];
}
function _set(x, y, v) { if (x >= 0 && y >= 0 && x < _cols && y < _rows) _grid[_idx(x, y)] = v; }

// ── Loop (R1) ───────────────────────────────────────────────────────────────
function _tick(now) {
    if (!state.mgActive || _done) return;
    _af = requestAnimationFrame(_tick);
    const dt = _last === 0 ? 1 / 60 : Math.min((now - _last) / 1000, 0.1);
    _last = now;
    _flash = Math.max(0, _flash - dt);

    if (!_between) {
        _roundT += dt;
        _graceT = Math.max(0, _graceT - dt);
        for (let pid = 0; pid < _n; pid++) if (isBotSlot(pid)) _botThink(pid, dt);
        _step(dt);
        if (_big && !_between) _closeIn();
    }
    _draw();
}

// A big room's round has to end: ten people are watching the last two. Past
// CLOSE_AT the walls come in a cell at a time, and take anyone they reach.
function _closeIn() {
    const want = Math.max(0, Math.floor((_roundT - CLOSE_AT) / CLOSE_EVERY) + 1);
    if (want <= _shut) return;
    if (!_shut) { _flash = 1.2; _flashMsg = 'THE WALLS ARE CLOSING IN'; sfx('bell'); }
    _shut = want;
    _applyMargin();
    _crash(_cycles.reduce((a, c, i) => (c.alive && _get(c.cx, c.cy) === -1 ? a.concat(i) : a), []));
}

// These riders are out. True once that ends the round: LAST ONE RIDING. At two
// seats a crash ends it because it leaves exactly one alive; above two it
// usually doesn't, and the survivors carry on over the wreck's trail.
function _crash(dead) {
    if (!dead.length) return false;
    dead.forEach(i => { _cycles[i].alive = false; _cycles[i].outAt = _roundT; });
    const alive = _cycles.reduce((a, c, i) => (c.alive ? a.concat(i) : a), []);
    if (alive.length <= 1) { _endRound(alive.length ? alive[0] : -1); return true; }
    sfx('land_bad');
    return false;
}

// Movement is on a grid but the clock is real: accumulate fractional cells and
// advance whole ones, so speed is identical at 60 and 120 Hz.
let _acc = 0;
function _step(dt) {
    _acc += SPEED * dt;
    while (_acc >= 1) {
        _acc -= 1;
        const dead = [];
        // Every cycle moves at the same instant, so a head-on is a genuine
        // mutual crash rather than whoever the loop reached first.
        const next = _cycles.map(c => c.alive
            ? { x: c.cx + DX[c.dir], y: c.cy + DY[c.dir] }
            : null);
        for (let i = 0; i < _n; i++) {
            const c = _cycles[i], n = next[i];
            if (!c.alive || !n) continue;
            const cell = _get(n.x, n.y);
            // Head-on against ANY other rider, not just "the other one".
            let headOn = false;
            for (let j = 0; j < _n && !headOn; j++) {
                if (j === i || !next[j]) continue;
                if (n.x === next[j].x && n.y === next[j].y) headOn = true;
            }
            if (cell !== 0 || headOn) dead.push(i);
        }
        if (dead.length) {
            if (_graceT > 0) {
                // Grace period: bounce the offender's heading instead of ending
                // the round, so a mistimed first tap is not the whole match.
                dead.forEach(i => { _cycles[i].dir = (_cycles[i].dir + 2) % 4; });
                sfx('land_bad');
                return;
            }
            if (_crash(dead)) return;
        }
        for (let i = 0; i < _n; i++) {
            const c = _cycles[i], n = next[i];
            if (!c.alive || !n) continue;
            c.cx = n.x; c.cy = n.y;
            _set(c.cx, c.cy, i + 1);
        }
    }
}

function _endRound(winnerId, why) {
    if (_between || _done) return;
    _between = true;
    const res = _match.end(_big ? _cycles.map(c => c.outAt) : winnerId);
    _wins = res.wins;
    _flash = 1.4;
    // Both dying on the same tick isn't always a head-on — most often it's two
    // simultaneous wall crashes — so the wording covers either.
    _flashMsg = winnerId < 0 ? 'EVERYBODY CRASHED — NO SCORE'
              : `${_nameOf(winnerId)} TAKES ROUND ${_round}${why ? ' — ' + why : ''}`;
    sfx(winnerId < 0 ? 'land_bad' : 'coin_gain'); haptic('heavy');
    const neu = document.getElementById('mg-neutral');
    if (neu) neu.textContent = _big ? _flashMsg : `${_wins.join(' · ')}   —   BEST OF ${MAX_ROUNDS}`;

    if (res.over) { _after(() => _finish(res.winner), GAP); return; }
    _after(_startRound, GAP);
}

// ── Bot (§5) ────────────────────────────────────────────────────────────────
//
// A one-step lookahead with a flood-fill tiebreak: of the headings that don't
// kill it, take the one that leaves it the most room. botSkill controls how
// often it bothers to look, how deep the room count goes, and how often it just
// picks at random instead.
function _botThink(pid, dt) {
    const c = _cycles[pid];
    if (!c || !c.alive) return;
    _botCd[pid] -= dt;
    if (_botCd[pid] > 0) return;
    _botCd[pid] = 0.09 + (1 - _botSkill) * 0.16;

    const options = [c.dir, (c.dir + 1) % 4, (c.dir + 3) % 4];
    const safe = options.filter(d => _get(c.cx + DX[d], c.cy + DY[d]) === 0);
    if (!safe.length) return;                       // doomed; ride it out

    if (Math.random() > _botSkill * 0.75 + 0.2) {   // sometimes just wanders
        c.dir = safe[Math.floor(Math.random() * safe.length)];
        return;
    }
    const budget = Math.round(40 + _botSkill * 260);
    let best = safe[0], bestRoom = -1;
    for (const d of safe) {
        const room = _room(c.cx + DX[d], c.cy + DY[d], budget);
        if (room > bestRoom) { bestRoom = room; best = d; }
    }
    // Prefer carrying straight on when it is no worse, so it draws clean walls
    // rather than jittering.
    if (safe.includes(c.dir) && _room(c.cx + DX[c.dir], c.cy + DY[c.dir], budget) >= bestRoom * 0.92) {
        best = c.dir;
    }
    c.dir = best;
}

// Bounded flood fill: how many free cells are reachable from here.
const _seen = new Set();
function _room(sx, sy, budget) {
    if (_get(sx, sy) !== 0) return 0;
    _seen.clear();
    const stack = [[sx, sy]];
    let n = 0;
    while (stack.length && n < budget) {
        const [x, y] = stack.pop();
        const k = y * _cols + x;
        if (_seen.has(k)) continue;
        if (_get(x, y) !== 0) continue;
        _seen.add(k); n++;
        stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    return n;
}

// ── Draw ────────────────────────────────────────────────────────────────────
function _draw() {
    const ctx = _ctx, w = _W, h = _H;
    ctx.clearRect(0, 0, w, h);

    // Arena floor, with the closed-in margin drawn as solid wall so the shrink
    // is visible rather than just felt.
    ctx.fillStyle = '#080c18';
    ctx.fillRect(_ox, _oy, _cols * CELL, _rows * CELL);
    const ax = _ox + _mx * CELL, ay = _oy + _my * CELL;
    const aw = (_cols - _mx * 2) * CELL, ah = (_rows - _my * 2) * CELL;
    if (_mx > 0 || _my > 0) {
        // Hazard hatching, not a red wash. Slot 0's trail is red too, and a
        // glowing red field around a red rider is genuinely hard to read at
        // speed — by round three the closed-in band is a third of the screen.
        // Stripes over near-black say 'structure, do not enter' in a way no
        // amount of colour does, and they cannot be mistaken for a trail.
        const cw = _cols * CELL, ch = _rows * CELL;
        ctx.save();
        ctx.beginPath();
        ctx.rect(_ox, _oy, cw, ch);
        ctx.rect(ax, ay, aw, ah);
        ctx.clip('evenodd');
        ctx.fillStyle = 'rgba(44,10,14,.94)';
        ctx.fillRect(_ox, _oy, cw, ch);
        ctx.strokeStyle = 'rgba(255,74,58,.15)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        for (let x = -ch; x < cw; x += 22) {
            ctx.moveTo(_ox + x, _oy);
            ctx.lineTo(_ox + x + ch, _oy + ch);
        }
        ctx.stroke();
        ctx.restore();
    }

    // The boundary is the thing that kills you, so it is the thing that reads
    // as dangerous: a red rim that bleeds inward. The blue hairline it replaces
    // was the same colour family as the floor and the trails, so nothing about
    // it said 'wall' — riders learned the edge by dying on it. The inward
    // falloff matters more than the line: at speed you are watching the ground
    // ahead of your own head, not the frame of the screen.
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 300);
    ctx.save();
    ctx.beginPath(); ctx.rect(ax, ay, aw, ah); ctx.clip();
    const bleed = CELL * 1.1, hot = 0.15 + 0.07 * pulse;
    const band = (x, y, bw, bh, gx0, gy0, gx1, gy1) => {
        const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
        g.addColorStop(0, `rgba(255,58,48,${hot})`);
        g.addColorStop(1, 'rgba(255,58,48,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, bw, bh);
    };
    band(ax, ay, aw, bleed, ax, ay, ax, ay + bleed);
    band(ax, ay + ah - bleed, aw, bleed, ax, ay + ah, ax, ay + ah - bleed);
    band(ax, ay, bleed, ah, ax, ay, ax + bleed, ay);
    band(ax + aw - bleed, ay, bleed, ah, ax + aw, ay, ax + aw - bleed, ay);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = `rgba(255,86,70,${0.62 + 0.28 * pulse})`;
    ctx.lineWidth = 3;
    ctx.shadowColor = 'rgba(255,50,40,0.95)';
    ctx.shadowBlur = 10 + 5 * pulse;
    ctx.strokeRect(ax + 1.5, ay + 1.5, aw - 3, ah - 3);
    ctx.restore();

    // Trails
    for (let y = 0; y < _rows; y++) {
        for (let x = 0; x < _cols; x++) {
            const v = _grid[_idx(x, y)];
            if (!v) continue;
            ctx.fillStyle = _tint[v - 1]?.trail || '#ffffff';
            ctx.globalAlpha = 0.85;
            ctx.fillRect(_ox + x * CELL + 1, _oy + y * CELL + 1, CELL - 2, CELL - 2);
            ctx.globalAlpha = 1;
        }
    }

    // Heads, brighter, with a nose showing which way they are pointed
    for (let i = 0; i < _n; i++) {
        const c = _cycles[i];
        if (!c) continue;
        const color = _tint[i].head;
        const x = _ox + c.cx * CELL, y = _oy + c.cy * CELL;
        ctx.fillStyle = c.alive ? color : '#5d6478';
        ctx.fillRect(x, y, CELL, CELL);
        if (c.alive) {
            ctx.fillStyle = '#ffffff';
            const nx = x + CELL / 2 + DX[c.dir] * CELL * 0.3;
            const ny = y + CELL / 2 + DY[c.dir] * CELL * 0.3;
            ctx.beginPath(); ctx.arc(nx, ny, CELL * 0.16, 0, Math.PI * 2); ctx.fill();
        }
    }

    // Grace shimmer, so "you can't die yet" is visible rather than a hidden rule
    if (_graceT > 0 && !_between) {
        ctx.globalAlpha = 0.10 + 0.10 * Math.sin(_roundT * 14);
        ctx.fillStyle = '#7dd3fc';
        ctx.fillRect(_ox, _oy, _cols * CELL, _rows * CELL);
        ctx.globalAlpha = 1;
    }

    if (_big) { _drawBig(ctx, w, h); return; }
    if (isScreen()) _drawNames(ctx, h);

    // Per-player HUD, each upright at its own control zone. The zone is where
    // that player is sitting, so their tally goes there rather than at a screen
    // edge that belongs to somebody else.
    if (!_zones.length) _zones = zonesFor(_n, w, h);
    _zones.forEach((z, pid) => {
        const r = z.rect;
        ctx.save();
        if (z.rot === 180) { ctx.translate(r.x + r.w, r.y + r.h); ctx.rotate(Math.PI); }
        else               { ctx.translate(r.x, r.y); }
        ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.font = '900 20px "Bebas Neue", sans-serif';
        ctx.fillStyle = accent(pid);
        const dead = _cycles[pid] && !_cycles[pid].alive;
        ctx.fillText(`${_nameOf(pid)}  ${_wins[pid]}${dead ? '  ✖' : ''}`, 10, 8);
        ctx.restore();
    });
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'center';
    ctx.font = '800 11px "Nunito", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    ctx.fillText(_graceT > 0 && !_between ? 'SAFE START…' : 'PUSH YOUR STICK TO STEER', w / 2, h - 8);

    // Round banner, one copy per player, upright in their own zone
    if (_flash > 0 && _flashMsg) {
        ctx.globalAlpha = Math.min(1, _flash);
        _zones.forEach(z => {
            const r = z.rect;
            ctx.save();
            if (z.rot === 180) { ctx.translate(r.x + r.w, r.y + r.h); ctx.rotate(Math.PI); }
            else               { ctx.translate(r.x, r.y); }
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.font = '900 20px "Bebas Neue", sans-serif';
            ctx.fillStyle = '#ffffff';
            ctx.fillText(_flashMsg, r.w / 2, r.h * 0.5);
            ctx.restore();
        });
        ctx.globalAlpha = 1;
    }
}

// A name by every rider, on a block of their own colour: behind them, so it never covers what is ahead.
function _drawNames(ctx, h) {
    const px = Math.max(15, Math.min(40, h * (_n > 8 ? 0.028 : 0.034)));
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `900 ${px}px "Bebas Neue", sans-serif`;
    _cycles.forEach((c, i) => {
        if (!c.alive) return;
        const name = _nameOf(i).slice(0, 9), tw = ctx.measureText(name).width + px * 0.7, th = px * 1.2, gap = CELL * 0.5 + th / 2 + 4;
        const x = Math.max(tw / 2 + 3, Math.min(_W - tw / 2 - 3, _ox + (c.cx + 0.5) * CELL));
        const y = _oy + (c.cy + 0.5) * CELL + (c.dir === 0 ? gap : -gap), hex = seat(i).color;
        ctx.fillStyle = 'rgba(5,7,15,.85)'; ctx.fillRect(x - tw / 2 - 2, y - th / 2 - 2, tw + 4, th + 4);
        ctx.fillStyle = seat(i).css; ctx.fillRect(x - tw / 2, y - th / 2, tw, th);
        ctx.fillStyle = inkOn(hex); ctx.fillText(name, x, y + px * 0.06);
    });
}

// A big room's words: a strip per player in two rows, top and bottom, clear of
// the arena; a name by every rider; the round's banner once, in the middle.
function _drawBig(ctx, w, h) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    _drawNames(ctx, h);
    ctx.font = `900 ${Math.round(_band * 0.46)}px "Bebas Neue", sans-serif`;
    for (let i = 0; i < _n; i++) {
        const p = place(i), sw = w / p.of, x = p.i * sw + 4, y = p.near ? h - _band + 4 : 4, bh = _band - 8;
        const out = _cycles[i] && !_cycles[i].alive;
        ctx.globalAlpha = out ? 0.45 : 1;
        ctx.fillStyle = 'rgba(14,18,34,.95)'; ctx.fillRect(x, y, sw - 8, bh);
        ctx.strokeStyle = _tint[i].text; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, sw - 10, bh - 2);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(`${_nameOf(i).slice(0, 9)}  ${_wins[i]} PTS${out ? '  ✖' : ''}`, x + sw / 2 - 4, y + bh / 2 + 1, sw - 16);
        ctx.globalAlpha = 1;
    }
    if (_flash > 0 && _flashMsg) {
        ctx.globalAlpha = Math.min(1, _flash);
        ctx.font = '900 44px "Bebas Neue", sans-serif';
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(5,7,15,.85)';
        ctx.strokeText(_flashMsg, w / 2, h * 0.42);
        ctx.fillStyle = '#ffffff'; ctx.fillText(_flashMsg, w / 2, h * 0.42);
        ctx.globalAlpha = 1;
    }
}

// ── End (R6) ────────────────────────────────────────────────────────────────

function _nameOf(pid) {
    const p = state.players[seatFor(pid)];
    return (p && p.name ? p.name : `P${pid + 1}`).toUpperCase();
}

function _finish(winnerId) {
    if (_done) return;
    if (_big && _ctx) {                  // the last picture says who won: the pill is hidden
        _flash = 1; _flashMsg = winnerId < 0 ? 'DRAW!' : `${_nameOf(winnerId)} WINS!`;
        _draw();
    }
    _done = true;
    state.mgActive = false;
    const neu = document.getElementById('mg-neutral');
    if (neu) neu.textContent = winnerId < 0
        ? (_big ? 'DRAW' : `DRAW — ${_wins.join('–')}`)
        : (_big ? `${_nameOf(winnerId)} WINS!` : `${_nameOf(winnerId)} WINS ${_wins.join('–')}!`);
    sfx(winnerId < 0 ? 'land_bad' : 'mg_win'); haptic('heavy');
    reportScore(_wins.slice(0, _n), _big ? { unit: 'points', one: 'point' } : { unit: 'rounds', one: 'round' });
    _after(() => { _destroy(); _onWin(winnerId, null, _wins.slice(0, _n)); }, 1400);
}

// ── Cleanup (R3) ────────────────────────────────────────────────────────────
function _destroy() {
    _done = true;
    _timers.forEach(clearTimeout); _timers.length = 0;
    _cleanups.forEach(f => { try { f(); } catch (e) {} }); _cleanups.length = 0;
    if (_af) { cancelAnimationFrame(_af); _af = null; }
    _ctx = null; _canvas = null;
    if (_overlay) { _overlay.remove(); _overlay = null; }
    _grid = null; _cycles = []; _seen.clear(); _sticks = []; _zones = [];
    _last = 0; _acc = 0; _W = 0; _H = 0;
}

// ── Probe hook (it never runs in play) ──────────────────────────────────────
export function _debugState() {
    return { phase: _between ? 'result' : _cycles.length ? 'play' : 'intro', n: _n, round: _round, cols: _cols, rows: _rows, cell: CELL, shut: _shut,
             pos: _cycles.map(c => [c.cx, c.cy]), dir: _cycles.map(c => c.dir), alive: _cycles.map(c => c.alive), wins: _wins.slice() };
}
