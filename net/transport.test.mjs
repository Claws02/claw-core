// NetTransport: signaling relay list and the fallback to the next strategy.
// Run: node net/transport.test.mjs  (no browser, no network: the Trystero
// bundles and AppHost are replaced by stubs in a scratch copy of the tree).
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'nettransport-'));
mkdirSync(join(root, 'src/claw-core/net'), { recursive: true });
mkdirSync(join(root, 'vendor'), { recursive: true });
copyFileSync(join(here, 'NetTransport.js'), join(root, 'src/claw-core/net/NetTransport.js'));
writeFileSync(join(root, 'src/AppHost.js'),
    'export const NET_APP_ID = "test-app"; export const RELEASE = globalThis.__RELEASE;\n');
// A strategy stub: joinRoom records its config; relay sockets come from a
// test-controlled list of readyStates.
const stub = name => `
const S = globalThis.__stub;
export const selfId = '${name}-self';
export function joinRoom(config, roomId) {
    S.joins.push({ name: '${name}', config, roomId });
    const room = { makeAction: () => ({ send() {}, onMessage: null }), leave: async () => { S.left.push('${name}'); } };
    return room;
}
${name === 'nostr' ? 'export function getRelaySockets() { return Object.fromEntries(S.sockets.map((r, i) => ["wss://r" + i, { readyState: typeof r === "function" ? r() : r }])); }' : ''}
`;
writeFileSync(join(root, 'vendor/trystero-nostr.min.js'), stub('nostr'));
writeFileSync(join(root, 'vendor/trystero-torrent.min.js'), stub('torrent'));

globalThis.location = { search: '' };
globalThis.__RELEASE = { nostrRelays: ['wss://a.example', 'https://not-a-relay', 'wss://b.example'] };
const S = globalThis.__stub = { joins: [], left: [], sockets: [] };
const T = await import(pathToFileURL(join(root, 'src/claw-core/net/NetTransport.js')).href);

let pass = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); pass++; console.log('  ok', msg); };
const reset = sockets => { S.joins = []; S.left = []; S.sockets = sockets; };

// 1. A relay is open: Nostr is kept, and the app's wss:// list is passed through.
reset([3, 1, 0]);
let r = await T.connect('ABCD', { signalWaitMs: 300 });
ok(r.strategy === 'nostr', 'one open relay keeps Nostr');
ok(S.joins.length === 1, 'no second strategy tried');
ok(JSON.stringify(S.joins[0].config.relayConfig) === JSON.stringify({ urls: ['wss://a.example', 'wss://b.example'] }), 'relayConfig.urls = the wss:// entries of RELEASE.nostrRelays');
let sig = T.signal();
ok(sig.strategy === 'nostr' && sig.open === 1 && sig.total === 3, 'signal() counts open relay sockets');
await T.disconnect();
ok(T.signal().strategy === null, 'signal() is empty after disconnect');

// 2. No relay opens: leave Nostr, join over torrent (no relayConfig there).
reset([0, 3, 0]);
const t0 = Date.now();
r = await T.connect('ABCD', { signalWaitMs: 400 });
ok(r.strategy === 'torrent', 'no open relay falls back to torrent');
ok(Date.now() - t0 >= 380, 'it waited for the relays first');
ok(S.left.includes('nostr'), 'the Nostr room was left');
ok(!('relayConfig' in S.joins[1].config), 'torrent gets no relayConfig');
ok(T.signal().open === null, 'torrent reports no relay count');
await T.disconnect();

// 3. A relay that opens during the wait keeps Nostr, without waiting it out.
let n = 0;
reset([() => (++n > 3 ? 1 : 0)]);
const t1 = Date.now();
r = await T.connect('ABCD', { signalWaitMs: 3000 });
ok(r.strategy === 'nostr' && Date.now() - t1 < 2000, 'a relay opening mid-wait keeps Nostr early');
await T.disconnect();

// 4. Strategy asked for by name: no fallback even with every relay down.
reset([0, 0]);
r = await T.connect('ABCD', { strategy: 'nostr', signalWaitMs: 200 });
ok(r.strategy === 'nostr' && S.joins.length === 1, 'a forced strategy never falls back');
await T.disconnect();

// 5. No list in RELEASE: Trystero picks its own relays, as before.
globalThis.__RELEASE.nostrRelays = undefined;
reset([1]);
r = await T.connect('ABCD', { signalWaitMs: 200 });
ok(!('relayConfig' in S.joins[0].config), 'no RELEASE.nostrRelays = no relayConfig (unchanged behaviour)');
await T.disconnect();

console.log(`transport.test: ${pass} passed`);
