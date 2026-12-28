// ============================================================
// COIN RUSH — a 20-second coin scramble with shoves. (Built from
// _template3d.js; see HBD docs/MINIGAME_3D_PLAYBOOK.md.)
//
// Face-off hold, seen from above. The fountain park lawn, and coins.
//
//   DRAG on your zone to run. TAP to dash.
//
// Coins pop up all over the lawn, and every 5 s the fountain throws a SHOWER
// of them into the middle. A 💎 gem is worth 3. Dash into somebody and they
// spill up to 3 of what they're carrying across the grass, for anyone to grab
// (they get a moment's cover after). Most coins at the whistle wins.
//
// COIN GAME (R6b): in a match everybody keeps their haul, capped at 30, and the
// winner takes the flat reward on top. The arcade pays nothing.
//
// LIVE (MG_PROFILE.live): two, three or four, each starting at their own end.
// On a TV up to twelve: a wider lawn, a second and third fountain, and coins to match.
// ============================================================

import { state } from '../../AppHost.js';
import { sfx, haptic } from '../engine/AudioManager.js';
import { registerMinigameCleanup, isBotSlot, slotCount, reportScore } from './MinigameManager.js';
import { createStage } from '../engine/Stage.js';
import { STAGE_SETS } from '../engine/StageSets.js';
import { createDirector } from '../engine/StageDirector.js';
import { seat, seatEdge, place, maxSeats, bigRoom, wideArena, faceoffHud, nameTags, touch, effects, arenaCam } from '../engine/StageKit.js';

// ── Tuning (seconds and world units, R1) ────────────────────────────────────
const W0 = 10, D0 = 16;             // the lawn (up to four; a big room on a TV gets a wider one)
let W = W0, D = D0;
const MATCH_TIME = 20;
const READY_TIME = 1.0;
const SPEED = 5.2;                  // units/s at full drag
const BODY = 0.45;
const DASH_V = 13, DASH_T = 0.22, DASH_CD = 1.3;   // a short burst, then a cooldown
const STUN = 0.55, COVER = 1.2, SPILL = 3;          // a shoved player drops up to 3
const POP_EVERY = 0.9, COINS_MAX = 12;   // s between pops at two seats; more seats, more coins (÷ √(n/2))
const SHOWER_EVERY = 5, SHOWER_N = 5;
const FOUNTAIN_R = 0.95;            // the basin in the middle: you run round it, coins fly out of it
const GEM_CHANCE = 0.12, GEM_VALUE = 3;
const FLIGHT = 0.6;                 // s a thrown coin is in the air (can't be grabbed)
const MAX_PAYOUT = 30;              // R6b
const FIG_SCALE = 1.2;
const PLACE = 'CITY RING ROAD · THE FOUNTAIN PARK';

// ── Module state ─────────────────────────────────────────────────────────────
let _done = false, _onWin = null, _botSkill = 0.55;
let _overlay = null, _stage = null, _set = null, _dir = null, _hud = null, _in = null, _fx = null;
let _n = 2, _figs = [], _coins = [], _bot = [], _coinGeo = null, _gemGeo = null, _coinMat = null, _gemMat = null;
let _phase = 'intro', _phaseT = 0, _t = 0, _clock = 0, _nextPop = 0, _nextShower = 0;
let _founts = [0], _many = 1, _tags = null;   // the fountains' x, the room in fours, the names

export function start(isBot, onWin, botSkill = 0.55) {
    if (!state.mgActive) return;
    _done = false; _onWin = onWin; _botSkill = botSkill;
    _n = Math.max(2, Math.min(maxSeats(), slotCount()));   // up to 12 on a TV (screen mode)
    ({ W, D } = wideArena(W0, D0));
    _many = bigRoom() ? _n / 4 : 1;
    _founts = _n > 8 ? [-W / 3, 0, W / 3] : _n > 4 ? [-W / 4, W / 4] : [0];
    _phase = 'intro'; _phaseT = 0; _t = 0; _clock = 0; _nextPop = 0.2; _nextShower = SHOWER_EVERY;
    _coins = [];
    _bot = Array.from({ length: _n }, () => ({ think: 0, tx: 0, tz: 0 }));
    registerMinigameCleanup(_destroy);                         // R3

    const mg = document.getElementById('minigame-layer');
    _overlay = document.createElement('div');                  // R2
    _overlay.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:#a9d4f2;z-index:5;';
    mg.appendChild(_overlay);
    _stage = createStage(_overlay, { hold: 'faceoff', fov: 38, background: 0xa9d4f2 });
    _hud = faceoffHud(_stage, { edges: true });
    _tags = nameTags(_stage);
    _in = touch(_stage, { split: 'y', tv: true, onTap: slot => _dash(slot) });
    _fx = effects(_stage);
    _dir = createDirector(_stage);
    if (_stage.gl) {
        _stage.camera.up.set(0, 0, -1);
        _set = STAGE_SETS.ring(_stage, { w: W, d: D, lanterns: false });
        // Shared geometry and materials: added to the stage once, so dispose() frees them.
        _coinGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.12, 20);
        _gemGeo = new THREE.OctahedronGeometry(0.44, 0);
        _coinMat = new THREE.MeshStandardMaterial({ color: 0xf5c842, emissive: 0x6b4a00, metalness: 0.6, roughness: 0.3 });
        _gemMat = new THREE.MeshStandardMaterial({ color: 0x5eead4, emissive: 0x0f5c56, metalness: 0.3, roughness: 0.15 });
        const keep = new THREE.Group();
        keep.add(new THREE.Mesh(_coinGeo, _coinMat), new THREE.Mesh(_gemGeo, _gemMat));
        keep.visible = false; _stage.add(keep);
        _founts.forEach(_buildFountain);
    }
    _figs = Array.from({ length: _n }, (_, slot) => _buildFig(slot));
    for (let slot = 0; slot < _n; slot++) _hud.hint(slot, seat(slot).bot ? '' : 'DRAG TO RUN · TAP TO DASH');

    _dir.open({
        place: PLACE, title: 'COIN RUSH', sub: 'GRAB THE COINS · SHOVE FOR MORE',
        from: { pos: [7, 6, 10], look: [0, 0.5, 0] },
        to: arenaCam(_stage, W, D, 6),
        onDone: () => { if (!_done) _enter('ready'); },
    });
    _stage.start(_frame);
}

function _destroy() {
    _done = true;
    if (_stage) { _stage.dispose(); _stage = null; }
    if (_overlay) { _overlay.remove(); _overlay = null; }
    _figs = []; _coins = []; _set = null; _dir = null; _hud = null; _in = null; _fx = null; _tags = null;
    _coinGeo = _gemGeo = _coinMat = _gemMat = null;
}
// R6 + R6b: the one way out, with everybody's haul.
function _finish(w) {
    if (_done) return;
    const score = _figs.map(f => f.score);
    const payouts = score.map(v => Math.min(v, MAX_PAYOUT));
    reportScore(score, { unit: 'coins', one: 'coin' });
    _destroy();
    _onWin?.(w, payouts, score);
}

function _buildFountain(x) {
    const stone = new THREE.MeshStandardMaterial({ color: 0xcfc6b4, roughness: 0.8 });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(FOUNTAIN_R, 0.16, 10, 32), stone);
    rim.rotation.x = Math.PI / 2; rim.position.set(x, 0.32, 0); rim.castShadow = true; _stage.add(rim);
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(FOUNTAIN_R, FOUNTAIN_R + 0.08, 0.32, 32, 1, true), stone);
    wall.position.set(x, 0.16, 0); _stage.add(wall);
    const water = new THREE.Mesh(new THREE.CircleGeometry(FOUNTAIN_R - 0.05, 32),
        new THREE.MeshStandardMaterial({ color: 0x4fb3e8, emissive: 0x0b3a5a, roughness: 0.15, metalness: 0.2 }));
    water.rotation.x = -Math.PI / 2; water.position.set(x, 0.26, 0); _stage.add(water);
    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.9, 12), stone);
    spout.position.set(x, 0.45, 0); _stage.add(spout);
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), stone);
    bowl.rotation.x = Math.PI; bowl.position.set(x, 1.0, 0); _stage.add(bowl);
}

/** The fountain nearest an x. */
const _fount = x => _founts.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));
/** Keep a figure out of the basins. */
function _offFountain(f) {
    const fx = _fount(f.x), dx = f.x - fx, d = Math.hypot(dx, f.z), min = FOUNTAIN_R + BODY;
    if (d >= min) return;
    if (d < 1e-4) { f.z = min; return; }
    f.x = fx + dx * (min / d); f.z *= min / d;
}

// ── Figures ──────────────────────────────────────────────────────────────────
function _home(slot) {
    const at = place(slot), side = at.near ? 1 : -1;
    return { x: (at.u - 0.5) * (W - 3), z: side * (D / 2 - 1.6), face: side > 0 ? Math.PI : 0 };
}
function _buildFig(slot) {
    const h = _home(slot);
    const f = { slot, x: h.x, z: h.z, face: h.face, vx: 0, vz: 0, moving: false, score: 0,
                dash: 0, cd: 0, stun: 0, cover: 0 };
    if (_stage.gl) {
        const c = _stage.character(slot);
        c.rig.root.scale.setScalar(FIG_SCALE);
        c.rig.root.position.set(f.x, 0, f.z);
        c.anim.face(f.face, true);
        Object.assign(f, { rig: c.rig, anim: c.anim });
    }
    return f;
}

// ── Coins ────────────────────────────────────────────────────────────────────
const _clampX = x => Math.max(-W / 2 + 0.6, Math.min(W / 2 - 0.6, x));
const _clampZ = z => Math.max(-D / 2 + 0.6, Math.min(D / 2 - 0.6, z));

/** A coin (or gem) at x, z; `from` makes it fly there first. */
function _spawn(x, z, value = 1, from = null) {
    const fx = _fount(x);
    if (Math.hypot(x - fx, z) < FOUNTAIN_R + 0.45) { const a = Math.atan2(x - fx, z) || Math.random() * 6.28; x = fx + Math.sin(a) * (FOUNTAIN_R + 0.6); z = Math.cos(a) * (FOUNTAIN_R + 0.6); }
    const c = { x: _clampX(x), z: _clampZ(z), value, air: from ? FLIGHT : 0, from, mesh: null, spin: Math.random() * 6 };
    if (_stage?.gl) {
        const m = new THREE.Mesh(value > 1 ? _gemGeo : _coinGeo, value > 1 ? _gemMat : _coinMat);
        if (value === 1) m.rotation.x = Math.PI / 2;
        m.castShadow = true;
        _stage.scene.add(m);                                   // shared geo/mat: freed with the stage
        c.mesh = m;
    }
    _coins.push(c);
    return c;
}
function _drop(i) {
    const c = _coins[i];
    if (c.mesh) _stage?.scene?.remove(c.mesh);
    _coins.splice(i, 1);
}
function _pop() {
    const value = Math.random() < GEM_CHANCE ? GEM_VALUE : 1;
    _spawn((Math.random() - 0.5) * (W - 1.5), (Math.random() - 0.5) * (D - 2), value);
}
function _shower() {
    sfx('whistle');
    _hud.say('SHOWER!', '', 700, _t, '#facc15');
    _founts.forEach(fx => {
        for (let k = 0; k < SHOWER_N; k++) {
            const a = Math.random() * Math.PI * 2, r = 1.7 + Math.random() * 2.4;
            _spawn(fx + Math.sin(a) * r, Math.cos(a) * r * 1.3, Math.random() < GEM_CHANCE ? GEM_VALUE : 1, { x: fx, z: 0 });
        }
        if (_stage?.gl) _fx.puff(new THREE.Vector3(fx, 1.2, 0), 0xbfe8ff, 6, 0.5, 1.6);
    });
}
function _take(i, f) {
    const c = _coins[i];
    f.score += c.value;
    _drop(i);
    sfx('coin_gain'); haptic([10]);
    if (_stage?.gl) _fx.burst(new THREE.Vector3(c.x, 0.6, c.z), c.value > 1 ? 0x5eead4 : seat(f.slot).color, 0.35, 0.22);
}

// ── Dash and shove ──────────────────────────────────────────────────────────
function _dash(slot) {
    const f = _figs[slot];
    if (!f || _phase !== 'play' || f.cd > 0 || f.stun > 0) return;
    f.dash = DASH_T; f.cd = DASH_CD;
    sfx('boost'); haptic([12]);
    if (_stage?.gl) _fx.puff(new THREE.Vector3(f.x, 0.2, f.z), 0xe8f5d8, 4, 0.3, 0.5);
}
function _shove(a, b) {
    // a dashed into b.
    if (b.cover > 0 || b.stun > 0) return;
    b.stun = STUN; b.cover = COVER;
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
    b.vx = dx / d * 7; b.vz = dz / d * 7;
    a.dash = 0;
    const lose = Math.min(SPILL, b.score);
    b.score -= lose;
    for (let k = 0; k < lose; k++) {
        const ang = Math.atan2(dx, dz) + (Math.random() - 0.5) * 2.2, r = 1.4 + Math.random() * 1.6;
        _spawn(b.x + Math.sin(ang) * r, b.z + Math.cos(ang) * r, 1, { x: b.x, z: b.z });
    }
    sfx(lose ? 'coin_loss' : 'slam'); haptic([40]);
    b.anim?.play('hit'); a.anim?.play('shove');
    if (_stage?.gl) _fx.burst(new THREE.Vector3(b.x, 0.8, b.z), 0xffffff, 0.35, 0.18);
    if (_tags.on) _tags.pop(b.slot, lose ? `−${lose} 🪙` : 'SHOVED', '#ff8a3d', _t);
    else if (lose && !seat(b.slot).bot) _hud.say('SHOVED!', `${seat(b.slot).name} DROPPED ${lose}`, 800, _t, '#ff8a3d');
}

// ── Bot (reads botSkill, noisy, beatable) ───────────────────────────────────
function _botMove(f, dt) {
    const b = _bot[f.slot];
    b.think -= dt;
    if (b.think <= 0) {
        b.think = 0.6 - _botSkill * 0.4 + Math.random() * 0.25;
        let best = null, bs = -Infinity;
        _coins.forEach(c => {
            const d = Math.hypot(c.x - f.x, c.z - f.z);
            const s = c.value * 1.6 - d - (c.air ? 0.8 : 0) - Math.random() * (1 - _botSkill) * 5;
            if (s > bs) { bs = s; best = c; }
        });
        if (best) { b.tx = best.x; b.tz = best.z; } else { b.tx = 0; b.tz = 0; }
        // A shove when a loaded rival is close, more often the better it is.
        const prey = _figs.find(o => o !== f && o.score >= 2 && o.cover <= 0 && Math.hypot(o.x - f.x, o.z - f.z) < 2.2);
        if (prey && f.cd <= 0 && Math.random() < 0.25 + _botSkill * 0.5) {
            b.tx = prey.x; b.tz = prey.z; b.dashSoon = 0.12 + (1 - _botSkill) * 0.25;
        }
    }
    if (b.dashSoon !== undefined) { b.dashSoon -= dt; if (b.dashSoon <= 0) { b.dashSoon = undefined; _dash(f.slot); } }
    const dx = b.tx - f.x, dz = b.tz - f.z, d = Math.hypot(dx, dz) || 1;
    const sp = 0.7 + 0.3 * _botSkill;
    return d < 0.2 ? { dx: 0, dz: 0 } : { dx: dx / d * sp, dz: dz / d * sp };
}

// ── The loop ─────────────────────────────────────────────────────────────────
function _enter(phase) {
    _phase = phase; _phaseT = 0;
    if (phase === 'ready') _hud.say('READY…', 'GRAB THE COINS', READY_TIME * 1000, _t, '#facc15');
    else if (phase === 'play') { sfx('go'); _hud.say('GO!', '', 500, _t, '#34d399'); }
}

function _frame(dt) {
    if (_done) return;
    _t += dt; _phaseT += dt;
    _hud.tick(_t);
    if (_phase === 'ready' && _phaseT > READY_TIME) _enter('play');

    if (_phase === 'play') {
        _clock += dt;
        if (_clock >= _nextPop) { if (_coins.length < COINS_MAX * _many) _pop(); _nextPop = _clock + POP_EVERY / (_many > 1 ? _many * Math.SQRT2 : Math.sqrt(_n / 2)); }
        if (_clock >= _nextShower && MATCH_TIME - _clock > 2) { _shower(); _nextShower = _clock + SHOWER_EVERY; }
        _figs.forEach(f => {
            f.cd = Math.max(0, f.cd - dt); f.cover = Math.max(0, f.cover - dt);
            if (f.stun > 0) {
                f.stun = Math.max(0, f.stun - dt);
                f.x = _clampX(f.x + f.vx * dt); f.z = _clampZ(f.z + f.vz * dt);
                f.vx *= Math.exp(-6 * dt); f.vz *= Math.exp(-6 * dt);
                _offFountain(f);
                f.moving = false;
                return;
            }
            const mv = isBotSlot(f.slot) ? _botMove(f, dt) : (s => ({ dx: s.dx, dz: s.dy }))(_in.seat(f.slot));
            const m = Math.hypot(mv.dx, mv.dz);
            f.moving = m > 0.12 || f.dash > 0;
            let vx = 0, vz = 0;
            if (m > 0.12) {
                vx = mv.dx * SPEED; vz = mv.dz * SPEED;
                let da = Math.atan2(mv.dx, mv.dz) - f.face; da = Math.atan2(Math.sin(da), Math.cos(da));
                f.face += Math.max(-14 * dt, Math.min(14 * dt, da));
            }
            if (f.dash > 0) {
                f.dash = Math.max(0, f.dash - dt);
                vx = Math.sin(f.face) * DASH_V; vz = Math.cos(f.face) * DASH_V;
            }
            f.x = _clampX(f.x + vx * dt); f.z = _clampZ(f.z + vz * dt);
            _offFountain(f);
        });
        // Pickups (a coin in the air can't be grabbed).
        _figs.forEach(f => {
            if (f.stun > 0) return;
            for (let i = _coins.length - 1; i >= 0; i--) {
                const c = _coins[i];
                if (c.air <= 0 && Math.hypot(c.x - f.x, c.z - f.z) < BODY + 0.38) _take(i, f);
            }
        });
        // Contact: a dash shoves; otherwise bodies just bump apart.
        for (let i = 0; i < _figs.length; i++) for (let j = i + 1; j < _figs.length; j++) {
            const a = _figs[i], b = _figs[j], dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz);
            if (d >= BODY * 2 || d < 1e-4) continue;
            if (a.dash > 0 && b.dash <= 0) _shove(a, b);
            else if (b.dash > 0 && a.dash <= 0) _shove(b, a);
            const push = (BODY * 2 - d) / 2 + 0.02;
            a.x = _clampX(a.x + dx / d * push); a.z = _clampZ(a.z + dz / d * push);
            b.x = _clampX(b.x - dx / d * push); b.z = _clampZ(b.z - dz / d * push);
        }
        if (MATCH_TIME - _clock < 5.05 && MATCH_TIME - _clock > 4.95) _hud.say('5 SECONDS!', '', 900, _t, '#facc15');
        if (_clock >= MATCH_TIME) _end();
    }

    // Coins: flight arcs, spin.
    _coins.forEach(c => {
        let y = 0.45;
        if (c.air > 0) {
            c.air = Math.max(0, c.air - dt);
            const u = 1 - c.air / FLIGHT;
            const x = c.from.x + (c.x - c.from.x) * u, z = c.from.z + (c.z - c.from.z) * u;
            y = 0.45 + Math.sin(u * Math.PI) * 2.4;
            c.mesh?.position.set(x, y, z);
        } else c.mesh?.position.set(c.x, y, c.z);
        c.spin += dt * 3;
        if (c.mesh) { if (c.value > 1) c.mesh.rotation.y = c.spin; else c.mesh.rotation.z = c.spin; }
    });
    _figs.forEach(f => {
        if (!f.rig) return;
        f.rig.root.position.set(f.x, 0, f.z);
        _tags.at(f.slot, f.x, 1.3, f.z);
        if (_phase === 'over') return;
        f.anim.face(f.face, true);
        if (f.stun <= 0) f.anim.play(f.dash > 0 ? 'run' : f.moving ? 'walk' : 'ready', { rate: 3.4 });
    });
    _set?.update?.(dt, _t);
    _fx?.update(dt);
    const dirOwns = !!_dir && _dir.update(dt);
    if (_done) return;
    if (!dirOwns && _stage?.gl && _phase !== 'over') {
        const c = arenaCam(_stage, W, D, 6);
        _stage.camera.position.fromArray(c.pos);
        _stage.camera.lookAt(...c.look);
        _tags.draw(_t);
    }
    _renderHud();
}

function _renderHud() {
    if (!_hud) return;
    const left = Math.max(0, Math.ceil(MATCH_TIME - _clock));
    for (let slot = 0; slot < _n; slot++) {
        const me = _figs[slot];
        if (!me) continue;
        const best = Math.max(..._figs.filter(f => f !== me).map(f => f.score));
        _hud.line(slot, _tags.on ? `🪙 ${me.score} · ${left}s` : `🪙 ${me.score} · ${_n > 2 ? 'BEST' : 'THEM'} ${best} · ${left}s`);
        if (_clock > 6) _hud.hint(slot, '');
    }
    const el = document.getElementById('mg-neutral');
    if (el && _phase === 'play') el.textContent = _tags.on ? `${left}s` : `${left}s · ` + _figs.map(f => `${seat(f.slot).name} ${f.score}`).join(' · ');
}

function _end() {
    if (_phase === 'over') return;
    _phase = 'over';
    _hud.say('');
    const top = Math.max(..._figs.map(f => f.score));
    const lead = _figs.filter(f => f.score === top);
    const w = lead.length === 1 ? lead[0].slot : -1;
    sfx('whistle');
    _dir.close({
        winner: w, figs: _figs.filter(f => f.rig).map(f => ({ slot: f.slot, rig: f.rig, anim: f.anim })),
        sub: w < 0 ? 'A DEAD HEAT' : `${top} COINS`,
        closeUp: (f, p) => ({ pos: [p.x + 2, p.y + 8.5 * FIG_SCALE, p.z + (seatEdge(f.slot) === 'bottom' ? 1 : -1) * 8 * FIG_SCALE], look: [p.x, p.y + 0.8, p.z] }),
        onDone: () => _finish(w),
    });
    const el = document.getElementById('mg-neutral');
    if (el) el.textContent = w < 0 ? 'DRAW!' : `${seat(w).name} WINS!`;
}

// ── Probe hooks (qa/coinrush.js reads these; they never run in play) ────────
export function _debugState() {
    return { phase: _phase, n: _n, clock: +_clock.toFixed(2), score: _figs.map(f => f.score), coins: _coins.length,
             pos: _figs.map(f => [+f.x.toFixed(2), +f.z.toFixed(2)]), dash: _figs.map(f => +f.dash.toFixed(2)),
             stun: _figs.map(f => +f.stun.toFixed(2)), gl: !!_stage?.gl, turned: !!_stage?.turned };
}
export function _debugCoinAt(x, z, value = 1) { _spawn(x, z, value); }
export function _debugPlace(i, x, z, face) { const f = _figs[i]; if (f) Object.assign(f, { x, z, vx: 0, vz: 0, stun: 0, cover: 0, cd: 0, dash: 0 }, face === undefined ? {} : { face }); }
export function _debugScore(i, v) { if (_figs[i]) _figs[i].score = v; }
/** Probes: stop new coins appearing, so a count can be checked. */
export function _debugQuiet() { _nextPop = 1e9; _nextShower = 1e9; _coins.slice().forEach(() => _drop(0)); }
