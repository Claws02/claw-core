// ============================================================
// SWEEPER — jump the crane arm. (Built from _template3d.js; see HBD
// docs/MINIGAME_3D_PLAYBOOK.md.)
//
// Face-off hold, seen from above. Everybody stands round one steel turntable
// in the works yard while a striped crane arm sweeps the deck at ankle height.
//
//   TAP your zone to jump.
//
// The arm speeds up the whole round. At 12 s a second arm swings out across
// the deck from the first, and from 8 s on it now and then flashes amber and reverses. A hit
// costs a heart and gives a second of cover; lose all three and you're swept
// off the deck. Last one standing wins.
//
// It ends on its own: past about 28 s two arms come round faster than anyone
// can land and jump again, so the 40 s bell is only a net (survivors share it).
//
// LIVE (MG_PROFILE.live): two, three or four. Each seat stands on the rim of
// the deck nearest its own zone. On a TV up to twelve, evenly round a bigger deck.
// ============================================================

import { state } from '../../AppHost.js';
import { sfx, haptic } from '../engine/AudioManager.js';
import { registerMinigameCleanup, isBotSlot, slotCount, reportScore } from './MinigameManager.js';
import { createStage } from '../engine/Stage.js';
import { STAGE_SETS } from '../engine/StageSets.js';
import { createDirector } from '../engine/StageDirector.js';
import { seat, seatEdge, place, maxSeats, bigRoom, faceoffHud, nameTags, touch, effects, arenaCam } from '../engine/StageKit.js';

// ── Tuning (seconds and world units, R1) ────────────────────────────────────
const DECK_R0 = 5.4, STAND_R0 = 3.9;
const ELBOW = 2.7;                  // rim each figure needs: past eight or so the deck grows to give it
let DECK_R = DECK_R0;               // the turntable
let STAND_R = STAND_R0;             // where the figures stand
let W = 12, D = 13;               // the frame the overhead camera holds
const ARM_TOP = 0.46;               // a figure whose feet are below this is hit
const JUMP_V = 8.2, GRAV = 26;      // ≈0.63 s in the air, peak ≈1.3
const LAND_LAG = 0.12;              // s after landing before the next jump
const OMEGA0 = 1.7, OMEGA_UP = 0.14, OMEGA_MAX = 5.6;   // rad/s, rad/s², cap (reached ≈28 s)
const TWIN_AT = 12;                 // s: the second arm swings out
const TWIN_OFF = 2.65;              // rad behind the first: not opposite, so two seats facing across the deck are not hit on the same frame
const FLIP_FROM = 8, FLIP_EVERY = [4, 7], FLIP_WARN = 0.75;
const LIVES = 3, DAZE = 1.0;        // hearts; s of cover after a hit
const MATCH_TIME = 40;              // net only: survivors share it
const READY_TIME = 1.2;
const FIG_SCALE = 1.15;
const SET = 'ind';
const PLACE = 'THE WORKS YARD · CRANE NO. 4';

// ── Module state ─────────────────────────────────────────────────────────────
let _done = false, _onWin = null, _botSkill = 0.55;
let _overlay = null, _stage = null, _set = null, _dir = null, _hud = null, _in = null, _fx = null;
let _n = 2, _figs = [], _bot = [], _arm = null, _armMeshes = [], _armMats = [];
let _phase = 'intro', _phaseT = 0, _t = 0, _clock = 0, _tags = null;

export function start(isBot, onWin, botSkill = 0.55) {
    if (!state.mgActive) return;
    _done = false; _onWin = onWin; _botSkill = botSkill;
    _n = Math.max(2, Math.min(maxSeats(), slotCount()));   // up to 12 on a TV (screen mode)
    _phase = 'intro'; _phaseT = 0; _t = 0; _clock = 0;
    STAND_R = bigRoom() ? Math.max(STAND_R0, _n * ELBOW / (Math.PI * 2)) : STAND_R0;
    DECK_R = DECK_R0 + STAND_R - STAND_R0;
    W = 12 + 2 * (DECK_R - DECK_R0); D = 13 + 2 * (DECK_R - DECK_R0);
    _arm = { a: 0, dir: 1, omega: OMEGA0, twin: false, flipAt: FLIP_FROM + _rand(FLIP_EVERY), warn: 0 };
    _bot = Array.from({ length: _n }, () => ({ lead: 0.3, planned: false, freeze: false }));
    registerMinigameCleanup(_destroy);                         // R3

    const mg = document.getElementById('minigame-layer');
    _overlay = document.createElement('div');                  // R2: id-less
    _overlay.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:#3a342e;z-index:5;';
    mg.appendChild(_overlay);
    _stage = createStage(_overlay, { hold: 'faceoff', fov: 38, background: 0x3a342e });
    _hud = faceoffHud(_stage, { edges: true });
    _tags = nameTags(_stage);
    _in = touch(_stage, { split: 'y', tv: true, onDown: slot => _jump(slot) });
    _fx = effects(_stage);
    _dir = createDirector(_stage);
    if (_stage.gl) {
        _stage.camera.up.set(0, 0, -1);
        _set = STAGE_SETS[SET] ? STAGE_SETS[SET](_stage, { w: DECK_R * 2 + 1, d: DECK_R * 2 + 1 }) : null;
        _buildDeck();
    }
    _figs = Array.from({ length: _n }, (_, slot) => _buildFig(slot, _standAngle(slot)));
    for (let slot = 0; slot < _n; slot++) _hud.hint(slot, seat(slot).bot ? '' : 'TAP TO JUMP THE ARM');

    _dir.open({
        place: PLACE, title: 'SWEEPER', sub: 'JUMP THE ARM · LAST ONE STANDING',
        from: { pos: [7, 6, 9], look: [0, 0.5, 0] },
        to: arenaCam(_stage, W, D, 6),
        onDone: () => { if (!_done) _enter('ready'); },
    });
    _stage.start(_frame);
}

function _destroy() {
    _done = true;
    if (_stage) { _stage.dispose(); _stage = null; }
    if (_overlay) { _overlay.remove(); _overlay = null; }
    _figs = []; _armMeshes = []; _armMats = []; _set = null; _dir = null; _hud = null; _in = null; _fx = null; _tags = null;
}
// R6: the one way out.
function _finish(w) {
    if (_done) return;
    const standings = _figs.map(f => (f.out ? f.outAt : _clock + 100));
    // Hits taken, fewest first: the one left standing always has fewer than
    // anyone who went out, so the screen never reads "level" at the end.
    reportScore(_figs.map(f => LIVES - f.lives), { unit: 'hits taken', one: 'hit taken', lower: true });
    _destroy();
    _onWin?.(w, null, standings);
}

const _rand = ([a, b]) => a + Math.random() * (b - a);
const _wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/** The rim angle under a seat's own zone (x = sin a, z = cos a; +z is P1's end). */
function _standAngle(slot) {
    const side = seatEdge(slot) === 'bottom' ? 1 : -1;
    if (_n <= 2) return side > 0 ? 0 : Math.PI;
    const { near, u } = place(slot);
    if (bigRoom()) return near ? (u - 0.5) * Math.PI : Math.PI - (u - 0.5) * Math.PI;   // evenly round each half
    const x = (u - 0.5) * 2;                            // -1..1 across the screen
    return Math.atan2(x * 0.9, side * 1.0);
}

// ── The deck and the arm ────────────────────────────────────────────────────
function _buildDeck() {
    const steel = new THREE.MeshStandardMaterial({ color: 0x8b8f96, roughness: 0.55, metalness: 0.55 });
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(DECK_R, DECK_R + 0.25, 0.4, 48), steel);
    deck.position.y = -0.2; deck.receiveShadow = true; _stage.add(deck);
    // Tread plate rings, and a hazard rim so the edge reads at a glance.
    const lineM = new THREE.MeshBasicMaterial({ color: 0x5d6168 });
    [1.6, 2.9, 4.6].forEach(r => {
        const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.04, r + 0.04, 64), lineM);
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.005; _stage.add(ring);
    });
    const segs = 32, yel = new THREE.MeshBasicMaterial({ color: 0xfacc15 }), blk = new THREE.MeshBasicMaterial({ color: 0x1f1f1f });
    for (let i = 0; i < segs; i++) {
        const g = new THREE.RingGeometry(DECK_R - 0.35, DECK_R, 4, 1, i / segs * Math.PI * 2, Math.PI * 2 / segs);
        const m = new THREE.Mesh(g, i % 2 ? yel : blk);
        m.rotation.x = -Math.PI / 2; m.position.y = 0.006; _stage.add(m);
    }
    // Standing marks: a disc in the seat's colour under each spot.
    for (let slot = 0; slot < _n; slot++) {
        const a = _standAngle(slot);
        const mark = new THREE.Mesh(new THREE.CircleGeometry(0.62, 28),
            new THREE.MeshBasicMaterial({ color: seat(slot).color, transparent: true, opacity: 0.35 }));
        mark.rotation.x = -Math.PI / 2; mark.position.set(Math.sin(a) * STAND_R, 0.008, Math.cos(a) * STAND_R); _stage.add(mark);
    }
    // The hub: a squat yellow drum.
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.85, 1.0, 24),
        new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.5, metalness: 0.3 }));
    hub.position.y = 0.5; hub.castShadow = true; _stage.add(hub);
    // Two arms built now; the second stays hidden until it swings out.
    for (let k = 0; k < 2; k++) {
        const g = new THREE.Group();
        const mats = [];
        const len = DECK_R - 0.75, n = 7;
        for (let i = 0; i < n; i++) {
            const m = new THREE.MeshStandardMaterial({ color: i % 2 ? 0x1f1f1f : 0xfacc15, emissive: 0x000000, roughness: 0.45, metalness: 0.3 });
            const box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, len / n), m);
            box.position.set(0, 0.29, 0.75 + (i + 0.5) * len / n); box.castShadow = true;
            g.add(box); mats.push(m);
        }
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), new THREE.MeshBasicMaterial({ color: 0xff5a1f }));
        tip.position.set(0, 0.32, DECK_R - 0.05); g.add(tip);
        g.visible = k === 0;
        _stage.add(g);
        _armMeshes.push(g); _armMats.push(mats);
    }
}

function _buildFig(slot, a) {
    const f = { slot, a, x: Math.sin(a) * STAND_R, z: Math.cos(a) * STAND_R, y: 0, vy: 0, air: false, lag: 0,
                lives: LIVES, daze: 0, out: false, outAt: 0, fly: null };
    if (_stage.gl) {
        const c = _stage.character(slot);
        c.rig.root.scale.setScalar(FIG_SCALE);
        c.rig.root.position.set(f.x, 0, f.z);
        c.anim.face(a + Math.PI, true);                    // facing the hub
        Object.assign(f, { rig: c.rig, anim: c.anim });
    }
    return f;
}

// ── Rules ────────────────────────────────────────────────────────────────────
function _jump(slot) {
    const f = _figs[slot];
    if (!f || f.out || f.air || f.lag > 0 || _phase !== 'play') return;
    f.air = true; f.vy = JUMP_V;
    f.anim?.play('jump');
    haptic([8]);
}

/** Every arm angle in play. */
const _arms = () => (_arm.twin ? [_arm.a, _arm.a + TWIN_OFF] : [_arm.a]);

/** Seconds until the next arm reaches angle `a`, at the current speed and direction. */
function _timeTo(a) {
    let best = Infinity;
    _arms().forEach(arm => {
        let d = _wrap(a - arm) * _arm.dir;                 // ahead of the arm, in its direction
        if (d < 0) d += Math.PI * 2;
        best = Math.min(best, d / _arm.omega);
    });
    return best;
}

function _hit(f) {
    f.lives--;
    sfx('slam'); haptic([40, 30, 40]);
    if (_stage?.gl) _fx.burst(new THREE.Vector3(f.x, 0.6, f.z), 0xffd27a, 0.4, 0.22);
    if (f.lives > 0) {
        f.daze = DAZE;
        f.anim?.play('hit');
        if (_tags.on) _tags.pop(f.slot, f.lives === 1 ? 'LAST HEART' : 'CLIPPED!', '#ffb020', _t);
        else _hud.say('CLIPPED!', `${seat(f.slot).name} · ${f.lives === 1 ? 'LAST HEART' : f.lives + ' HEARTS LEFT'}`, 800, _t, '#ffb020');
        return;
    }
    // Thrown off the deck, outward.
    f.out = true; f.outAt = _clock;
    f.fly = { vx: Math.sin(f.a) * 6.5, vz: Math.cos(f.a) * 6.5, vy: 5, t: 0 };
    f.anim?.play('fall');
    if (_stage?.gl) _fx.puff(new THREE.Vector3(f.x, 0.4, f.z), 0xd8d2c8, 7, 0.7, 1.2);
    if (_tags.on) { _tags.pop(f.slot, 'OUT!', '#ff6b5e', _t, 1.4); _tags.hide(f.slot); _hud.out(f.slot); }
    else _hud.say('SWEPT!', `${seat(f.slot).name} IS OUT`, 1000, _t, '#ff3b30');
    sfx('mg_lose');
}

function _botThink(f) {
    if (f.air || f.lag > 0 || f.out) return;
    const b = _bot[f.slot];
    const tt = _timeTo(f.a);
    // Pick this crossing's lead once, as the arm comes into view. Ideal is half
    // the air time; an easy bot's lead is sloppier, and it sometimes freezes.
    if (!b.planned && tt < 1.2) {
        const sigma = 0.05 + (1 - _botSkill) * 0.28;
        b.lead = 0.31 + (Math.random() + Math.random() + Math.random() - 1.5) * sigma * 1.4;
        b.freeze = Math.random() < (0.12 - _botSkill * 0.11);
        b.planned = true;
    }
    if (b.planned && tt <= b.lead && !b.freeze) { _jump(f.slot); b.planned = false; }
    if (b.planned && tt > 1.25) b.planned = false;         // the arm flipped away, or passed: re-plan
}

function _frame(dt) {
    if (_done) return;
    _t += dt; _phaseT += dt;
    _hud.tick(_t);
    if (_phase === 'ready' && _phaseT > READY_TIME) _enter('play');

    if (_phase === 'play') {
        _clock += dt;
        if (!_arm.hold) _arm.omega = Math.min(OMEGA_MAX, OMEGA0 + OMEGA_UP * _clock)
            * (bigRoom() ? Math.min(1, _clock / 2) : 1);   // somebody always stands right by it with twelve: it gathers speed first
        if (!_arm.twin && _clock >= TWIN_AT) {
            _arm.twin = true;
            if (_armMeshes[1]) _armMeshes[1].visible = true;
            _hud.say('DOUBLE ARM!', '', 900, _t, '#facc15'); sfx('bell');
        }
        // Reversal: a warning, then the arm swings back the other way.
        if (_clock >= _arm.flipAt - FLIP_WARN && !_arm.warn) { _arm.warn = 1; sfx('countdown'); _hud.say('REVERSE!', '', 700, _t, '#ffb020'); }
        if (_clock >= _arm.flipAt) { _arm.dir *= -1; _arm.warn = 0; _arm.flipAt = _clock + _rand(FLIP_EVERY); _bot.forEach(b => { b.planned = false; }); }

        const prev = _arms();
        _arm.a += _arm.dir * _arm.omega * dt;
        const swept = _arms();

        _figs.forEach(f => {
            if (f.out) return;
            if (isBotSlot(f.slot)) _botThink(f);
            if (f.air) {
                f.vy -= GRAV * dt; f.y += f.vy * dt;
                if (f.y <= 0) { f.y = 0; f.vy = 0; f.air = false; f.lag = LAND_LAG; }
            } else if (f.lag > 0) f.lag = Math.max(0, f.lag - dt);
            if (f.daze > 0) { f.daze = Math.max(0, f.daze - dt); return; }
            if (f.y >= ARM_TOP) return;
            // Did an arm pass through this figure's angle this frame?
            for (let k = 0; k < swept.length; k++) {
                const before = _wrap(f.a - prev[k]) * _arm.dir, after = _wrap(f.a - swept[k]) * _arm.dir;
                if (before > 0 && after <= 0 && before < 1.2) { _hit(f); break; }
            }
        });

        const alive = _figs.filter(f => !f.out);
        if (alive.length <= 1) _end(alive.length ? alive[0].slot : _lastOut());
        else if (_clock >= MATCH_TIME) _end(-1);
    }

    // Mirror the logic onto the scene.
    _armMeshes.forEach((g, k) => { g.rotation.y = _arm.a + k * TWIN_OFF; });
    const warnOn = _arm.warn && Math.floor(_t * 5) % 2 === 0;       // 2.5 flashes a second (≤ 3/s)
    _armMats.forEach(ms => ms.forEach(m => m.emissive.setHex(warnOn ? 0x7a3a00 : 0x000000)));
    _figs.forEach(f => {
        if (f.fly && f.fly.t < 1.2) {
            f.fly.t += dt;
            f.x += f.fly.vx * dt; f.z += f.fly.vz * dt;
            f.fly.vy -= 18 * dt; f.y = Math.max(-0.4, f.y + f.fly.vy * dt);
        }
        if (!f.rig) return;
        f.rig.root.position.set(f.x, f.y, f.z);
        if (!f.out) _tags.at(f.slot, f.x, f.y + 1.25, f.z);
        if (f.out || _phase === 'over') return;
        f.anim.play(f.air ? 'jump' : f.daze > 0 ? 'hit' : 'ready');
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

function _lastOut() {
    // Everybody left went down on the same frame: a tie between them.
    const best = Math.max(..._figs.map(f => f.outAt));
    const top = _figs.filter(f => f.outAt === best);
    return top.length === 1 ? top[0].slot : -1;
}

function _enter(phase) {
    _phase = phase; _phaseT = 0;
    if (phase === 'ready') _hud.say('READY…', 'TAP TO JUMP', READY_TIME * 1000, _t, '#facc15');
    else if (phase === 'play') { sfx('go'); _hud.say('GO!', '', 500, _t, '#34d399'); }
}

function _renderHud() {
    if (!_hud) return;
    const left = _figs.filter(f => !f.out).length;
    for (let slot = 0; slot < _n; slot++) {
        const f = _figs[slot];
        if (!f) continue;
        const hearts = f.out ? 'OUT' : '♥'.repeat(f.lives) + '♡'.repeat(LIVES - f.lives);
        _hud.line(slot, _tags.on ? `🌀 ${hearts}` : `🌀 ${hearts} · ${left} STANDING · ${Math.floor(_clock)}s`);
        if (_clock > 6) _hud.hint(slot, '');
    }
    const el = document.getElementById('mg-neutral');
    if (el && _phase === 'play') el.textContent = `JUMP THE ARM · ${left} LEFT`;
}

function _end(w) {
    if (_phase === 'over') return;
    _phase = 'over';
    _hud.say('');
    _arm.warn = 0;
    _dir.close({
        winner: w, figs: _figs.filter(f => f.rig).map(f => ({ slot: f.slot, rig: f.rig, anim: f.anim })),
        sub: w < 0 ? 'NOBODY WENT DOWN' : 'LAST ONE STANDING',
        closeUp: (f, p) => ({ pos: [p.x + 2, p.y + 8.5 * FIG_SCALE, p.z + (seatEdge(f.slot) === 'bottom' ? 1 : -1) * 8 * FIG_SCALE], look: [p.x, p.y + 0.8, p.z] }),
        onDone: () => _finish(w),
    });
    const el = document.getElementById('mg-neutral');
    if (el) el.textContent = w < 0 ? 'DRAW!' : `${seat(w).name} WINS!`;
}

// ── Probe hooks (qa/sweeper.js reads these; they never run in play) ─────────
export function _debugState() {
    return { phase: _phase, n: _n, clock: +_clock.toFixed(2), arm: +(_arm?.a || 0).toFixed(2), dir: _arm?.dir, omega: +(_arm?.omega || 0).toFixed(2),
             twin: !!_arm?.twin, figs: _figs.map(f => ({ a: +f.a.toFixed(2), y: +f.y.toFixed(2), air: f.air, lives: f.lives, out: f.out, daze: +f.daze.toFixed(2) })),
             timeTo: _figs.map(f => +_timeTo(f.a).toFixed(2)), gl: !!_stage?.gl, turned: !!_stage?.turned };
}
/** Probes: put the arm `ahead` radians short of seat `slot`, coming its way. */
export function _debugArmAt(slot, ahead = 0.6) { const f = _figs[slot]; if (f) _arm.a = f.a - ahead * _arm.dir; }
/** Probes: hold off the reversal and the speed-up, so a rule can be checked at a known pace. */
export function _debugCalm(omega = 1.7) { _arm.flipAt = 1e9; _arm.warn = 0; _arm.omega = omega; _arm.hold = true; }
