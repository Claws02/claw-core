// ============================================================
// STAGE KIT — the pieces every 3D game was writing for itself
// ============================================================
//
// Six stage games in, the same four things had been written six times: whose
// name and colour a seat has, a HUD that reads right for both players, touch
// input that knows a tap from a drag from a hold, and a handful of particle
// effects. They live here now. None of it knows what game it is in.
//
//   seat(slot)                 name, colour (hex and css), bot flag
//   faceoffHud(stage)          a strip at each end, the far one turned; a big
//                              message drawn twice, back to back
//   sideHud(stage)             a score bar across the top, a pad per player at
//                              the bottom of their own half, one big message
//   seatEdge(slot)             'bottom' or 'top': which end of the table a seat
//                              sits at, at any seat count
//   touch(stage, opts)         per-seat pointer state on that seat's half (or,
//                              at three or four seats, its corner zone):
//                              drag vector, hold time, and tap / release
//                              callbacks. Screen space, in the stage frame.
//   effects(stage)             bursts, puffs and debris that clean themselves up
//   overheadCam(stage, w, d)   the near-overhead, tilted-across-the-long-axis
//                              framing of the face-off 3D games (Vault Heist)
//
// A TV with more than four players ("a big room", bigRoom()) has its own set:
//   place(slot)                which side a seat starts on and how far along it
//   wideArena(w, d)            the arena widened with the room, to fill a TV
//   arenaCam(stage, w, d)      overheadCam, or on a big room's TV a shot from
//                              the front that fits the wide arena between the strips
//   nameTags(stage)            each player's name over their figure, and small
//                              pops there instead of a big message per hit
//   faceoffHud(.., { edges })  the score strips in two rows, top and bottom
//   touch(.., { tv })          a stick sized for the small zone a phone's pad
//                              maps to when twelve share the screen
// ============================================================

import { state } from '../../AppHost.js';
import { isBotSlot, seatFor, slotCount } from '../minigames/MinigameManager.js';
import { zonesFor, seatRing, innerBox, isScreen, MAX_SCREEN_SEATS, CHROME } from '../config/MinigameLayout.js';
import * as Solo from '../minigames/SoloArena.js';

// How many seats the round has: 2 unless the manager has seated more. At two,
// everything below is the face-off exactly as it shipped; at three and four the
// seats take the zone layout's ring (MinigameLayout.zonesFor), corners at four.
// On a TV (MinigameLayout.setScreen) up to twelve, every one of them upright.
const _seatN = () => Math.max(2, Math.min(isScreen() ? MAX_SCREEN_SEATS : 4, slotCount() || 2));
const _zones = stage => zonesFor(_seatN(), stage.width, stage.height);

/**
 * Which edge a seat sits at: 'bottom' (near) or 'top' (far). Games use it for
 * where a seat starts and which way is "theirs" across the arena.
 *
 * On a TV (screen mode) nothing is turned, but a seat still has a side: its
 * zone's edge (the top half at two, the top row past four). Returning 'bottom'
 * for every seat there put every player on the near side of the arena: one
 * end of Snowball Fight's yard, one end of Bumper Cars' rink.
 */
export function seatEdge(slot) {
    if (isScreen()) {
        const z = zonesFor(_seatN(), 1000, 1000)[slot];
        return z?.edge === 'top' ? 'top' : 'bottom';
    }
    const n = _seatN();
    if (n <= 2) return slot === 1 ? 'top' : 'bottom';
    return seatRing(n)[slot]?.edge || 'bottom';
}

/**
 * Where along its edge a seat sits, [from, to] in 0-1 across the screen: the
 * whole edge at two, a half at three or four (seatRing), and on a TV past four
 * the column of its zone in its row. Games place a seat's start inside it.
 */
export function seatSpan(slot) {
    const n = _seatN();
    if (isScreen() && n > 4) {
        const inner = innerBox(1000, 1000), r = zonesFor(n, 1000, 1000)[slot]?.rect;
        return r ? [(r.x - inner.x) / inner.w, (r.x + r.w - inner.x) / inner.w] : [0, 1];
    }
    return n > 2 ? (seatRing(n)[slot]?.span || [0, 1]) : [0, 1];
}

/**
 * On a TV past four, where a seat sits on its edge: depth 0 is the row at the
 * edge, 1 the row inside it, out of `rows` rows that edge has (12 seats: the
 * far edge has two rows, so two seats share each column there). Elsewhere
 * { depth: 0, rows: 1 }. Games start a seat `depth` rows in from its edge, so
 * two seats in one column never start on the same spot.
 */
export function seatRow(slot) {
    const n = _seatN();
    if (!(isScreen() && n > 4)) return { depth: 0, rows: 1 };
    const zs = zonesFor(n, 1000, 1000), me = zs[slot];
    if (!me) return { depth: 0, rows: 1 };
    const ys = [...new Set(zs.filter(z => z.edge === me.edge).map(z => Math.round(z.rect.y)))].sort((a, b) => a - b);
    const idx = ys.indexOf(Math.round(me.rect.y));
    return { depth: me.edge === 'top' ? idx : ys.length - 1 - idx, rows: ys.length };
}

/**
 * The manager's status pill sits bottom centre, where a big room's strips are,
 * and says nothing they don't. Out of the way until the returned function runs.
 */
export function hidePill() {
    const el = document.getElementById('mg-neutral');
    if (!el || !bigRoom()) return () => {};
    el.style.visibility = 'hidden';
    return () => { el.style.visibility = ''; };
}

/** The most seats a game built for the ring takes: four on a phone, twelve on a TV. */
export const maxSeats = () => (isScreen() ? MAX_SCREEN_SEATS : 4);

/** More than four on a TV: the arena goes wide and the names go on the figures. */
export const bigRoom = () => isScreen() && _seatN() > 4;

/**
 * Where a seat starts: `near` (its side of the arena: the camera's, or a
 * phone's bottom end) and `u`, 0-1 along that side. Up to four it is the seat's
 * own edge and the middle of its span, as ever. In a big room the first half of
 * the seats line the near side and the rest the far one, in the order of their
 * score strips (faceoffHud's edges), so each player starts by their own strip.
 */
export function place(slot) {
    const n = _seatN();
    if (bigRoom()) {
        const m = Math.ceil(n / 2), near = slot < m, i = near ? slot : slot - m;
        return { near, i, of: near ? m : n - m, u: (i + 0.5) / (near ? m : n - m) };
    }
    const [a, b] = seatSpan(slot);
    return { near: seatEdge(slot) === 'bottom', i: 0, of: 1, u: (a + b) / 2 };
}

/**
 * An arena built w × d for up to four, for this room: past four on a TV it gets
 * wider with the count (a quarter of w each), so everybody keeps the ground they
 * had at four and the figures stay as big on the screen. 12 on a 10 × 16 lawn
 * play on 30 × 16, which is a TV's own shape.
 */
export const wideArena = (w, d) => (bigRoom() ? { W: w * _seatN() / 4, D: d } : { W: w, D: d });

export function seat(slot) {
    const p = state.players[seatFor(slot)] || {};
    const color = p.color ?? (slot === 0 ? 0xff3b3b : 0x3b8eff);
    return {
        name: (p.name || `P${slot + 1}`).toUpperCase(),
        color, css: '#' + color.toString(16).padStart(6, '0'),
        bot: isBotSlot(slot),
    };
}

const TXT = 'color:#fff8ee;text-shadow:0 2px 0 rgba(0,0,0,.6),0 0 12px rgba(0,0,0,.55);letter-spacing:2px;';

function _pop(el, on) {
    el.style.animation = 'none'; void el.offsetWidth;
    el.style.animation = on ? 'countPop .35s ease' : 'none';
}

/** A strip at each player's end and a message drawn for both. */
export function faceoffHud(stage, { bg = 'rgba(12,10,20,.72)', edges = false } = {}) {
    // Played alone for a score, one strip and one message across the whole screen.
    const solo = Solo.isSolo();
    if (!solo && (_seatN() > 2 || isScreen())) return _ringHud(stage, bg, edges && bigRoom());
    const root = stage.hud;
    root.classList.add('bfont');
    const halves = (solo ? [0] : [0, 1]).map(slot => {
        const s = seat(slot);
        const half = document.createElement('div');
        half.style.cssText = `position:absolute;left:0;right:0;height:${solo ? 100 : 50}%;pointer-events:none;` +
            (slot === 0 ? 'bottom:0;' : 'top:0;transform:rotate(180deg);');
        // Inset past the manager's status pill at the outer edge (R1b).
        const strip = document.createElement('div');
        strip.style.cssText = 'position:absolute;left:50%;bottom:52px;transform:translateX(-50%);padding:3px 12px;' +
            `border-radius:14px;background:${bg};border:2px solid ${s.css};white-space:nowrap;text-align:center;` + TXT;
        const line = document.createElement('div'); line.style.fontSize = '15px';
        const hint = document.createElement('div'); hint.style.cssText = 'font-size:12px;opacity:.9;';
        strip.append(line, hint);
        const box = document.createElement('div');
        box.style.cssText = 'position:absolute;left:50%;top:38%;transform:translate(-50%,-50%);text-align:center;' +
            'opacity:0;transition:opacity .2s;white-space:nowrap;' + TXT;
        const big = document.createElement('div'); big.style.cssText = 'font-size:44px;display:inline-block;';
        const sub = document.createElement('div'); sub.style.fontSize = '15px';
        box.append(big, sub);
        half.append(strip, box);
        root.appendChild(half);
        return { line, hint, box, big, sub };
    });
    let clearAt = 0;
    return {
        line(slot, text) { if (halves[slot]) halves[slot].line.textContent = text; },
        hint(slot, text) { if (!halves[slot]) return; halves[slot].hint.textContent = text; halves[slot].hint.style.display = text ? '' : 'none'; },
        say(msg, sub = '', ms = 0, now = 0, color = '') {
            halves.forEach(h => {
                h.big.textContent = msg; h.sub.textContent = sub; h.big.style.color = color;
                h.box.style.opacity = msg ? '1' : '0';
                _pop(h.big, !!msg);
            });
            clearAt = ms ? now + ms / 1000 : 0;
        },
        out() {},
        tick(now) { if (clearAt && now > clearAt) { clearAt = 0; this.say(''); } },
    };
}

/**
 * faceoffHud at three or four seats: a strip in each seat's own zone, at its
 * outer edge and turned with it, and the big message still drawn twice, back
 * to back, once for each end of the table. With `edges` (a big room on a TV) the
 * strips stand in two rows along the top and bottom instead, clear of the arena,
 * each opening with its player's name.
 */
function _ringHud(stage, bg, edges = false) {
    if (edges) stage.own(hidePill());
    const root = stage.hud;
    root.classList.add('bfont');
    const n = _seatN();
    const strips = Array.from({ length: n }, (_, slot) => {
        const s = seat(slot);
        const box = document.createElement('div');
        box.style.cssText = 'position:absolute;pointer-events:none;';
        const strip = document.createElement('div');
        strip.style.cssText = 'position:absolute;left:50%;bottom:6px;transform:translateX(-50%);padding:2px 9px;max-width:calc(100% - 10px);' +
            `box-sizing:border-box;border-radius:12px;background:${bg};border:2px solid ${s.css};white-space:nowrap;overflow:hidden;` +
            'text-overflow:ellipsis;text-align:center;' + TXT;
        const line = document.createElement('div'); line.style.cssText = 'font-size:13px;overflow:hidden;text-overflow:ellipsis;';
        const hint = document.createElement('div'); hint.style.cssText = 'font-size:10px;opacity:.9;overflow:hidden;text-overflow:ellipsis;';
        strip.append(line, hint);
        if (edges) {
            strip.style.bottom = 'auto'; strip.style.top = '50%'; strip.style.transform = 'translate(-50%,-50%)';
            strip.style.width = 'calc(100% - 8px)'; strip.style.padding = '1px 6px'; line.style.letterSpacing = '1px';
        }
        box.appendChild(strip);
        root.appendChild(box);
        return { box, line, hint, name: edges ? s.name.slice(0, 9) + ' ' : '' };
    });
    const layout = () => {
        if (edges) {
            strips.forEach(({ box: b }, slot) => {
                const p = place(slot), w = stage.width / p.of;
                b.style.left = p.i * w + 'px'; b.style.width = w + 'px'; b.style.height = CHROME.EDGE_RESERVE + 'px';
                b.style.top = (p.near ? stage.height - CHROME.EDGE_RESERVE : 0) + 'px';
            });
            return;
        }
        _zones(stage).forEach((z, slot) => {
            const b = strips[slot]?.box; if (!b) return;
            const r = z.rect;
            b.style.left = r.x + 'px'; b.style.top = r.y + 'px'; b.style.width = r.w + 'px'; b.style.height = r.h + 'px';
            b.style.transform = z.rot === 180 ? 'rotate(180deg)' : '';
        });
    };
    stage.onResize(layout);
    // On a TV the big message is drawn once, upright, across the middle.
    const halves = (isScreen() ? [-1] : [0, 1]).map(k => {
        const half = document.createElement('div');
        half.style.cssText = 'position:absolute;left:0;right:0;pointer-events:none;' +
            (k < 0 ? 'top:0;bottom:0;' : k === 0 ? 'height:50%;bottom:0;' : 'height:50%;top:0;transform:rotate(180deg);');
        const box = document.createElement('div');
        box.style.cssText = 'position:absolute;left:50%;top:38%;transform:translate(-50%,-50%);text-align:center;' +
            'opacity:0;transition:opacity .2s;white-space:nowrap;' + TXT;
        const big = document.createElement('div'); big.style.cssText = 'font-size:40px;display:inline-block;';
        const sub = document.createElement('div'); sub.style.fontSize = '14px';
        box.append(big, sub);
        half.appendChild(box);
        root.appendChild(half);
        return { box, big, sub };
    });
    let clearAt = 0;
    return {
        line(slot, text) { if (strips[slot]) strips[slot].line.textContent = strips[slot].name + text; },
        /** Grey a strip whose player is out of the round. */
        out(slot, on = true) { if (strips[slot]) strips[slot].box.style.opacity = on ? '.45' : '1'; },
        hint(slot, text) { const h = strips[slot]?.hint; if (h) { h.textContent = text; h.style.display = text ? '' : 'none'; } },
        say(msg, sub = '', ms = 0, now = 0, color = '') {
            halves.forEach(h => {
                h.big.textContent = msg; h.sub.textContent = sub; h.big.style.color = color;
                h.box.style.opacity = msg ? '1' : '0';
                _pop(h.big, !!msg);
            });
            clearAt = ms ? now + ms / 1000 : 0;
        },
        tick(now) { if (clearAt && now > clearAt) { clearAt = 0; this.say(''); } },
    };
}

/**
 * A top bar, a pad per player at the bottom of their half, one big message.
 * At three or four seats (side by side along one edge) a pad per player under
 * their own strip of the screen, slot 0 on the right as at two.
 */
export function sideHud(stage, { padWidth = 260 } = {}) {
    const n = Solo.isSolo() ? 1 : _seatN();
    const root = stage.hud;
    root.classList.add('bfont');
    const el = (css, parent = root) => { const e = document.createElement('div'); e.style.cssText = css; parent.appendChild(e); return e; };
    const bar = el('position:absolute;top:10px;left:50%;transform:translateX(-50%);display:flex;gap:14px;align-items:center;' +
        'padding:5px 16px;border-radius:14px;background:rgba(20,12,24,.62);font-size:19px;white-space:nowrap;' + TXT);
    const pads = Array.from({ length: n }, (_, slot) => {
        const s = seat(slot);
        const pad = el(`position:absolute;bottom:10px;width:${padWidth}px;padding:3px 8px;border-radius:14px;text-align:center;box-sizing:border-box;overflow:hidden;text-overflow:ellipsis;` +
            `white-space:nowrap;background:rgba(20,12,24,.55);border:2px solid ${s.css};transition:background .12s;` + TXT);
        const name = el('font-size:15px;', pad); name.textContent = s.name + (s.bot ? ' · BOT' : '');
        const hint = el('font-size:11px;opacity:.9;', pad);
        return { pad, hint };
    });
    const box = el('position:absolute;left:50%;top:32%;transform:translate(-50%,-50%);text-align:center;white-space:nowrap;' +
        'opacity:0;transition:opacity .15s;' + TXT);
    const big = el('font-size:54px;display:inline-block;', box);
    const sub = el('font-size:18px;', box);
    const layout = () => {
        const W = stage.width;
        if (n > 2) {
            const pw = Math.min(padWidth, W / n - 10);
            pads.forEach((p, slot) => { p.pad.style.width = pw + 'px'; p.pad.style.left = (W * (n - 1 - slot + 0.5) / n - pw / 2) + 'px'; });
            return;
        }
        if (n === 1) { pads[0].pad.style.left = (W * 0.5 - padWidth / 2) + 'px'; return; }
        pads[0].pad.style.left = (W * 0.75 - padWidth / 2) + 'px';
        pads[1].pad.style.left = (W * 0.25 - padWidth / 2) + 'px';
    };
    stage.onResize(layout);
    let clearAt = 0;
    return {
        bar(html) { bar.innerHTML = html; },
        hint(slot, text) { if (!pads[slot]) return; pads[slot].hint.textContent = text; pads[slot].hint.style.display = text ? '' : 'none'; },
        lit(slot, on, color = 'rgba(250,204,21,.35)') { if (pads[slot]) pads[slot].pad.style.background = on ? color : 'rgba(20,12,24,.55)'; },
        say(msg, subText = '', ms = 0, now = 0, color = '') {
            big.textContent = msg; sub.textContent = subText; big.style.color = color;
            box.style.opacity = msg ? '1' : '0';
            _pop(big, !!msg);
            clearAt = ms ? now + ms / 1000 : 0;
        },
        tick(now) { if (clearAt && now > clearAt) { clearAt = 0; this.say(''); } },
    };
}

/**
 * HUD for the upright hold: the phone stands portrait and is passed round, so
 * there is one reader at a time and everything reads one way up. A bar across
 * the top and a big centred message, with the same say/tick as the others.
 */
export function uprightHud(stage) {
    const root = stage.hud;
    root.classList.add('bfont');
    const el = (css, parent = root) => { const e = document.createElement('div'); e.style.cssText = css; parent.appendChild(e); return e; };
    const bar = el('position:absolute;top:calc(10px + env(safe-area-inset-top, 0px));left:50%;transform:translateX(-50%);max-width:calc(100% - 20px);' +
        'display:flex;flex-wrap:wrap;justify-content:center;gap:4px 12px;align-items:center;padding:5px 14px;border-radius:14px;' +
        'background:rgba(20,12,24,.62);font-size:17px;' + TXT);
    const box = el('position:absolute;left:50%;top:30%;transform:translate(-50%,-50%);width:94%;text-align:center;' +
        'opacity:0;transition:opacity .15s;' + TXT);
    const big = el('font-size:46px;display:inline-block;line-height:1.05;', box);
    const sub = el('font-size:17px;margin-top:4px;', box);
    let clearAt = 0;
    return {
        bar(html) { bar.innerHTML = html; },
        hint() {},
        say(msg, subText = '', ms = 0, now = 0, color = '') {
            big.textContent = msg; sub.textContent = subText; big.style.color = color;
            box.style.opacity = msg ? '1' : '0';
            _pop(big, !!msg);
            clearAt = ms ? now + ms / 1000 : 0;
        },
        tick(now) { if (clearAt && now > clearAt) { clearAt = 0; this.say(''); } },
    };
}

/**
 * Per-seat touch on that seat's half. `split` is 'y' for the face-off hold
 * (P1 the bottom half) or 'x' for the side hold (P1 the right half).
 *
 * Each seat's state: `down` (a finger is on), `dx, dy` (drag from where it went
 * down, in stage px, clamped to `stick` and normalised to -1..1), `held` (s),
 * `moved` (past the tap threshold). Callbacks: onDown(slot), onTap(slot),
 * onRelease(slot, { dx, dy, held, moved }). Bot seats are ignored.
 *
 * `tv`: in a big room on a TV each phone's whole pad lands in a small zone (a
 * third of the screen's height at twelve), so 55 px there was a thumb dragged
 * most of the way across the phone. With tv set, the stick and the tap
 * threshold shrink with the zone, and the thumb travels what it does on a phone.
 */
export function touch(stage, { split = 'y', stick = 55, tapPx = 12, tapMs = 220, floating = true, tv = false,
                               onDown, onTap, onRelease } = {}) {
    // At three or four seats on the face-off hold, a touch belongs to the seat
    // whose zone it lands in (nearest zone, for the reserved bands at the ends);
    // on the side hold, to the seat whose strip of the edge it is in, slot 0 on
    // the right as at two.
    const n = _seatN();
    if (tv) { const k = padScale(split === 'x', stage.width, stage.height); stick *= k; tapPx *= k; }
    const seats = Array.from({ length: n }, () => ({ pid: null, ax: 0, ay: 0, t0: 0, dx: 0, dy: 0, moved: false, down: false, held: 0 }));
    const ringSlot = p => {
        let best = 0, bd = Infinity;
        _zones(stage).forEach((z, i) => {
            const r = z.rect;
            const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w)), dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h));
            const d = Math.hypot(dx, dy);
            if (d < bd) { bd = d; best = i; }
        });
        return best;
    };
    const stripSlot = p => Math.max(0, Math.min(n - 1, n - 1 - Math.floor(p.x / (stage.width / n))));
    // Played alone for a score (SoloArena), the whole screen is slot 0's.
    const slotAt = p => (Solo.isSolo() ? 0 : n > 2 ? (split === 'y' ? ringSlot(p) : stripSlot(p))
        : split === 'y' ? (p.y >= stage.height / 2 ? 0 : 1) : (p.x >= stage.width / 2 ? 0 : 1));
    stage.listen('pointerdown', e => {
        e.preventDefault();
        const p = stage.toLocal(e.clientX, e.clientY);
        const slot = slotAt(p);
        const s = seats[slot];
        if ((!Solo.isSolo() && isBotSlot(slot)) || s.pid !== null) return;
        Object.assign(s, { pid: e.pointerId, ax: p.x, ay: p.y, t0: performance.now(), dx: 0, dy: 0, moved: false, down: true });
        onDown?.(slot);
    });
    stage.listen('pointermove', e => {
        const s = seats.find(x => x.pid === e.pointerId);
        if (!s) return;
        const p = stage.toLocal(e.clientX, e.clientY);
        let dx = p.x - s.ax, dy = p.y - s.ay;
        const len = Math.hypot(dx, dy);
        if (len > tapPx) s.moved = true;
        if (floating && len > stick) { s.ax = p.x - dx / len * stick; s.ay = p.y - dy / len * stick; dx = dx / len * stick; dy = dy / len * stick; }
        s.dx = Math.max(-1, Math.min(1, dx / stick));
        s.dy = Math.max(-1, Math.min(1, dy / stick));
    });
    const up = e => {
        const s = seats.find(x => x.pid === e.pointerId);
        if (!s) return;
        const slot = seats.indexOf(s);
        const held = (performance.now() - s.t0) / 1000;
        const info = { dx: s.dx, dy: s.dy, held, moved: s.moved };
        Object.assign(s, { pid: null, down: false, dx: 0, dy: 0, moved: false });
        if (!info.moved && held * 1000 < tapMs) onTap?.(slot);
        onRelease?.(slot, info);
    };
    stage.listen('pointerup', up);
    stage.listen('pointercancel', up);
    return {
        seat: slot => {
            const s = seats[slot];
            s.held = s.down ? (performance.now() - s.t0) / 1000 : 0;
            return s;
        },
    };
}

/**
 * How big a phone's pad is on the TV next to on the phone (1 up to four seats):
 * the pad is fitted, about half as wide as it is tall and some 620 px high on
 * the phone, into the seat's zone (or its strip of the width, side-on).
 */
export function padScale(sideon, w, h) {
    if (!bigRoom()) return 1;
    const n = _seatN(), z = sideon ? { w: w / n, h } : zonesFor(n, w, h)[0].rect;
    return Math.max(0.25, Math.min(1, Math.min(z.h, z.w * 2) / 620));
}

/**
 * Names over the figures in a big room, where a colour among twelve isn't
 * enough to find yourself by. at(slot, x, y, z) each frame with the top of the
 * figure's head (the tag stands `back` behind it, so from above it sits clear of
 * the figure and not across its face); pop(slot, text) shows a word there for a moment (a hit, a
 * spill), in place of a message across everybody's screen. draw(now) once the
 * camera is set. Up to four seats every call does nothing.
 */
export function nameTags(stage, { back = 0.85 } = {}) {
    if (!bigRoom() || !stage.gl) return { on: bigRoom(), at() {}, hide() {}, pop() {}, draw() {} };
    const v = new THREE.Vector3();
    const tags = Array.from({ length: _seatN() }, (_, slot) => {
        const s = seat(slot);
        const el = document.createElement('div');
        el.className = 'bfont';
        el.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;white-space:nowrap;text-align:center;opacity:0;will-change:transform;' + TXT;
        const name = document.createElement('div');
        name.style.cssText = `display:inline-block;font-size:13px;line-height:15px;letter-spacing:1px;padding:0 6px;border-radius:8px;background:rgba(12,10,20,.62);border-bottom:3px solid ${s.css};`;
        name.textContent = s.name.slice(0, 9);
        const word = document.createElement('div');
        word.style.cssText = 'position:absolute;left:50%;bottom:100%;transform:translateX(-50%);font-size:17px;';
        el.append(name, word);
        stage.hud.appendChild(el);
        return { el, word, x: 0, y: 0, z: 0, on: false, until: -1 };
    });
    return {
        on: true,
        at(slot, x, y, z) { const t = tags[slot]; if (t) { t.x = x; t.y = y; t.z = z; t.on = true; } },
        hide(slot) { if (tags[slot]) tags[slot].on = false; },
        pop(slot, text, color, now, s = 0.9) {
            const t = tags[slot]; if (!t) return;
            t.word.textContent = text; t.word.style.color = color || ''; t.until = now + s; _pop(t.word, false);
        },
        draw(now) {
            stage.camera.updateMatrixWorld();
            tags.forEach(t => {
                const word = now < t.until;
                if (!word && t.until >= 0) { t.until = -1; t.word.textContent = ''; }
                t.el.style.opacity = t.on || word ? '1' : '0';
                if (!t.on && !word) return;
                v.set(t.x, t.y, t.z - back).project(stage.camera);
                const px = (v.x + 1) / 2 * stage.width, py = (1 - v.y) / 2 * stage.height;
                t.el.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) translate(-50%,-100%)`;
            });
        },
    };
}

/** Short-lived effects in the stage's scene. Call update(dt) every frame. */
export function effects(stage) {
    const live = [];
    const add = (obj, life, fn) => { if (!stage.gl) return; stage.add(obj); live.push({ obj, t: 0, life, fn }); };
    return {
        burst(at, color = 0xffd27a, size = 0.5, life = 0.25) {
            const m = new THREE.Mesh(new THREE.SphereGeometry(size, 12, 10), new THREE.MeshBasicMaterial({ color, transparent: true }));
            m.position.copy(at);
            add(m, life, (o, t) => { o.scale.setScalar(1 + t / life * 5); o.material.opacity = 1 - t / life; });
        },
        puff(at, color = 0xeeeeee, n = 6, spread = 0.6, rise = 1.2) {
            for (let i = 0; i < n; i++) {
                const m = new THREE.Mesh(new THREE.SphereGeometry(0.16 + Math.random() * 0.12, 8, 6),
                    new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.8, roughness: 1 }));
                m.position.copy(at);
                const v = new THREE.Vector3((Math.random() - 0.5) * spread * 2, Math.random() * rise + 0.2, (Math.random() - 0.5) * spread * 2);
                add(m, 1.1 + Math.random() * 0.5, (o, t, dt) => {
                    o.position.addScaledVector(v, dt); o.scale.setScalar(1 + t * 2.2);
                    o.material.opacity = Math.max(0, 0.8 * (1 - t / 1.5));
                });
            }
        },
        confetti(at, colors, n = 18, speed = 3) {
            for (let i = 0; i < n; i++) {
                const m = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.2),
                    new THREE.MeshBasicMaterial({ color: colors[i % colors.length], side: THREE.DoubleSide, transparent: true }));
                m.position.copy(at);
                const a = Math.random() * Math.PI * 2;
                const v = new THREE.Vector3(Math.cos(a) * speed * Math.random(), 2 + Math.random() * speed, Math.sin(a) * speed * Math.random());
                add(m, 1.4, (o, t, dt) => {
                    v.y -= 7 * dt; o.position.addScaledVector(v, dt);
                    o.rotation.x += dt * 9; o.rotation.y += dt * 7; o.material.opacity = Math.max(0, 1 - Math.max(0, t - 0.9) * 2);
                });
            }
        },
        add,
        update(dt) {
            for (let i = live.length - 1; i >= 0; i--) {
                const f = live[i];
                f.t += dt; f.fn?.(f.obj, f.t, dt);
                if (f.t >= f.life) {
                    stage.scene?.remove(f.obj);
                    f.obj.traverse?.(n => { n.geometry?.dispose(); n.material?.dispose(); });
                    live.splice(i, 1);
                }
            }
        },
    };
}

/**
 * The face-off overhead shot: looking almost straight down, leaning in from
 * the +x long side so neither end is favoured, framing a w × d floor with
 * `margin` spare along its length for each end's HUD strip. Set camera.up to
 * (0, 0, -1) once; see MINIGAME_STANDARD §10.
 */
export function overheadCam(stage, w, d, margin = 8, tilt = 0.3) {
    const fov = (stage?.camera?.fov ?? 38) * Math.PI / 180;
    const aspect = (stage?.width || 412) / Math.max(1, stage?.height || 892);
    const t = Math.tan(fov / 2);
    const h = Math.max((d + margin) / (2 * t), (w + 2.4) / (2 * t * aspect));
    return { pos: [h * Math.sin(tilt), h * Math.cos(tilt), 0], look: [0, 0, 0] };
}

/**
 * The shot of an arena: overheadCam, or in a big room on a TV one from the
 * front, `tilt` radians off straight down, as close as it can be with the whole
 * w × d floor (and figures `tall` high on its far side) between the two rows of
 * score strips. Everybody watches from the sofa, so nobody's end is favoured.
 */
let _camKey = '', _camAt = null;
export function arenaCam(stage, w, d, margin = 8, { tilt = 0.5, tall = 1.8 } = {}) {
    if (!bigRoom()) return overheadCam(stage, w, d, margin);
    const width = stage?.width || 1280, height = stage?.height || 720;
    const key = [w, d, tilt, tall, width, height, stage?.camera?.fov].join();
    if (key === _camKey) return _camAt;
    const t = Math.tan((stage?.camera?.fov ?? 38) * Math.PI / 360), aspect = width / height;
    const c = Math.cos(tilt), s = Math.sin(tilt);
    const maxY = 1 - 2 * (CHROME.EDGE_RESERVE + 4) / height, maxX = 0.98;
    // The floor's near corners, and the heads along its far edge.
    const pts = [[w / 2, 0, d / 2], [w / 2, tall, -d / 2]];
    const fit = (dist, lz) => {
        let lo = Infinity, hi = -Infinity, x = 0;
        pts.forEach(([px, py, pz]) => {
            const ry = py - dist * c, rz = pz - lz - dist * s;
            const depth = -(ry * c + rz * s);
            const y = depth > 0.1 ? (ry * s - rz * c) / (depth * t) : 9;
            lo = Math.min(lo, y); hi = Math.max(hi, y); x = Math.max(x, depth > 0.1 ? px / (depth * t * aspect) : 9);
        });
        return { lo, hi, x };
    };
    // For a distance, the look point that centres the floor; then the nearest distance that fits.
    const centre = dist => {
        let a = -d, b = d;
        for (let k = 0; k < 24; k++) { const m = (a + b) / 2, f = fit(dist, m); if (f.lo + f.hi > 0) b = m; else a = m; }
        return (a + b) / 2;
    };
    let near = 4, far = 120;
    for (let k = 0; k < 24; k++) {
        const m = (near + far) / 2, f = fit(m, centre(m));
        if (f.hi <= maxY && -f.lo <= maxY && f.x <= maxX) far = m; else near = m;
    }
    const lz = centre(far);
    _camKey = key;
    return (_camAt = { pos: [0, far * c, lz + far * s], look: [0, 0, lz] });
}
