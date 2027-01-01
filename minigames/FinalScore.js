// FinalScore.js — the screen between the last whistle and the coins.
//
// Every minigame ended straight on the coins scoreboard: who won, what it paid.
// What it never said was the SCORE. A 3–2 penalty shootout and a 5–0 rout looked
// identical, and the table could not see how close it had been or how badly
// somebody had been beaten. This screen comes first and says exactly that: each
// player's number in the game's own unit, and the margin in words ("won by 3
// goals", "level at 12 pancakes"). The coins scoreboard follows it.
//
// A game reports its numbers with MinigameManager.reportScore() just before it
// calls onWin. A game that has not reported shows nothing here and goes straight
// to the coins, so a new game is never stuck behind a screen with no numbers;
// qa/finalscore.mjs is what stops one shipping without them.
//
// Built from the scoreboard's own classes (.mg-score-screen, .mg-sc-*) so both
// apps that carry claw-core style it without a stylesheet of their own; the few
// things that are new are inline.

import { createCourseMap } from './CourseMap.js';
import { chipCss } from '../engine/Ink.js';
import { isScreen } from '../config/MinigameLayout.js';

/**
 * What a game reports. Normalised here so the screen never has to guess.
 *   values  one number per slot, in slot order
 *   unit    the plural ('goals', 'pins', 'seconds'); one: the singular
 *   lower   true when the smaller number wins (a time, strokes)
 *   fmt     optional (n) => string, for times and the like
 *   label   optional caption under the headline ("FIRST TO 3")
 *   values may also be strings for a game whose score is not a number
 *   (a reaction time a player never set: 'FOUL'); those never get a margin.
 *   track   optional, a race's course: one 0..1 per slot, how far along each
 *           racer got (1 = over the line). The screen draws it as a map.
 */
export function normalise(values, spec = {}) {
    if (!Array.isArray(values) || !values.length) return null;
    const unit = typeof spec.unit === 'string' ? spec.unit : '';
    return {
        values: values.map(v => (typeof v === 'number' && Number.isFinite(v)) ? v : (v == null ? '–' : String(v))),
        unit,
        one: typeof spec.one === 'string' ? spec.one : unit.replace(/s$/, ''),
        lower: !!spec.lower,
        fmt: typeof spec.fmt === 'function' ? spec.fmt : null,
        label: typeof spec.label === 'string' ? spec.label : '',
        track: Array.isArray(spec.track) && spec.track.length >= values.length
            ? spec.track.slice(0, values.length).map(p => Math.max(0, Math.min(1, Number(p) || 0))) : null,
    };
}

function _num(rep, v) {
    if (typeof v !== 'number') return String(v);
    if (rep.fmt) { try { return String(rep.fmt(v)); } catch (e) { /* fall through */ } }
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function _units(rep, v) {
    if (!rep.unit) return '';
    return (typeof v === 'number' && Math.abs(v) === 1) ? rep.one : rep.unit;
}

/** "won by 3 goals" / "level at 2 goals" — the line the screen exists for. */
export function marginLine(rep, winnerId, names) {
    const vals = rep.values;
    const nums = vals.map((v, i) => ({ v, i })).filter(e => typeof e.v === 'number');
    // A race somebody did not finish has one time and one distance: there is
    // no gap to state, only who got there.
    if (nums.length < 2) return winnerId >= 0 && names[winnerId] ? `${names[winnerId]} finished first` : '';
    const better = (a, b) => rep.lower ? a < b : a > b;
    const sorted = nums.slice().sort((a, b) => rep.lower ? a.v - b.v : b.v - a.v);
    const top = sorted[0], next = sorted[1];
    if (top.v === next.v) {
        const lvl = `${_num(rep, top.v)}${rep.unit ? ' ' + _units(rep, top.v) : ''}`;
        return winnerId >= 0 && names[winnerId]
            ? `Level at ${lvl}, ${names[winnerId]} took it on the tiebreak`
            : `Dead level at ${lvl}`;
    }
    // The winner the game named is the one the line is about, even when its
    // number is not the best one shown (a game decided on something else).
    const w = winnerId >= 0 && typeof vals[winnerId] === 'number' ? winnerId : top.i;
    const rival = nums.filter(e => e.i !== w).sort((a, b) => rep.lower ? a.v - b.v : b.v - a.v)[0];
    if (!rival || !better(vals[w], rival.v)) return names[w] ? `${names[w]} wins` : '';
    const gap = Math.abs(vals[w] - rival.v);
    const by = `${_num(rep, gap)}${rep.unit ? ' ' + _units(rep, gap) : ''}`;
    const over = nums.length > 2 && names[rival.i] ? ` over ${names[rival.i]}` : '';
    return `${names[w] || 'Winner'} won by ${by}${over}`;
}

/**
 * Put the screen up. `done` runs once, on the button or the timer.
 * opts: { layer, slots, names, hues, winnerId, rep, register, standings }
 *
 * On a TV (screen mode) nobody is across the table: one panel, upright. Past four
 * players it is a table in finishing order (by `standings`, higher is better),
 * because a row of twelve cards leaves no room for a name.
 */
export function showFinalScore(opts, done) {
    const { layer, slots, names, hues, winnerId, rep, register, standings } = opts;
    const tv = isScreen(), table = tv && slots.length > 4;
    if (!layer || !rep) { done(); return; }
    layer.querySelectorAll('.mg-final-screen').forEach(e => e.remove());

    const scr = document.createElement('div');
    scr.className = 'mg-score-screen mg-final-screen';

    const nums = rep.values.filter(v => typeof v === 'number');
    const best = nums.length ? (rep.lower ? Math.min(...nums) : Math.max(...nums)) : null;
    const margin = marginLine(rep, winnerId, names);
    // Two players read as a scoreline; more read as a list of cards.
    const line = slots.length === 2 ? `${_num(rep, rep.values[0])} – ${_num(rep, rep.values[1])}` : '';

    const card = i => {
        const v = rep.values[i];
        const top = (winnerId >= 0 ? i === winnerId : (typeof v === 'number' && v === best));
        const el = document.createElement('div');
        el.className = 'mg-sc-card' + (top ? ' mg-sc-win' : '');
        const nm = document.createElement('div');
        nm.className = 'mg-sc-name';
        // The name on a block of the player's own colour, as it was over their figure.
        const chip = document.createElement('span');
        chip.style.cssText = chipCss(hues[i] || '#ffffff') + 'max-width:100%;box-sizing:border-box;overflow:hidden;text-overflow:ellipsis;vertical-align:bottom;';
        chip.textContent = names[i] || `Player ${i + 1}`;   // a name can come from another phone
        nm.style.padding = '2px'; nm.append(chip);
        const big = document.createElement('div');
        big.className = 'mg-sc-coins';
        big.style.cssText = 'color:#fff;font-size:calc(44px * var(--ts, 1));';
        big.textContent = _num(rep, v);
        const unit = document.createElement('div');
        unit.className = 'mg-sc-line mg-sc-dim';
        unit.textContent = _units(rep, v) || ' ';
        el.append(nm, big, unit);
        return el;
    };

    // Finishing order: the winner, then by standings (or the number shown).
    const worth = i => {
        if (Array.isArray(standings) && typeof standings[i] === 'number') return standings[i];
        const v = rep.values[i];
        return typeof v === 'number' ? (rep.lower ? -v : v) : -Infinity;
    };
    const ranking = () => {
        const list = document.createElement('div');
        list.className = 'mg-sc-table';
        const order = slots.slice().sort((a, b) => (b === winnerId) - (a === winnerId) || worth(b) - worth(a));
        const cols = order.length > 6 ? 2 : 1, rows = Math.ceil(order.length / cols);
        list.style.cssText = `display:grid;grid-auto-flow:column;grid-template-rows:repeat(${rows}, auto);grid-template-columns:repeat(${cols}, minmax(0, 1fr));` +
            `gap:8px 14px;width:min(${cols * 460}px, 92%);`;
        order.forEach(i => {
            const place = i === winnerId ? 1 : Math.max(winnerId >= 0 ? 2 : 1, 1 + order.filter(o => o !== i && worth(o) > worth(i)).length);
            const el = document.createElement('div');
            el.className = 'mg-sc-card' + (place === 1 ? ' mg-sc-win' : '');
            el.style.cssText = 'display:flex;align-items:center;gap:12px;padding:6px 14px;text-align:left;';
            const cell = (cls, css, text) => { const c = document.createElement('div'); c.className = cls; c.style.cssText = css; c.textContent = text; el.appendChild(c); return c; };
            cell('mg-sc-coins', 'color:inherit;font-size:26px;margin:0;width:1.3em;text-align:center;', String(place));
            const nm = cell('mg-sc-name', 'flex:1 1 auto;min-width:0;margin:0;padding:2px;font-size:26px;', ''), chip = document.createElement('span');
            chip.style.cssText = chipCss(hues[i] || '#ffffff'); chip.textContent = names[i] || `Player ${i + 1}`; nm.append(chip);
            const v = rep.values[i];
            cell('mg-sc-coins', 'flex:none;color:inherit;font-size:28px;margin:0;', _num(rep, v));
            if (rep.unit) cell('mg-sc-line mg-sc-dim', 'flex:none;font-size:14px;margin:0;', _units(rep, v));
            list.appendChild(el);
        });
        return list;
    };

    const panel = side => {
        const p = document.createElement('div');
        p.className = `mg-sc-panel ${side}`;
        const h = document.createElement('div');
        h.className = 'mg-sc-head';
        h.textContent = 'FINAL SCORE';
        p.appendChild(h);
        if (line) {
            const s = document.createElement('div');
            s.className = 'mg-sc-head';
            s.style.cssText = 'color:#fff;font-size:calc(40px * var(--ts, 1));text-shadow:none;';
            s.textContent = line;
            p.appendChild(s);
        }
        if (rep.label) {
            const l = document.createElement('div');
            l.className = 'mg-sc-sub';
            l.textContent = rep.label;
            p.appendChild(l);
        }
        const row = document.createElement('div');
        row.className = 'mg-sc-row';
        if (table) p.appendChild(ranking());
        else { slots.forEach(i => row.appendChild(card(i))); p.appendChild(row); }
        if (rep.track) {
            // A race: where everyone got to, on the course itself.
            const map = createCourseMap();
            map.el.style.margin = '6px 8px 0';
            map.update(slots.map(i => ({ id: i, p: rep.track[i], color: hues[i], label: String(names[i] || `P${i + 1}`).slice(0, 10) })));
            p.appendChild(map.el);
        }
        if (margin) {
            const m = document.createElement('div');
            m.className = 'mg-sc-sub';
            m.style.cssText = 'color:var(--gold, #f5c842);font-size:calc(15px * var(--ts, 1));margin-top:4px;';
            m.textContent = margin;
            p.appendChild(m);
        }
        const b = document.createElement('button');
        b.className = 'mg-sc-btn';
        b.type = 'button';
        b.textContent = tv ? 'CONTINUE →' : 'SEE COINS →';
        p.appendChild(b);
        return p;
    };
    if (!tv) scr.append(panel('mg-sc-top'));
    scr.append(panel('mg-sc-bottom'));
    layer.appendChild(scr);

    let finished = false;
    const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(armId); clearTimeout(autoId);
        scr.remove();
        done();
    };
    // Same floor as the coins screen: the side that just won must not be able
    // to tap the numbers away before the other side has read them.
    const ARM_MS = 700, AUTO_MS = 5500;
    const btns = [...scr.querySelectorAll('.mg-sc-btn')];
    btns.forEach(b => { b.disabled = true; });
    const armId = setTimeout(() => btns.forEach(b => { b.disabled = false; }), ARM_MS);
    btns.forEach(b => b.addEventListener('pointerdown', e => { e.preventDefault(); finish(); }));
    const autoId = setTimeout(finish, AUTO_MS);
    if (register) register(() => { finished = true; clearTimeout(armId); clearTimeout(autoId); scr.remove(); });
}
