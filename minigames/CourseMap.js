// CourseMap.js — a strip map of a race course, start to finish, with a dot for
// each racer at how far along they are.
//
// A race is easier to follow, and its result easier to believe, when you can
// SEE where everyone is: "Blue is three boat lengths from the flag" reads at a
// glance where "87% – 64%" does not. Used live (Speed Boat draws one between
// the two halves of a shared phone, or along the top of one phone) and on the
// FINAL SCORE screen, where it shows where each racer stopped.
//
// Plain DOM, styled inline, so both apps that carry claw-core can use it with
// no stylesheet of their own. Names come from other phones, so they only ever
// go in as textContent.

import { chipCss } from '../engine/Ink.js';

/**
 * A new strip. Put it where it should go, then call update() with the racers.
 *   opts.finish  what stands at the finish end (default the chequered flag)
 *   opts.compact a thinner strip for in-game use
 */
export function createCourseMap(opts = {}) {
    const el = document.createElement('div');
    el.dataset.courseMap = "1";   // for QA (HBD qa/coursemap.js) to find every map on screen
    el.className = 'mg-course-map';
    const h = opts.compact ? 10 : 14;
    // Full width of whatever holds it (a flex column would otherwise shrink it
    // to its minimum), with room for a name above and below the river.
    el.style.cssText = `position:relative;box-sizing:border-box;align-self:stretch;` +
        `height:${h + 36}px;min-width:140px;pointer-events:none;`;
    const river = document.createElement('div');
    river.style.cssText = `position:absolute;left:10px;right:26px;top:18px;height:${h}px;border-radius:${h}px;` +
        'background:linear-gradient(90deg,#1e6fa8,#2f9bd6);box-shadow:0 0 0 2px rgba(255,255,255,.55),0 2px 6px rgba(0,0,0,.35);';
    const start = document.createElement('div');
    start.style.cssText = `position:absolute;left:4px;top:${18 + h / 2 - 6}px;width:4px;height:12px;background:#fff;border-radius:2px;`;
    const flag = document.createElement('div');
    flag.textContent = opts.finish || '🏁';
    flag.style.cssText = `position:absolute;right:0;top:${18 + h / 2 - 11}px;font-size:18px;line-height:22px;`;
    el.append(river, start, flag);
    const dots = new Map();
    // Names never sit on top of each other: going down the river, each name
    // goes above its dot if there is room since the last name above, else
    // below, else it is left off (the colour still says who it is).
    function _placeLabels(racers) {
        const w = river.clientWidth || 300;
        const list = racers.map((r, k) => ({ d: dots.get(r.id ?? k), p: Math.max(0, Math.min(1, Number(r.p) || 0)),
            len: String(r.label || '').length })).filter(x => x.d).sort((a, b) => a.p - b.p);
        const last = { up: -1e9, down: -1e9 };
        for (const x of list) {
            const tag = x.d.firstChild, px = x.p * w, half = (x.len * 7.6 + 16) / 2;
            const slot = px - half >= last.up ? 'up' : px - half >= last.down ? 'down' : null;
            tag.style.display = slot ? '' : 'none';
            if (!slot) continue;
            last[slot] = px + half;
            tag.style.bottom = slot === 'up' ? '100%' : '';
            tag.style.top = slot === 'down' ? '100%' : '';
            tag.style.margin = slot === 'up' ? '0 0 2px' : '2px 0 0';
        }
    }
    return {
        el,
        /** racers: [{ id, p (0..1), color, label }] — p past 1 is clamped to the flag. */
        update(racers) {
            const seen = new Set();
            (racers || []).forEach((r, k) => {
                const id = r.id ?? k;
                seen.add(id);
                let d = dots.get(id);
                if (!d) {
                    d = document.createElement('div');
                    d.style.cssText = `position:absolute;top:${h / 2}px;width:${h + 6}px;height:${h + 6}px;margin:-${(h + 6) / 2}px 0 0 -${(h + 6) / 2}px;` +
                        'border-radius:50%;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5);transition:left 120ms linear;';
                    const tag = document.createElement('span');
                    tag.style.cssText = 'position:absolute;left:50%;transform:translateX(-50%);' +
                        'font:800 12px/1.2 system-ui,sans-serif;';
                    d.appendChild(tag);
                    river.appendChild(d);
                    dots.set(id, d);
                }
                const p = Math.max(0, Math.min(1, Number(r.p) || 0));
                d.style.left = `${(p * 100).toFixed(2)}%`;
                // The name is a block of the racer's own colour, like their name everywhere else.
                if (d.dataset.c !== (r.color || '#fff')) { d.dataset.c = d.style.background = r.color || '#fff'; d.firstChild.style.cssText += chipCss(r.color || '#ffffff').replace('display:inline-block;', ''); }
                d.style.zIndex = String(10 + Math.round(p * 100));
                d.firstChild.textContent = r.label || '';
            });
            for (const [id, d] of dots) if (!seen.has(id)) { d.remove(); dots.delete(id); }
            _placeLabels(racers || []);
        },
    };
}
