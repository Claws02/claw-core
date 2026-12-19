// ============================================================
// NET TRANSPORT — getting bytes between phones, and nothing else
// ============================================================
// The whole point of this file is that the rest of the game never imports
// Trystero. Everything above it sees five things: connect, send, onMessage,
// onPeerJoin, onPeerLeave. Swapping the strategy — or replacing WebRTC with a
// WebSocket relay if public signaling turns out to be unreliable in the field —
// is a change confined to this file.
//
// WHY PEER-TO-PEER AND NOT A SERVER (docs/MULTIPLAYER_PLAN.md §2):
//   Free permanently, with no account to hold and no deploy step bolted onto a
//   static site, and for four phones on one home WiFi it is also the fastest
//   option — the packets never leave the building. The cost is that roughly one
//   network in ten (symmetric NAT, strict corporate WiFi) cannot hole-punch
//   without a TURN relay, and TURN is not free. That is the trade, taken
//   deliberately, and this interface is the escape hatch if it proves wrong.
//
// SIGNALING is only used to introduce two phones to each other. Once the WebRTC
// connection is up, no game data touches a relay: it goes phone to phone,
// encrypted. So a flaky relay costs you a JOIN, never a match in progress.
//
// WHICH SIGNALING RELAYS: by default Trystero picks 5 of its ~47 built-in public
// Nostr relays from a hash of the app id, so an app is pinned to whichever small
// hobby relays its name happens to land on. An app can name its own list instead
// (RELEASE.nostrRelays, wss:// URLs); Trystero then uses all of them. Two phones
// meet if they share one relay, so keep an old list's relays when changing it
// until every phone has the new build.
//
// FALLBACK: Trystero's joinRoom never throws when its relays are unreachable (it
// reports through onJoinError and keeps retrying), so "try the next strategy"
// only happens if we look: after joining over Nostr we wait up to SIGNAL_WAIT_MS
// for one relay socket to open, and move to BitTorrent trackers if none does.

import { RELEASE, NET_APP_ID } from '../../AppHost.js';

// Each app signals in its own namespace, so rooms never cross between apps.
const APP_ID = NET_APP_ID;

// Strategy bundles, loaded on demand — the online path should cost an offline
// player nothing. Nostr first: WebSocket relays are steadier in practice than
// BitTorrent tracker sockets, which are what the torrent strategy needs.
const STRATEGIES = {
    nostr:   () => import('../../../vendor/trystero-nostr.min.js'),
    torrent: () => import('../../../vendor/trystero-torrent.min.js'),
    // Same browser only, no network. Never tried automatically — it is opted
    // into by `?net=local` or by the QA harness. See LoopbackStrategy.js.
    local:   () => import('./LoopbackStrategy.js'),
};
export const STRATEGY_ORDER = ['nostr', 'torrent'];

// How long a join waits for one Nostr relay socket to open before giving up on
// Nostr. Long enough for a slow phone network; resolves as soon as one opens.
export const SIGNAL_WAIT_MS = 6000;

// `?net=local` forces the loopback transport, which is how two tabs on one
// machine play each other and how qa/net.js drives four of them.
export function forcedStrategy() {
    try {
        const v = new URLSearchParams(location.search).get('net');
        return v && STRATEGIES[v] ? v : null;
    } catch (e) { return null; }
}

// Room codes people read out loud across a table. No 0/O or 1/I/L, because
// "was that a one or an ell" is the single most common way a four-letter code
// gets typed wrong.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 4;

export function makeRoomCode() {
    const buf = new Uint32Array(CODE_LENGTH);
    (globalThis.crypto || {}).getRandomValues?.(buf);
    let out = '';
    for (let i = 0; i < CODE_LENGTH; i++) {
        const n = buf[i] || Math.floor(Math.random() * 0xffffffff);
        out += CODE_ALPHABET[n % CODE_ALPHABET.length];
    }
    return out;
}

export function normaliseCode(raw) {
    return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
}

export function isValidCode(raw) {
    const c = normaliseCode(raw);
    return c.length === CODE_LENGTH && [...c].every(ch => CODE_ALPHABET.includes(ch));
}

// ── One connection ───────────────────────────────────────────────────────────

let _room      = null;
let _action    = null;   // the single game-message channel
let _selfId    = null;
let _code      = null;
let _strategy  = null;
let _mod       = null;   // the strategy module in use (for relay health)
const _peers   = new Set();

const _handlers = { message: [], join: [], leave: [], error: [] };

function _emit(kind, ...args) {
    _handlers[kind].slice().forEach(fn => {
        try { fn(...args); } catch (e) { console.error(`[net] ${kind} handler failed:`, e); }
    });
}

export function onMessage(fn)  { _handlers.message.push(fn); return () => _off('message', fn); }
export function onPeerJoin(fn) { _handlers.join.push(fn);    return () => _off('join', fn); }
export function onPeerLeave(fn){ _handlers.leave.push(fn);   return () => _off('leave', fn); }
export function onError(fn)    { _handlers.error.push(fn);   return () => _off('error', fn); }

function _off(kind, fn) {
    const i = _handlers[kind].indexOf(fn);
    if (i >= 0) _handlers[kind].splice(i, 1);
}

export function selfId()    { return _selfId; }
export function roomCode()  { return _code; }
export function strategy()  { return _strategy; }
export function peerIds()   { return [..._peers]; }
export function isOpen()    { return !!_room; }

/**
 * How signaling is doing, for the UI: which strategy, and for Nostr how many of
 * its relay sockets are open right now. `open: null` = this strategy can't say
 * (torrent, loopback). `open: 0` with a room open means new phones can't find
 * this one until a relay comes back (phones already linked keep playing).
 */
export function signal() {
    if (!_room) return { strategy: null, open: null, total: null };
    const socks = _relaySockets(_mod);
    if (!socks) return { strategy: _strategy, open: null, total: null };
    return { strategy: _strategy, open: socks.filter(_isOpenSock).length, total: socks.length };
}

function _relaySockets(mod) {
    try {
        if (!mod || typeof mod.getRelaySockets !== 'function') return null;
        return Object.values(mod.getRelaySockets() || {});
    } catch (e) { return null; }
}
const _isOpenSock = ws => !!ws && ws.readyState === 1;

// Resolves true once one relay socket is open, false after `ms` without one.
// A strategy that can't report its sockets counts as up (nothing to wait on).
function _waitForRelay(mod, ms) {
    return new Promise(resolve => {
        const t0 = Date.now();
        const check = () => {
            const socks = _relaySockets(mod);
            if (!socks || socks.some(_isOpenSock)) return resolve(true);
            if (Date.now() - t0 >= ms) return resolve(false);
            setTimeout(check, 200);
        };
        check();
    });
}

/**
 * Join (or create — they are the same operation) the room named by `code`.
 *
 * Tries each strategy in turn and keeps the first that produces a room. A
 * strategy failing here means its signaling relays are unreachable, which says
 * nothing about whether the next one's are.
 *
 * Resolves once the room object exists — NOT once anybody else has joined.
 * There is no such thing as "the room already has three people in it" to wait
 * for: peers arrive through onPeerJoin whenever they arrive.
 */
export async function connect(code, opts = {}) {
    if (_room) await disconnect();
    const roomId = normaliseCode(code);
    if (!isValidCode(roomId)) throw new Error(`bad room code: ${code}`);

    const forced = opts.strategy || forcedStrategy();
    // A TURN relay, when the release config names one, for the networks that
    // cannot hole-punch phone-to-phone. Public STUN stays first in the list.
    if (!opts.rtcConfig && RELEASE.turnServers && RELEASE.turnServers.length) {
        opts = { ...opts, rtcConfig: { iceServers: [
            { urls: ['stun:stun.l.google.com:19302', 'stun:global.stun.twilio.com:3478'] },
            ...RELEASE.turnServers,
        ] } };
    }
    const order = forced ? [forced] : STRATEGY_ORDER;
    const relays = Array.isArray(RELEASE.nostrRelays) ? RELEASE.nostrRelays.filter(u => /^wss:\/\//.test(u)) : [];
    const waitMs = opts.signalWaitMs ?? SIGNAL_WAIT_MS;
    let lastErr = null;

    for (let k = 0; k < order.length; k++) {
        const name = order[k];
        try {
            const mod = await STRATEGIES[name]();
            const room = mod.joinRoom(
                {
                    appId: APP_ID,
                    // The code doubles as the room's password, so two groups
                    // that pick the same four letters at the same moment still
                    // cannot read each other's traffic.
                    password: `hbd-${roomId}`,
                    ...(opts.rtcConfig ? { rtcConfig: opts.rtcConfig } : {}),
                    ...(name === 'nostr' && relays.length ? { relayConfig: { urls: relays } } : {}),
                },
                `${APP_ID}-${roomId}`,
                { onJoinError: e => _emit('error', e) },
            );

            // Nostr with no relay reachable: leave and try the next strategy,
            // unless this one was asked for by name or it's the last one left.
            if (!forced && k < order.length - 1 && !(await _waitForRelay(mod, waitMs))) {
                try { await room.leave(); } catch (e) { /* never opened */ }
                throw new Error(`no ${name} relay answered in ${waitMs} ms`);
            }

            _room     = room;
            _selfId   = mod.selfId;
            _code     = roomId;
            _strategy = name;
            _mod      = mod;
            _peers.clear();

            // ONE action for everything. Trystero namespaces are capped at a
            // dozen bytes and each one costs a handshake; the protocol's own
            // `t` field is a cheaper discriminator than a channel per message
            // type, and it keeps ordering intact across message kinds.
            const [send, onMsg] = _makeAction(room, 'hbd');
            _action = send;
            onMsg((data, peerId) => _emit('message', data, peerId));

            room.onPeerJoin = id => { _peers.add(id); _emit('join', id); };
            room.onPeerLeave = id => { _peers.delete(id); _emit('leave', id); };

            return { selfId: _selfId, code: roomId, strategy: name };
        } catch (e) {
            lastErr = e;
            console.warn(`[net] strategy "${name}" failed:`, e && e.message);
        }
    }
    throw lastErr || new Error('no signaling strategy could be reached');
}

// Trystero 0.25 returns an action OBJECT ({send, onMessage}); older builds
// returned a [send, onMessage, onProgress] tuple. Both shapes are handled so a
// re-vendored bundle from either era works without a hunt through this file.
function _makeAction(room, ns) {
    const a = room.makeAction(ns);
    if (Array.isArray(a)) {
        const [send, onMsg] = a;
        return [send, onMsg];
    }
    return [
        (data, target) => a.send(data, target ? { target } : undefined),
        fn => { a.onMessage = (data, ctx) => fn(data, ctx && ctx.peerId); },
    ];
}

/**
 * Send one message. `target` omitted broadcasts to every peer.
 *
 * Deliberately fire-and-forget: a rejected send is a peer that has gone, which
 * onPeerLeave is already about to tell us. Awaiting every snapshot at 20 Hz
 * would build a queue of promises nobody reads.
 */
export function send(msg, target) {
    if (!_action) return false;
    try { _action(msg, target); return true; }
    catch (e) { console.warn('[net] send failed:', e && e.message); return false; }
}

export async function disconnect() {
    const room = _room;
    _room = null; _action = null; _peers.clear();
    _code = null; _strategy = null; _mod = null;
    if (room) { try { await room.leave(); } catch (e) { /* already gone */ } }
}
