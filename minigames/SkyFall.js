// ============================================================
// SKY FALL — dodge the meteors. (Built from _template3d.js; see HBD
// docs/MINIGAME_3D_PLAYBOOK.md.)
//
// Face-off hold, seen from above. A roped-off pad of dry ground at Boot Hill,
// and a sky that's coming down.
//
//   DRAG on your zone to run.
//
// A shadow grows where each rock will land, with a ring round it showing how
// big the blast is, and the rock drops when the shadow is full. Some fall at
// random, some fall where somebody is standing. They come faster and closer
// together as the round goes on. A hit knocks you flat (one heart gone, a
// moment's cover); a second puts you out. Last one standing wins.
//
// It ends on its own: from 22 s the METEOR STORM drops every rock on somebody
// and the rope pulls in to 40% of the pad by 33 s, so the 40 s bell is only a
// net (survivors share it).
//
// LIVE (MG_PROFILE.live): two, three or four, each starting at their own end.
// On a TV up to twelve: a wider pad with as many more rocks, and a storm that
// slackens as players go out, so the last few face what four always have.
// ============================================================

import { state } from '../../AppHost.js';
import { sfx, haptic } from '../engine/AudioManager.js';
import { registerMinigameCleanup, isBotSlot, slotCount, reportScore } from './MinigameManager.js';
import { createStage } from '../engine/Stage.js';
import { STAGE_SETS } from '../engine/StageSets.js';
import { createDirector } from '../engine/StageDirector.js';
import { seat, seatEdge, place, maxSeats, bigRoom, wideArena, faceoffHud, nameTags, touch, effects, arenaCam } from '../engine/StageKit.js';

// ── Tuning (seconds and world units, R1) ────────────────────────────────────
const W0 = 10, D0 = 15;             // the pad (up to four; a big room on a TV gets a wider one)
let W = W0, D = D0;
const SPEED = 5.0;
const BODY = 0.4;
const EVERY = [0.8, 0.28];          // s between rocks: at the start → at STORM
const WARN = [1.3, 0.85];           // s of shadow before it lands: start → STORM
const RADIUS = [1.05, 1.45];        // blast radius: start → STORM
const AIMED = 0.45;                 // share of rocks dropped on somebody (all of them in the storm)
const RAMP = 22;                    // s to reach the storm values
const STORM = 22, STORM_EVERY = 0.16;
const SHRINK_TO = 0.4, SHRINK_BY = 33;   // in the storm the rope pulls in to 40% of the pad by 33 s
const DROP = 0.42;                  // s the rock is visibly falling
const LIVES = 2, COVER = 1.3;
const MATCH_TIME = 40;              // net only
const READY_TIME = 1.0;
const FIG_SCALE = 1.15;
const PLACE = 'BOOT HILL BADLANDS · HIGH NOON';

// ── Module state ─────────────────────────────────────────────────────────────
let _done = false, _onWin = null, _botSkill = 0.55;
let _overlay = null, _stage = null, _set = null, _dir = null, _hud = null, _in = null, _fx = null;
let _n = 2, _figs = [], _rocks = [], _bot = [], _shadowGeo = null, _ringGeo = null, _rockGeo = null, _rockMat = null;
let _phase = 'intro', _phaseT = 0, _t = 0, _clock = 0, _nextRock = 0, _stormSaid = false, _shrink = 1, _rope = null, _dirt = null;
let _many = 1, _shrinkX = 1, _boomAt = -1, _tags = null;   // the room in fours, the pad's width share, the names

export function start(isBot, onWin, botSkill = 0.55) {
    if (!state.mgActive) return;
    _done = false; _onWin = onWin; _botSkill = botSkill;
    _n = Math.max(2, Math.min(maxSeats(), slotCount()));   // up to 12 on a TV (screen mode)
    _phase = 'intro'; _phaseT = 0; _t = 0; _clock = 0; _nextRock = 0.6; _stormSaid = false; _shrink = 1; _rope = null; _dirt = null;
    ({ W, D } = wideArena(W0, D0));
    _many = bigRoom() ? _n / 4 : 1; _shrinkX = 1; _boomAt = -1;
    _rocks = [];
    _bot = Array.from({ length: _n }, () => ({ think: 0, tx: 0, tz: 0, seen: new Set() }));
    registerMinigameCleanup(_destroy);                         // R3

    const mg = document.getElementById('minigame-layer');
    _overlay = document.createElement('div');                  // R2
    _overlay.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:#c9a978;z-index:5;';
    mg.appendChild(_overlay);
    _stage = createStage(_overlay, { hold: 'faceoff', fov: 38, background: 0xc9a978 });
    _hud = faceoffHud(_stage, { edges: true });
    _tags = nameTags(_stage);
    _in = touch(_stage, { split: 'y', tv: true });
    _fx = effects(_stage);
    _dir = createDirector(_stage);
    if (_stage.gl) {
        _stage.camera.up.set(0, 0, -1);
        _set = STAGE_SETS.bad(_stage, bigRoom() ? { w: W, d: D } : {});
        _buildPad();
    }
    _figs = Array.from({ length: _n }, (_, slot) => _buildFig(slot));
    for (let slot = 0; slot < _n; slot++) _hud.hint(slot, seat(slot).bot ? '' : 'DRAG TO RUN · DODGE SHADOWS');

    _dir.open({
        place: PLACE, title: 'SKY FALL', sub: 'DODGE THE METEORS · LAST ONE STANDING',
        from: { pos: [7, 7, 11], look: [0, 1.5, 0] },
        to: arenaCam(_stage, W, D, 6),
        onDone: () => { if (!_done) _enter('ready'); },
    });
    _stage.start(_frame);
}

function _destroy() {
    _done = true;
    if (_stage) { _stage.dispose(); _stage = null; }
    if (_overlay) { _overlay.remove(); _overlay = null; }
    _figs = []; _rocks = []; _rope = null; _dirt = null; _set = null; _dir = null; _hud = null; _in = null; _fx = null; _tags = null;
    _shadowGeo = _ringGeo = _rockGeo = _rockMat = null;
}
function _finish(w) {
    if (_done) return;
    const standings = _figs.map(f => (f.out ? f.outAt : _clock + 100));
    // Hits taken, fewest first: the one left standing always has fewer than
    // anyone who went out, so the screen never reads "level" at the end.
    reportScore(_figs.map(f => LIVES - f.lives), { unit: 'hits taken', one: 'hit taken', lower: true });
    _destroy();
    _onWin?.(w, null, standings);
}

const _lerp = ([a, b], u) => a + (b - a) * Math.min(1, Math.max(0, u));
const _clampX = x => Math.max(-W / 2 * _shrinkX + BODY, Math.min(W / 2 * _shrinkX - BODY, x));
const _clampZ = z => Math.max(-D / 2 * _shrink + BODY, Math.min(D / 2 * _shrink - BODY, z));

// ── The pad ──────────────────────────────────────────────────────────────────
function _buildPad() {
    const dirt = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.6, D + 0.6), new THREE.MeshStandardMaterial({ color: 0x9a6a42, roughness: 1 }));
    dirt.rotation.x = -Math.PI / 2; dirt.position.y = 0.035; dirt.receiveShadow = true; _stage.add(dirt);
    _dirt = dirt;
    // The rope and its stakes, in one group so the storm can pull it in.
    _rope = new THREE.Group(); _stage.add(_rope);
    // Stakes and a rope round the edge.
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.9 });
    const rope = new THREE.MeshStandardMaterial({ color: 0xc23b22, roughness: 0.8 });
    const hw = W / 2 + 0.3, hd = D / 2 + 0.3;
    const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    corners.forEach(([x, z], i) => {
        const [x2, z2] = corners[(i + 1) % 4];
        const len = Math.hypot(x2 - x, z2 - z), steps = Math.round(len / 2.5);
        for (let k = 0; k < steps; k++) {
            const u = k / steps, px = x + (x2 - x) * u, pz = z + (z2 - z) * u;
            const st = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.7, 6), wood);
            st.position.set(px, 0.35, pz); st.castShadow = true; _rope.add(st);
        }
        const r = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, len), rope);
        r.position.set((x + x2) / 2, 0.55, (z + z2) / 2); r.rotation.y = Math.atan2(x2 - x, z2 - z); _rope.add(r);
    });
    // Each seat's start spot, in their colour.
    for (let slot = 0; slot < _n; slot++) {
        const h = _home(slot);
        const m = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), new THREE.MeshBasicMaterial({ color: seat(slot).color, transparent: true, opacity: 0.35 }));
        m.rotation.x = -Math.PI / 2; m.position.set(h.x, 0.04, h.z); _stage.add(m);
    }
    // Shared pieces for the rocks: kept in the scene once so dispose() frees them.
    _shadowGeo = new THREE.CircleGeometry(1, 32);
    _ringGeo = new THREE.RingGeometry(0.93, 1, 40);
    _rockGeo = new THREE.DodecahedronGeometry(0.75, 0);
    _rockMat = new THREE.MeshStandardMaterial({ color: 0x4a3b33, emissive: 0xff5a1f, emissiveIntensity: 0.55, roughness: 0.8 });
    const keep = new THREE.Group();
    keep.add(new THREE.Mesh(_shadowGeo), new THREE.Mesh(_ringGeo), new THREE.Mesh(_rockGeo, _rockMat));
    keep.visible = false; _stage.add(keep);
}

function _home(slot) {
    const at = place(slot), side = at.near ? 1 : -1;
    return { x: (at.u - 0.5) * (W - 3), z: side * (D / 2 - 1.8), face: side > 0 ? Math.PI : 0 };
}
function _buildFig(slot) {
    const h = _home(slot);
    const f = { slot, x: h.x, z: h.z, face: h.face, moving: false, lives: LIVES, cover: 0, out: false, outAt: 0 };
    if (_stage.gl) {
        const c = _stage.character(slot);
        c.rig.root.scale.setScalar(FIG_SCALE);
        c.rig.root.position.set(f.x, 0, f.z);
        c.anim.face(f.face, true);
        Object.assign(f, { rig: c.rig, anim: c.anim });
    }
    return f;
}

// ── Rocks ────────────────────────────────────────────────────────────────────
let _rockId = 0;
function _drop(x, z) {
    const u = _clock / RAMP;
    const r = { id: ++_rockId, x: _clampX(x), z: _clampZ(z), R: _lerp(RADIUS, u), warn: _lerp(WARN, u), t: 0, meshes: null };
    r.warn = _clock >= STORM ? WARN[1] : r.warn;
    if (_stage?.gl) {
        const shadow = new THREE.Mesh(_shadowGeo, new THREE.MeshBasicMaterial({ color: 0x1a0f0a, transparent: true, opacity: 0.0 }));
        shadow.rotation.x = -Math.PI / 2; shadow.position.set(r.x, 0.045, r.z);
        const ring = new THREE.Mesh(_ringGeo, new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.85 }));
        ring.rotation.x = -Math.PI / 2; ring.position.set(r.x, 0.055, r.z); ring.scale.setScalar(r.R);
        const rock = new THREE.Mesh(_rockGeo, _rockMat);
        rock.visible = false; rock.castShadow = true;
        _stage.scene.add(shadow, ring, rock);
        r.meshes = { shadow, ring, rock };
    }
    _rocks.push(r);
}
function _remove(i) {
    const r = _rocks[i];
    if (r.meshes && _stage?.scene) {
        const { shadow, ring, rock } = r.meshes;
        _stage.scene.remove(shadow, ring, rock);
        shadow.material.dispose(); ring.material.dispose();
    }
    _rocks.splice(i, 1);
}
function _land(r) {
    if (_many === 1 || _t - _boomAt > 0.09) { sfx('boom'); haptic([25]); _boomAt = _t; }   // a big room's storm: not twenty booms a second
    if (_stage?.gl) {
        _fx.puff(new THREE.Vector3(r.x, 0.3, r.z), 0xc9a978, 7, r.R * 0.6, 1.4);
        _fx.burst(new THREE.Vector3(r.x, 0.3, r.z), 0xff7a2f, r.R * 0.5, 0.25);
    }
    _figs.forEach(f => {
        if (f.out || f.cover > 0) return;
        if (Math.hypot(f.x - r.x, f.z - r.z) < r.R + BODY * 0.5) _hit(f);
    });
}
function _hit(f) {
    f.lives--;
    if (f.lives > 0) {
        f.cover = COVER;
        f.anim?.play('hit');
        sfx('slam');
        if (_tags.on) _tags.pop(f.slot, 'LAST HEART', '#ffb020', _t);
        else _hud.say('HIT!', `${seat(f.slot).name} · LAST HEART`, 800, _t, '#ffb020');
        return;
    }
    f.out = true; f.outAt = _clock;
    f.anim?.play('fall');
    sfx('mg_lose');
    if (_tags.on) { _tags.pop(f.slot, 'OUT!', '#ff6b5e', _t, 1.4); _tags.hide(f.slot); _hud.out(f.slot); }
    else _hud.say('FLATTENED!', `${seat(f.slot).name} IS OUT`, 1000, _t, '#ff3b30');
}

function _schedule() {
    if (_clock < _nextRock) return;
    const storm = _clock >= STORM;
    const alive = _figs.filter(f => !f.out);
    // A bigger room: as many rocks for the ground there is, then (the storm aims
    // every one) for the players still on it.
    const gap = storm ? STORM_EVERY / Math.max(1, _many > 1 ? alive.length / 4 : 1) : _lerp(EVERY, _clock / RAMP) / _many;
    _nextRock = _clock + gap * (0.8 + Math.random() * 0.4);
    if (storm && !_stormSaid) { _stormSaid = true; _hud.say('METEOR STORM!', 'THE ROPE IS CLOSING IN', 1200, _t, '#ff5a1f'); sfx('bell'); }
    if (alive.length && (storm || Math.random() < AIMED)) {
        const f = alive[Math.floor(Math.random() * alive.length)];
        _drop(f.x + (Math.random() - 0.5) * 0.8, f.z + (Math.random() - 0.5) * 0.8);
    } else _drop((Math.random() - 0.5) * W * _shrinkX, (Math.random() - 0.5) * D * _shrink);
}

// ── Bot: notices a shadow late when easy, runs to the safest nearby spot ────
function _danger(x, z, b) {
    // How bad standing at (x, z) would be, from the shadows this bot has seen.
    let d = 0;
    _rocks.forEach(r => {
        if (!b.seen.has(r.id)) return;
        const gap = Math.hypot(x - r.x, z - r.z) - (r.R + BODY);
        const left = r.warn - r.t;
        if (gap < 0.6) d += (0.6 - gap) * (2.5 - Math.min(2, left));
    });
    // The rope is a trap: keep off the edge.
    d += Math.max(0, 1 - (W / 2 * _shrinkX - Math.abs(x))) * 0.6 + Math.max(0, 1 - (D / 2 * _shrink - Math.abs(z))) * 0.6;
    return d;
}
function _botMove(f, dt) {
    const b = _bot[f.slot];
    const react = 0.5 - _botSkill * 0.36;
    _rocks.forEach(r => { if (r.t >= react * (0.8 + Math.random() * 0.4)) b.seen.add(r.id); });
    b.think -= dt;
    if (b.think <= 0) {
        b.think = 0.28 - _botSkill * 0.16 + Math.random() * 0.1;
        let best = { x: f.x, z: f.z }, bd = _danger(f.x, f.z, b) + Math.random() * (1 - _botSkill) * 0.8;
        for (let k = 0; k < 10; k++) {
            const a = k / 10 * Math.PI * 2, rr = 1.4 + (k % 2) * 1.3;
            const x = _clampX(f.x + Math.sin(a) * rr), z = _clampZ(f.z + Math.cos(a) * rr);
            const s = _danger(x, z, b) + rr * 0.05 + Math.random() * (1 - _botSkill) * 0.8;
            if (s < bd) { bd = s; best = { x, z }; }
        }
        b.tx = best.x; b.tz = best.z;
    }
    const dx = b.tx - f.x, dz = b.tz - f.z, d = Math.hypot(dx, dz) || 1;
    const sp = 0.7 + 0.3 * _botSkill;
    return d < 0.15 ? { dx: 0, dz: 0 } : { dx: dx / d * sp, dz: dz / d * sp };
}

// ── The loop ─────────────────────────────────────────────────────────────────
function _enter(phase) {
    _phase = phase; _phaseT = 0;
    if (phase === 'ready') _hud.say('READY…', 'STAY OFF THE SHADOWS', READY_TIME * 1000, _t, '#facc15');
    else if (phase === 'play') { sfx('go'); _hud.say('GO!', '', 500, _t, '#34d399'); }
}

function _frame(dt) {
    if (_done) return;
    _t += dt; _phaseT += dt;
    _hud.tick(_t);
    if (_phase === 'ready' && _phaseT > READY_TIME) _enter('play');

    if (_phase === 'play') {
        _clock += dt;
        if (_clock > STORM) {
            _shrink = Math.max(SHRINK_TO, 1 - (1 - SHRINK_TO) * (_clock - STORM) / (SHRINK_BY - STORM));
            // However wide it began, the pad ends the size it does for four.
            const toX = SHRINK_TO * W0 / W;
            _shrinkX = Math.max(toX, 1 - (1 - toX) * (_clock - STORM) / (SHRINK_BY - STORM));
            _figs.forEach(f => { f.x = _clampX(f.x); f.z = _clampZ(f.z); });
        }
        _schedule();
        _figs.forEach(f => {
            if (f.out) return;
            f.cover = Math.max(0, f.cover - dt);
            const mv = isBotSlot(f.slot) ? _botMove(f, dt) : (s => ({ dx: s.dx, dz: s.dy }))(_in.seat(f.slot));
            const m = Math.hypot(mv.dx, mv.dz);
            f.moving = m > 0.12;
            if (f.moving) {
                f.x = _clampX(f.x + mv.dx * SPEED * dt); f.z = _clampZ(f.z + mv.dz * SPEED * dt);
                let da = Math.atan2(mv.dx, mv.dz) - f.face; da = Math.atan2(Math.sin(da), Math.cos(da));
                f.face += Math.max(-14 * dt, Math.min(14 * dt, da));
            }
        });
        // Bodies bump.
        for (let i = 0; i < _figs.length; i++) for (let j = i + 1; j < _figs.length; j++) {
            const a = _figs[i], b = _figs[j];
            if (a.out || b.out) continue;
            const dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz);
            if (d >= BODY * 2 || d < 1e-4) continue;
            const push = (BODY * 2 - d) / 2 + 0.02;
            a.x = _clampX(a.x + dx / d * push); a.z = _clampZ(a.z + dz / d * push);
            b.x = _clampX(b.x - dx / d * push); b.z = _clampZ(b.z - dz / d * push);
        }
        for (let i = _rocks.length - 1; i >= 0; i--) {
            const r = _rocks[i];
            const was = r.t;
            r.t += dt;
            if (was < r.warn && r.t >= r.warn) _land(r);
            if (r.t >= r.warn + 0.35) _remove(i);
        }
        const alive = _figs.filter(f => !f.out);
        if (alive.length <= 1) _end(alive.length ? alive[0].slot : _lastOut());
        else if (_clock >= MATCH_TIME) _end(-1);
    }

    // Mirror onto the scene.
    if (_rope) _rope.scale.set(_shrinkX, 1, _shrink);
    if (_dirt) _dirt.scale.set(_shrinkX, _shrink, 1);
    _rocks.forEach(r => {
        if (!r.meshes) return;
        const u = Math.min(1, r.t / r.warn);
        r.meshes.shadow.scale.setScalar(Math.max(0.05, u) * r.R);
        r.meshes.shadow.material.opacity = 0.15 + u * 0.5;
        const fall = r.t - (r.warn - DROP);
        r.meshes.rock.visible = fall > 0 && r.t < r.warn;
        if (r.meshes.rock.visible) {
            const v = fall / DROP;
            r.meshes.rock.position.set(r.x - 3 * (1 - v), 14 * (1 - v) + 0.4, r.z);
            r.meshes.rock.rotation.set(v * 5, v * 3, 0);
        }
        r.meshes.ring.material.opacity = r.t >= r.warn ? Math.max(0, 0.85 - (r.t - r.warn) * 3) : 0.85;
    });
    _figs.forEach(f => {
        if (!f.rig) return;
        f.rig.root.position.set(f.x, 0, f.z);
        if (!f.out) _tags.at(f.slot, f.x, 1.25, f.z);
        if (f.out || _phase === 'over') return;
        f.anim.face(f.face, true);
        f.anim.play(f.cover > COVER - 0.4 ? 'hit' : f.moving ? 'run' : 'ready', { rate: 1.4 });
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
    const best = Math.max(..._figs.map(f => f.outAt));
    const top = _figs.filter(f => f.outAt === best);
    return top.length === 1 ? top[0].slot : -1;
}

function _renderHud() {
    if (!_hud) return;
    const left = _figs.filter(f => !f.out).length;
    for (let slot = 0; slot < _n; slot++) {
        const f = _figs[slot];
        if (!f) continue;
        const hearts = f.out ? 'OUT' : '♥'.repeat(f.lives) + '♡'.repeat(LIVES - f.lives);
        _hud.line(slot, _tags.on ? `☄️ ${hearts}` : `☄️ ${hearts} · ${left} STANDING · ${Math.floor(_clock)}s`);
        if (_clock > 6) _hud.hint(slot, '');
    }
    const el = document.getElementById('mg-neutral');
    if (el && _phase === 'play') el.textContent = `${_clock >= STORM ? 'METEOR STORM' : 'DODGE THE METEORS'} · ${left} LEFT`;
}

function _end(w) {
    if (_phase === 'over') return;
    _phase = 'over';
    _hud.say('');
    _dir.close({
        winner: w, figs: _figs.filter(f => f.rig).map(f => ({ slot: f.slot, rig: f.rig, anim: f.anim })),
        sub: w < 0 ? 'NOBODY GOT FLATTENED' : 'LAST ONE STANDING',
        closeUp: (f, p) => ({ pos: [p.x + 2, p.y + 8.5 * FIG_SCALE, p.z + (seatEdge(f.slot) === 'bottom' ? 1 : -1) * 8 * FIG_SCALE], look: [p.x, p.y + 0.8, p.z] }),
        onDone: () => _finish(w),
    });
    const el = document.getElementById('mg-neutral');
    if (el) el.textContent = w < 0 ? 'DRAW!' : `${seat(w).name} WINS!`;
}

// ── Probe hooks (qa/skyfall.js reads these; they never run in play) ─────────
export function _debugState() {
    return { phase: _phase, n: _n, clock: +_clock.toFixed(2), rocks: _rocks.length,
             pos: _figs.map(f => [+f.x.toFixed(2), +f.z.toFixed(2)]), lives: _figs.map(f => f.lives), out: _figs.map(f => f.out),
             cover: _figs.map(f => +f.cover.toFixed(2)), gl: !!_stage?.gl, turned: !!_stage?.turned };
}
/** Probes: drop one rock now at (x, z). */
export function _debugRock(x, z) { _drop(x, z); }
/** Probes: no more rocks unless a probe drops them. */
export function _debugQuiet() { _nextRock = 1e9; while (_rocks.length) _remove(0); }
/** Probes: put seat i at (x, z), unhurt. */
export function _debugPlace(i, x, z) { const f = _figs[i]; if (f) Object.assign(f, { x, z, cover: 0, lives: LIVES, out: false }); }
