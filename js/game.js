/* hiu.sh game data layer, written for this project.
   There are no text messages: a HiU carries only game data between players, over Nostr
   (see js/nostr.js). Each HiU is stamped with the latest Solana, Ethereum and Bitcoin blocks.

   Points: once you send, points count on your side, one for every Solana slot until
   the next Ethereum block, then one for every Ethereum block until the next Bitcoin block, then one
   for every Bitcoin block, up to 150. When the next player responds, whoever that is, the points are
   credited to your score and the counting moves to them. Scores keep adding up for the whole
   exchange. It ends when 150 Bitcoin blocks pass with no response.

   Every phone works the points out for itself from the block stamps, the same way:
     - still on the same Ethereum block: Solana slots between the two stamps, at most 120
     - Ethereum moved: Solana part = 5 a second (one slot every 200 ms, Solana's slot time since
       October 9, 2026; it was 400 ms before) from the send until that Ethereum block ended
       (Ethereum blocks come every 12 seconds), at most 120, plus Ethereum blocks since the stamp
     - Bitcoin moved: Ethereum blocks until the first new Bitcoin block (from its time),
       plus one for each Bitcoin block since the stamp, at most 150

   Freshness check: a HiU must cite an Ethereum block no more than one block older than the newest
   this phone knew of when it arrived (or, for one that waited on the relays, the block at the time
   it was written). Anything staler is thrown away.

   Block stamps come from public sources with no account: mempool.space (Bitcoin),
   ethereum-rpc.publicnode.com (Ethereum) and api.mainnet-beta.solana.com (Solana). */
import * as N from './nostr.js';
import * as W from './work.js';
import * as C from './checkpoint.js';
import encodeQR from '@paulmillr/qr';
import decodeQR from '@paulmillr/qr/decode.js';

const $ = id => document.getElementById(id);
const GAMES_KEY = 'hiush.games.v1', SEEN_KEY = 'hiush.seen.v1';
let SINCE = 0; try { SINCE = +localStorage.getItem('hiush.since') || 0; } catch (e) {} // HiUs from before the v0.0.7 fresh start are ignored
const EXPIRY_S = 30 * 3600;          // every HiU leaves the relays after 30 hours at most
// Solana's slot time is 200 ms since October 9, 2026 (epoch 1053, solana.com/upgrades/reduced-slot-times);
// it was 400 ms before. v0.0.39: the count follows it, so the Solana phase gives a point per real slot.
const END_BLOCKS = 150, SLOT_MS = 200, SOL_PER_S = 1000 / SLOT_MS, SOL_CAP = 120, ETH_S = 12, SLACK = 1;
const grid = window.HIUSH_GRID;

// ---------- block stamps ----------
const tips = { sol: null, eth: null, btc: null }, tipAt = { sol: 0, eth: 0, btc: 0 };
// A cache of the latest blocks: kept in this browser, refreshed when the app opens (and comes back
// to the front), every few seconds while it's open, and whenever a HiU is made.
const TIPS_KEY = 'hiush.tips.v1';
try { const t = JSON.parse(localStorage.getItem(TIPS_KEY) || 'null'); if (t) for (const k of ['sol', 'eth', 'btc']) if (t[k]) { tips[k] = t[k].v; tipAt[k] = t[k].at; } } catch (e) {}
const saveTips = () => { try { localStorage.setItem(TIPS_KEY, JSON.stringify(Object.fromEntries(['sol', 'eth', 'btc'].filter(k => tips[k]).map(k => [k, { v: tips[k], at: tipAt[k] }])))); } catch (e) {} };
const refreshTips = () => { poll('sol', getSol); poll('eth', getEth); poll('btc', getBtc); };
// Every request gives up after 6 seconds, so a connection that hangs on a phone can't stall the
// block reads for good (it did: the Bitcoin read waited forever and every press said "waiting for Bitcoin").
function fetchT(url, opts = {}, ms = 6000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  return fetch(url, { ...opts, signal: c.signal, cache: 'no-store' }).finally(() => clearTimeout(t));
}
async function post(url, method, params) {
  const r = await fetchT(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
}
// Each chain is asked of all its sources at once; the first good answer wins.
async function getSol() {
  return Promise.any(['https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com'].map(async u => {
    const r = await post(u, 'getLatestBlockhash', [{ commitment: 'confirmed' }]); return { slot: r.context.slot, hash: r.value.blockhash };
  }));
}
async function getEth() {
  return Promise.any(['https://ethereum-rpc.publicnode.com', 'https://eth.llamarpc.com'].map(async u => {
    const b = await post(u, 'eth_getBlockByNumber', ['latest', false]); return { n: parseInt(b.number, 16), hash: b.hash, ts: parseInt(b.timestamp, 16) };
  }));
}
// Bitcoin from mempool.space, or from blockstream.info if that one doesn't answer (same API).
const BTC_APIS = ['https://mempool.space/api', 'https://blockstream.info/api'];
async function getBtc() {
  return Promise.any(BTC_APIS.map(async u => {
    const r = await fetchT(u + '/blocks'); if (!r.ok) throw new Error(r.status);
    const b = (await r.json())[0]; if (!b || !b.height) throw new Error('empty');
    return { h: b.height, hash: b.id, ts: b.timestamp };
  }));
}
const btcTimes = new Map(); // height -> time, for the first Bitcoin block after a stamp
async function btcTime(h) {
  if (btcTimes.has(h)) return btcTimes.get(h);
  for (const u of BTC_APIS) {
    try {
      const list = await (await fetchT(u + '/blocks/' + h)).json();
      const b = list.find(x => x.height === h);
      if (b) { btcTimes.set(h, b.timestamp); return b.timestamp; }
    } catch (e) {}
  }
  return null;
}
let polling = 0;
async function poll(name, fn) {
  try {
    const v = await fn(); const old = tips[name]; tips[name] = v; tipAt[name] = Date.now(); saveTips();
    if (name === 'eth' && !old) waiting.splice(0).forEach(receive);
    if (!old || JSON.stringify(old) !== JSON.stringify(v)) paint();
  }
  catch (e) { /* try again next round */ }
}
function startPolling() {
  if (polling) return; polling = 1;
  // until a chain's first block has loaded, ask again every 3 seconds
  const loop = (name, fn, ms) => { const go = async () => { if (!document.hidden) await poll(name, fn); setTimeout(go, tips[name] ? ms : 3000); }; go(); };
  loop('sol', getSol, 2000); loop('eth', getEth, 4000); loop('btc', getBtc, 30000);
  // coming back to the app: read all three straight away, as the reads pause while it's hidden
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshTips(); });
}
// For the counter on your hexagon between block reads: Solana and Ethereum keep a
// steady pace, so they are counted by time (a slot every 200 ms, a block every 12 s) and put right
// whenever the real blocks are read. Bitcoin is only counted when a real block is seen.
function liveStamp() {
  const s = stamp(); if (!s) return null;
  const ms = Date.now(), now = Math.floor(ms / 1000);
  const sol = s.sol && { ...s.sol, slot: s.sol.slot + Math.max(0, Math.floor((ms - tipAt.sol) / SLOT_MS)) };
  // v0.0.32: Ethereum is no longer counted ahead by time. A reply carries the real latest Ethereum
  // block from the cache, so counting a block the cache hadn't seen yet made the screen show one
  // more point than the reply then gave. The screen now counts
  // only blocks the cache has seen, the same as the points a reply sent now would give.
  return { sol, eth: s.eth, btc: s.btc, at: ms / 1000 };
}
const shown = new Map(); // game -> highest count shown for the current send, so it never runs backwards
function liveCount(g) {
  const s = liveStamp(); if (!s || !g.anchor) return 0;
  const k = g.id + ':' + g.anchor.at + ':' + g.turn, v = Math.max(points(g.anchor, s), (shown.get(k) || 0));
  shown.set(k, v); return v;
}
// A HiU carries the latest Solana, Ethereum and Bitcoin blocks from the cache, together
// placing it in time to under a second, and a press never waits. A chain never read is left empty.
const nowAt = () => Math.round(Date.now()) / 1000; // to the millisecond: whole seconds lost up to 5 Solana points (v0.0.33)
const stamp = () => (tips.sol || tips.eth || tips.btc) ? { sol: tips.sol || null, eth: tips.eth || null, btc: tips.btc || null, at: nowAt() } : null;

// ---------- points ----------
function points(a, b) { // a: the stamp when the clock started, b: the stamp now or of the response
  // The Solana part is counted by time, one slot every 200 ms from the send (Solana and
  // Ethereum keep a steady pace, so time can stand in for them). Counting real slot numbers made the
  // counter race ahead when the cached slot was a few seconds old, then sit still for minutes.
  const solFor = t => Math.min(SOL_CAP, Math.max(0, Math.floor((t - a.at) * SOL_PER_S)));
  if (!a.eth || !b.eth) return solFor(b.at); // a chain that wasn't known yet counts nothing
  // The Ethereum block a stamp cites can be some seconds old; blocks that came between it and the
  // send are skipped, so the Solana part always runs from the send until the next Ethereum block.
  const missed = Math.max(0, Math.floor((a.at - a.eth.ts) / ETH_S));
  const e0 = a.eth.n + missed, e0ts = a.eth.ts + missed * ETH_S;
  const p1 = solFor(e0ts + ETH_S); // Solana slots until that next Ethereum block
  if (b.eth.n <= e0) return Math.min(p1, solFor(b.at));
  // v0.0.34: block counts can't run ahead of the time that passed, so a stamp made from an old block
  // cache (a phone that just woke) can't add points it didn't wait for: at most one Ethereum block
  // per 12 seconds and one Bitcoin block per minute since the send. Both phones work this out the same.
  const ethMax = Math.max(0, Math.ceil((b.at - e0ts) / ETH_S));
  const ethN = Math.min(b.eth.n - e0, ethMax);
  if (!a.btc || !b.btc || b.btc.h <= a.btc.h) return p1 + ethN;
  const first = btcTimes.get(a.btc.h + 1) ?? (a.btc.ts + 600);
  if (!btcTimes.has(a.btc.h + 1)) btcTime(a.btc.h + 1).then(t => t && paint());
  const p2 = Math.min(ethN, Math.max(0, Math.floor((first - e0ts) / ETH_S)));
  const btcN = Math.min(b.btc.h - a.btc.h, Math.max(1, Math.ceil((b.at - a.at) / 60)));
  return p1 + p2 + Math.min(END_BLOCKS, btcN);
}
// Which part of the count a send is in: 'sol' until the first Ethereum block after it, then 'eth',
// then 'btc' once a Bitcoin block has come. Matches points() above.
function phaseOf(a, b) {
  if (!a.eth || !b.eth) return 'sol';
  const e0 = a.eth.n + Math.max(0, Math.floor((a.at - a.eth.ts) / ETH_S));
  if (b.eth.n <= e0) return 'sol';
  return (a.btc && b.btc && b.btc.h > a.btc.h) ? 'btc' : 'eth';
}
const ended = g => !!(g.anchor && g.anchor.btc && tips.btc && tips.btc.h - g.anchor.btc.h >= END_BLOCKS);

// ---------- games ----------
let games = {}, seen = [];
try { games = JSON.parse(localStorage.getItem(GAMES_KEY) || '{}'); seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch (e) {}
// v0.0.30 fresh start: once on every phone, all points, games and their histories
// are cleared, and presses sent before this moment are ignored, so from now on every point can be
// verified. Your key, the people on your grid, your Work level and Alerts stay.
try {
  if (!localStorage.getItem('hiush.fresh.v30')) {
    games = {}; seen = [];
    SINCE = Math.floor(Date.now() / 1000);
    localStorage.setItem('hiush.since', String(SINCE));
    localStorage.setItem('hiush.fresh.v30', '1');
    localStorage.setItem(GAMES_KEY, '{}'); localStorage.setItem(SEEN_KEY, '[]');
  }
} catch (e) {}
const saveGames = () => { try { localStorage.setItem(GAMES_KEY, JSON.stringify(games)); localStorage.setItem(SEEN_KEY, JSON.stringify(seen.slice(-500))); } catch (e) {} };
const groupId = members => N.shortId([...members].sort().join(',')); // the same on every member's phone
function gameFor(members) {
  const ms = [...new Set(members)].sort(), id = groupId(ms);
  return games[id] || (games[id] = { id, members: ms, turn: 0, holder: null, anchor: null, scores: {} });
}
const personOf = pub => grid.people.find(p => p.pub === pub);
const nameOf = pub => pub === me.pub ? LANG('You') : (personOf(pub) ? grid.nameOf(personOf(pub)) : N.npub(pub).slice(0, 12) + '…');

let me = null, relays = null, relayCount = [0, N.RELAYS.length], dropped = 0, current = null, unseen = 0;

// ---------- proof of work and the public record (v0.0.26) ----------
// Each press does a fixed amount of work (js/work.js): its ID must start with "hiu", plus the extra
// level the receiver asks for. The public record links to the last press this phone heard on the
// network, from any game, and is signed by a one-time key. The private part (who it's for, which
// press it answers) stays sealed; the record only carries a hash of it.
let lastHeard = '', lastHeardAt = 0, perSec = 0;
// v0.0.35: the search got about 4 times faster (it runs in a worker now), so every press does 4 times
// as many tries as before (level 2), keeping the basic work at about a second on a current phone.
// v0.0.37: the memory step adds about a quarter of a second, so the search goes down to level 1.5
// (2.8 times the basic tries) and the two together stay at about a second.
const MIN_LVL = 1.5;
let myLevel = 0; try { myLevel = +localStorage.getItem('hiush.level') || 0; } catch (e) {}
let levels = {}; try { levels = JSON.parse(localStorage.getItem('hiush.levels') || '{}'); } catch (e) {}
const saveLevels = () => { try { localStorage.setItem('hiush.levels', JSON.stringify(levels)); localStorage.setItem('hiush.level', String(myLevel)); } catch (e) {} };
function hearId(id, at) { if (id && at >= lastHeardAt) { lastHeard = id; lastHeardAt = at; } }
function heard(ev) { // a public press record from anyone, used as "the last press heard"
  if (ev.kind !== N.PRESS_KIND || !N.verify(ev)) return;
  if (lookFor.has(ev.id)) foundOnRelays.add(ev.id);
  let r; try { r = JSON.parse(ev.content); } catch (e) { return; }
  const c = W.check(r); if (c.ok) { hearId(c.id, ev.created_at); if (r.sol && Number.isSafeInteger(r.sol.slot)) heardSlots.set(c.id, r.sol.slot); }
}
// ---------- Checkpoints and OpenTimestamps (v0.0.36) ----------
// The presses heard on the network (ID -> Solana block) and the checkpoints heard (window -> list),
// so this app can post a checkpoint when nobody else has (js/checkpoint.js) and check yours.
const heardSlots = new Map(), ckpts = new Map(); let newestCk = null;
function heardCheckpoint(ev) {
  if (ev.kind !== N.CHECK_KIND || !N.verify(ev)) return;
  let c; try { c = JSON.parse(ev.content); } catch (e) { return; }
  if (!C.check(c).ok) return;
  const list = ckpts.get(c.w) || []; if (list.some(x => x.ev === ev.id)) return;
  list.push({ ev: ev.id, c }); ckpts.set(c.w, list);
  if (!newestCk || c.w > newestCk.w) newestCk = c;
}
const volunteer = C.volunteer({
  slot: () => { const s = liveStamp(); return s && s.sol ? s.sol.slot : 0; },
  sol: () => tips.sol,
  pressesIn: w => [...heardSlots].filter(([, slot]) => C.windowOf(slot) === w).map(([id]) => id),
  known: w => ckpts.has(w),
  prev: () => newestCk ? newestCk.root : '',
  publish: c => { const ev = N.checkpointEvent(c, Math.floor(Date.now() / 1000) + 7 * 86400); relays.publish(ev); heardCheckpoint(ev); },
});
const freshSol = async () => { try { await poll('sol', getSol); } catch (e) {} };

let pressing = 0; // presses still being made: a refresh now would lose them
window.HIUSH_PRESSING = () => pressing > 0;
async function sendHiu(g, onProgress) { pressing++; try { return await makeHiu(g, onProgress); } finally { pressing--; } }
async function makeHiu(g, onProgress) {
  if (ended(g)) { g.holder = null; g.anchor = null; }
  // The throttle: a reply has to cite a newer Solana block than the press it answers.
  if (g.anchor && g.anchor.sol && g.holder !== me.pub) {
    for (let i = 0; i < 16 && !(tips.sol && tips.sol.slot > g.anchor.sol.slot); i++) { await freshSol(); if (!(tips.sol && tips.sol.slot > g.anchor.sol.slot)) await new Promise(r => setTimeout(r, SLOT_MS)); }
    if (!(tips.sol && tips.sol.slot > g.anchor.sol.slot)) return LANG('Waiting for a new Solana block. Try again in a moment.');
  }
  // A block cache older than 20 seconds (the phone just woke, say) is read again first, waiting at
  // most 3 seconds, so a press carries current blocks (v0.0.34).
  if (['sol', 'eth'].some(k => Date.now() - tipAt[k] > 20000)) await Promise.race([Promise.all([poll('sol', getSol), poll('eth', getEth), poll('btc', getBtc)]), new Promise(r => setTimeout(r, 3000))]);
  let s = stamp() || { sol: null, eth: null, btc: null, at: nowAt() };
  const to = g.members.filter(x => x !== me.pub);
  const salt = N.hex(crypto.getRandomValues(new Uint8Array(16))), ans = g.lastId || '', turn = g.turn + 1;
  const lvl = Math.max(MIN_LVL, ...to.map(x => +levels[x] || 0));
  let rec = { v: 2, c: W.commit(JSON.stringify({ salt, group: g.id, turn, ans })), prev: lastHeard, lvl,
    sol: s.sol && { slot: s.sol.slot, hash: s.sol.hash }, eth: s.eth && { n: s.eth.n, hash: s.eth.hash }, btc: s.btc && { h: s.btc.h, hash: s.btc.hash } };
  rec = await W.mine(rec, onProgress);
  // The time is taken again once the work is done, just before sending (it isn't part of the hashed
  // record), so the second of work isn't counted against the other side's points (v0.0.33).
  s = { ...s, at: nowAt() };
  if (g.holder === me.pub && !ended(g) && g.last) return LANG('Already waiting for them.'); // something else moved while working
  let credit = null;
  if (g.holder && g.holder !== me.pub) {
    const pts = points(g.anchor, s);
    g.scores[g.holder] = (g.scores[g.holder] || 0) + pts;
    credit = { to: g.holder, points: pts };
  }
  lastCredit = credit;
  g.turn = turn; g.holder = me.pub; g.anchor = s; g.lastId = rec.id;
  hearId(rec.id, Math.floor(Date.now() / 1000));
  const pub = N.pressEvent(rec, Math.floor(Date.now() / 1000) + EXPIRY_S);
  relays.publish(pub); // the public record, for the explorer
  addMove(g, { from: me.pub, rec, open: { salt, ans }, turn, stamp: s, ev: pub.id });
  const data = { app: 'hiu.sh', v: 2, type: 'hiu', group: g.members, turn: g.turn, stamp: s, credit, rec, open: { salt, ans }, lvlReq: myLevel, ev: pub.id };
  const exp = Math.floor(Date.now() / 1000) + EXPIRY_S;
  const track = { to, took: new Set(), refused: new Map(), t0: Date.now(), credit };
  g.last = []; // kept so the move can be sent again until the other side answers (see resendMoves)
  for (const to of track.to) { const w = N.wrap(data, me.priv, to, exp); g.last.push(w); const id = relays.publish(w); outbox.set(id, track); }
  lastSend = track;
  saveGames(); paint();
  return '';
}
// What the relays said about each HiU sent, so the phone can tell you whether it got out.
const outbox = new Map(); let lastSend = null, lastCredit = null;
const flash = new Map(); // pub -> {text, until}: a short note on a person's button, above the name ("gave 5", "got 22")
const note = (p, text, ms = 3000) => { if (p && p.pub) flash.set(p.pub, { text, until: Date.now() + ms }); };
function onOk(id, url, ok, msg) {
  const t = outbox.get(id); if (!t) return;
  if (ok) t.took.add(url); else t.refused.set(url, msg);
  if (t === lastSend) showSent(t);
}
function showSent(t) {
  const who = t.to.map(nameOf).join(', ');
  const n = new Set([...t.took].map(u => u)).size;
  if (n) { toastHide(); return; } // it got out: "gave N" is already on their button
  // a refusal from one relay is normal while others still answer; the 8-second check below speaks up if none took it
}
let toastTimer = 0;
function toast(text, ms = 3500) {
  const el = $('toast'); if (!el) return;
  el.textContent = text; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
function toastHide() { const el = $('toast'); if (el) el.classList.remove('show'); clearTimeout(toastTimer); }
const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} };

// ---------- the hexagon is the move ----------
// Tap a person's hexagon to send them a HiU: it sinks in, lights up and your points start counting
// on it. You can't press it again or switch it off. When they press theirs back, yours pops out and
// goes dark, and the points it counted are added to your score.
let sending = null; // the person a HiU is being sent to, while the fresh blocks load
async function tapPerson(p) {
  if (!me || !relays) return;
  const g = gameFor([me.pub, p.pub]);
  // A game saved before v0.0.21 has no copy of your last move to send again, so if it got lost the
  // two phones could both wait forever. There, pressing again is allowed; the newest press wins.
  if (g.holder === me.pub && !ended(g) && g.last) { buzz(6); note(p, LANG('waiting'), 1500); return; }
  if (sending) return;
  sending = p.pub; grid.setOn(p, true, true); buzz(12);
  // the proof of work runs now; the button fills a sixth at a time, like six petals
  const extra = (+levels[p.pub] || 0) - MIN_LVL; // more work that they asked for with their Work button
  if (extra >= 0.5) grid.setNote(p, LANG('work x{n}', { n: num(+Math.pow(2, extra).toFixed(1)) }));
  let err;
  try { err = await sendHiu(g, f => grid.setProgress(p, f)); } catch (e) { err = LANG('Could not send: {why}', { why: e.message }); }
  grid.setProgress(p, null); grid.setNote(p, null); sending = null;
  refreshTips(); // a HiU was made: refresh the cache
  if (err) { grid.setOn(p, !!(g.holder === me.pub && !ended(g)), true); buzz(6); toast(err); return; }
  current = g.id;
  flash.delete(p.pub); // a note like "tap to start" is done once you press
  if (lastCredit) note(p, LANG('gave {n}', { n: num(lastCredit.points) })); // shown on their button
  setTimeout(() => {
    if (!lastSend || lastSend.took.size || Date.now() - lastSend.t0 <= 7000) return;
    const more = { n: num(relayCount[0]), all: num(relayCount[1]) };
    toast(lastSend.refused.size ? LANG('No relay has taken it yet ({why}). It keeps trying; relays {n} of {all} connected.', { ...more, why: [...lastSend.refused.values()][0].slice(0, 60) })
      : LANG('No relay has taken it yet. It keeps trying; relays {n} of {all} connected.', more), 6000);
  }, 8000);
}
grid.onTap = tapPerson;
function syncHexes() {
  for (const p of grid.people) {
    if (!p.pub || p.pub === sending) continue;
    const g = games[groupId([me.pub, p.pub])];
    const on = !!(g && g.holder === me.pub && !ended(g));
    if (p.on !== on) grid.setOn(p, on, true);
    grid.setWaiting(p, !!(g && g.holder === p.pub && !ended(g))); // their points are counting
    const mine = g ? g.scores[me.pub] || 0 : 0;
    const live = on && g.anchor && stamp() ? liveCount(g) : null;
    const f = flash.get(p.pub);
    if (f && f.until < Date.now()) flash.delete(p.pub);
    grid.setNote(p, f && f.until >= Date.now() ? f.text : null); // "gave 21" on its own line above the name for 3 s; the points stay
    if (live !== null || on) grid.setCounter(p, live || 0); // the rolling number drums
    else grid.setCounter(p, null);
    grid.setLabel(p, g ? LANG('{n} pts', { n: num(mine) }) : ''); // your total with them, always shown (under the counter while it runs)
    // the 12-second clock sweep while Ethereum blocks are counted, started at the latest block
    const ls = on && g && g.anchor ? liveStamp() : null;
    if (ls && phaseOf(g.anchor, ls) === 'eth') grid.setSweep(p, ls.eth.ts * 1000, ETH_S * 1000); else grid.setSweep(p, null);
  }
}

// While it's your move that is waiting, send it again every 30 s and whenever the phone wakes, in case
// it never got out (relays drop repeats they already have, and the other phone ignores ones it has seen).
function resendMoves() {
  if (!me || !relays) return;
  for (const g of Object.values(games)) if (g.holder === me.pub && !ended(g) && Array.isArray(g.last)) g.last.forEach(w => relays.publish(w));
}
// Reset (bottom bar) clears who is waiting in every game, so no game can stay stuck; scores stay.
window.HIUSH_RESET_GAMES = () => { for (const g of Object.values(games)) { g.holder = null; g.anchor = null; g.last = null; if (g.moves) { const mv = { reset: true, at: nowAt(), turn: g.turn }; g.moves.push(mv); mirror({ group: g.members, mv }); } } flash.clear(); saveGames(); paint(); };
let hiddenAt = 0;
function wakeUp() { // the phone came back: reconnect to the relays (asks them again for missed moves) and resend
  if (!relays) return;
  relays.wake(); refreshTips(); setTimeout(resendMoves, 1500);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = Date.now(); else if (Date.now() - hiddenAt > 3000) wakeUp(); });
window.addEventListener('online', () => wakeUp());
window.addEventListener('pageshow', e => { if (e.persisted) wakeUp(); });
// ---------- two doors ----------
// The same player can play at hiu.sh and inside another page (js/doors.js), and each keeps its own
// copy of the games. So each move, sent or received, and each person added also goes to the player's
// own address, sealed like any other HiU, and the other place puts it in its history. Whose turn it is
// and the points are then worked out from that history, so both places come to the same answer.
// Only players who opened a second place send these.
const MIRROR_S = 14 * 86400; // how long the relays keep them: a place not opened for longer needs the button again
const twoDoors = () => { try { return localStorage.getItem('hiush.doors') === '1'; } catch (e) { return false; } };
function mirror(what) {
  if (!twoDoors() || !relays) return;
  relays.publish(N.wrap({ app: 'hiu.sh', v: 2, type: 'mine', ...what }, me.priv, me.pub, Math.floor(Date.now() / 1000) + MIRROR_S));
}
const OPEN_KEY = 'hiush.open';
const opened = (() => { try { return +localStorage.getItem(OPEN_KEY) || 0; } catch (e) { return 0; } })();
const markOpen = () => { if (twoDoors() && relayCount[0]) try { localStorage.setItem(OPEN_KEY, String(Math.floor(Date.now() / 1000))); } catch (e) {} };
// ask the relays from an hour before this place was last open, at most 14 days back
function lastOpen() { const t = Math.floor(Date.now() / 1000); return twoDoors() && opened ? Math.max(opened - 3600, t - MIRROR_S) : t; }
function fromMyself(w) { // true if it was a copy from the player's other place
  if (!twoDoors()) return false;
  let m; try { m = N.unwrap(w, me.priv); } catch (e) { return false; }
  const d = m.data;
  if (m.from !== me.pub || !d || d.app !== 'hiu.sh' || d.type !== 'mine') return false;
  seen.push(w.id);
  if (d.person && N.validPub(d.person.pub) && d.person.pub !== me.pub) grid.addPerson(d.person.pub, String(d.person.name || 'friend').slice(0, 12));
  if (d.mv && Array.isArray(d.group) && d.group.includes(me.pub) && d.group.every(N.validPub)) takeMove(d.group, d.mv);
  saveGames(); paint();
  return true;
}
// A place that closed right after a move may not have got its copy out, so the last two are sent again on opening.
function mirrorLast() {
  const since = Date.now() / 1000 - 2 * 86400;
  for (const g of Object.values(games)) for (const mv of (g.moves || []).slice(-2)) if (((mv.stamp && mv.stamp.at) || mv.at || 0) > since) mirror({ group: g.members, mv });
}
const orderOf = m => [m.turn | 0, m.reset ? 1 : 0, m.reset ? m.at || 0 : (m.stamp && m.stamp.at) || 0];
const after = (a, b) => { const x = orderOf(a), y = orderOf(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return true; };
function takeMove(members, mv) {
  const g = gameFor(members), moves = g.moves || (g.moves = []);
  if (mv.reset) { if (moves.some(x => x.reset && x.at === mv.at)) return; }
  else {
    if (!mv.rec || !mv.stamp || !g.members.includes(mv.from) || !W.check(mv.rec).ok) return;
    if (moves.some(x => x.rec && x.rec.id === mv.rec.id)) return; // this place has it already
    for (const pub of g.members) if (pub !== me.pub && !personOf(pub)) grid.addPerson(pub, 'new ' + N.npub(pub).slice(5, 9));
  }
  let i = moves.length; while (i && !after(mv, moves[i - 1])) i--; // moves can arrive in any order
  moves.splice(i, 0, mv); if (moves.length > 400) moves.splice(0, moves.length - 400);
  g.scores = creditsOf(g);
  if (i !== moves.length - 1) return; // an older move: the turn stays as it is
  if (mv.reset) { g.holder = null; g.anchor = null; g.last = null; return; }
  g.holder = mv.from; g.anchor = mv.stamp; g.turn = Math.max(g.turn, mv.turn | 0); g.lastId = mv.rec.id;
  g.last = mv.from === me.pub ? [] : null; // the place that sent it sends it again if it has to
}
const waiting = [];
function receive(w) {
  if (seen.includes(w.id) || !me || fromMyself(w)) return;
  if (!tips.eth) { if (!waiting.some(x => x.id === w.id)) { let ours = false; try { const m0 = N.unwrap(w, me.priv); ours = !!(m0.data && m0.data.app === 'hiu.sh'); } catch (e) {} if (!ours) return; waiting.push(w); toast(LANG('A HiU arrived. Checking it as soon as the latest Ethereum block loads.')); } return; } // check freshness once blocks are known
  let m;
  try { m = N.unwrap(w, me.priv); } catch (e) { return; }
  seen.push(w.id);
  const now = Math.floor(Date.now() / 1000), d = m.data;
  relays.publish(N.deletion(w.id, me.priv)); // delivered: the relays can let it go
  if (!d || d.app !== 'hiu.sh' || d.type !== 'hiu' || !Array.isArray(d.group) || !d.stamp) { saveGames(); return; }
  if (m.expires && m.expires < now) { saveGames(); return; }
  if (m.at < SINCE) { saveGames(); return; }
  if (!d.group.includes(m.from) || !d.group.includes(me.pub) || !d.group.every(N.validPub)) { saveGames(); return; }
  // freshness check
  const ref = now - m.at < 60 ? tips.eth.n : tips.eth.n - Math.floor((now - m.at) / ETH_S);
  // A stale stamp (an old block cache after the phone slept) no longer throws the move away, since
  // that left both phones waiting on each other. The move still counts, but its points clock starts
  // from this phone's own latest blocks, so an old stamp can't add points.
  // v0.0.34: a stale stamp is no longer swapped for this phone's own blocks. That swap made the
  // press fail its record check and get dropped here while the sender counted it, so the two phones
  // disagreed about the game and its points. Old stamps now go through as sent; points() can't let
  // them add points nobody waited for.
  if (d.stamp.eth && d.stamp.eth.n < ref - SLACK) dropped++;
  for (const pub of d.group) if (pub !== me.pub && !personOf(pub)) grid.addPerson(pub, 'new ' + N.npub(pub).slice(5, 9));
  // v0.0.26: the press must carry its public record with valid proof of work, and the sealed opening
  // must match the record's commitment and block stamps. Since the v0.0.30 fresh start, a press
  // without a record (from an older version) is ignored, so every point can be verified.
  if (!d.rec) { dropped++; saveGames(); return; }
  let worked = false;
  if (d.rec) {
    const c = W.check(d.rec), o = d.open || {};
    const same = (x, y, k) => (!x && !y) || (x && y && x[k] === y[k] && x.hash === y.hash);
    const opened = W.commit(JSON.stringify({ salt: o.salt, group: groupId(d.group), turn: d.turn, ans: o.ans || '' })) === d.rec.c;
    if (!c.ok || !opened || !same(d.rec.sol, d.stamp.sol, 'slot') || !same(d.rec.eth, d.stamp.eth, 'n') || !same(d.rec.btc, d.stamp.btc, 'h')) { dropped++; saveGames(); return; }
    if ((+d.rec.lvl || 0) < myLevel && !personOf(m.from)) { dropped++; saveGames(); return; } // a stranger who didn't do the work you ask for
    worked = true; hearId(c.id, m.at);
    if (typeof d.lvlReq === 'number') { levels[m.from] = d.lvlReq; saveLevels(); }
  }
  const g = gameFor(d.group);
  // Two presses that crossed on the way (neither had seen the other's): the newer one wins on both
  // phones, so they always agree who is waiting. Ties go to the higher key.
  if (g.holder === me.pub && (d.turn | 0) <= g.turn && g.anchor) {
    const a = g.anchor.at || 0, b = d.stamp.at || 0;
    if (a > b || (a === b && me.pub > m.from)) { saveGames(); resendMoves(); return; } // ours is newer: keep it, and make sure they get it
  }
  let mine = null;
  // The throttle: a reply must cite a newer Solana block than the press it answers, or it earns nothing.
  const slower = !(g.anchor && g.anchor.sol && d.stamp.sol) || d.stamp.sol.slot > g.anchor.sol.slot;
  if (g.holder && g.holder !== m.from && g.anchor) { const pts = worked && slower ? points(g.anchor, d.stamp) : 0; g.scores[g.holder] = (g.scores[g.holder] || 0) + pts; if (g.holder === me.pub) mine = pts; }
  g.holder = m.from; g.anchor = d.stamp; g.turn = Math.max(g.turn + 1, d.turn | 0); g.last = null; g.lastId = d.rec ? d.rec.id : '';
  addMove(g, { from: m.from, rec: d.rec || null, open: d.open || null, turn: d.turn | 0, stamp: d.stamp, ev: typeof d.ev === 'string' ? d.ev : '' });
  if (!current) current = g.id;
  unseen++;
  saveGames(); paint();
  buzz(15);
  const who = personOf(m.from); // what you got goes on their button, in the points line, not in a box
  if (who) note(who, mine !== null ? LANG('got {n}', { n: num(mine) }) : LANG('your turn'));
  alertPress(nameOf(m.from), mine);
}

// ---------- the Play panel ----------
function selectedMembers() {
  const on = grid.people.filter(p => p.on && !p.me);
  return { real: on.filter(p => p.pub).map(p => p.pub), samples: on.filter(p => p.sample).length };
}
function trayHtml(g) {
  const n = g.members.length, r = 60, cx = 70, cy = 70, off = g.turn % n;
  let out = `<svg viewBox="0 0 140 140" width="140" height="140" aria-hidden="true">`;
  for (let i = 0; i < n; i++) {
    const owner = g.members[(i + off) % n], p = personOf(owner);
    const hue = owner === me.pub ? 45 : p ? p.h : 0, sat = owner === me.pub ? 35 : 90;
    const a0 = (i / n) * 2 * Math.PI - Math.PI / 2, a1 = ((i + 1) / n) * 2 * Math.PI - Math.PI / 2;
    const big = a1 - a0 > Math.PI ? 1 : 0;
    out += `<path d="M${cx} ${cy}L${cx + r * Math.cos(a0)} ${cy + r * Math.sin(a0)}A${r} ${r} 0 ${big} 1 ${cx + r * Math.cos(a1)} ${cy + r * Math.sin(a1)}Z" fill="hsl(${hue} ${sat}% 58%)" stroke="#262233" stroke-width="3"/>`;
  }
  return out + `<circle cx="${cx}" cy="${cy}" r="18" fill="#262233"/></svg>`;
}
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function paint() {
  if (!me) return;
  syncHexes();
  $('play').hidden = !(selectedMembers().real.length || Object.keys(games).length);
  $('play').textContent = unseen ? LANG('Play ({n})', { n: num(unseen) }) : LANG('Play');
  if ($('gameSheet').hidden) return;
  const sel = selectedMembers();
  const list = Object.values(games);
  let html = '';
  if (sel.real.length) {
    const g0 = gameFor([me.pub, ...sel.real]);
    if (!current) current = g0.id;
    if (!list.includes(g0)) list.unshift(g0);
  }
  html += list.map(g => `<button class="game${g.id === current ? ' sel' : ''}" data-id="${esc(g.id)}" type="button">${esc(g.members.filter(x => x !== me.pub).map(nameOf).join(', '))}</button>`).join('');
  $('gameList').innerHTML = html || '<p class="small">' + LANG('Switch on the people you want to play with, then come back here.') + '</p>';
  $('samplesNote').hidden = !sel.samples;
  const g = games[current] || list.find(x => x.id === current);
  $('gameBox').hidden = !g;
  if (!g) return;
  $('tray').innerHTML = trayHtml(g);
  const live = g.anchor && stamp() ? points(g.anchor, stamp()) : 0;
  $('clock').textContent = !g.holder ? LANG('Nobody has sent a HiU yet.')
    : ended(g) ? LANG('This exchange ended: 150 Bitcoin blocks passed with no response.')
    : g.holder === me.pub ? LANG('Your clock: {n} points so far', { n: num(live) }) : LANG('{name}’s clock: {n} points so far', { name: nameOf(g.holder), n: num(live) });
  $('scores').innerHTML = g.members.map(pub => `<li><span>${esc(nameOf(pub))}</span><b>${num(g.scores[pub] || 0)}</b></li>`).join('');
  $('send').disabled = !stamp();
  $('tips').textContent = (tips.sol ? 'Solana ' + num(tips.sol.slot) : 'Solana …') + ' · ' + (tips.eth ? 'Ethereum ' + num(tips.eth.n) : 'Ethereum …') + ' · ' + (tips.btc ? 'Bitcoin ' + num(tips.btc.h) : 'Bitcoin …') +
    ' · ' + LANG('relays {n} of {all}', { n: num(relayCount[0]), all: num(relayCount[1]) }) + (dropped ? ' · ' + LANG('{n} stale thrown away', { n: num(dropped) }) : '');
}
$('play').onclick = () => {
  unseen = 0;
  const g = games[current];
  $('gameSheet').dataset.pub = g && g.members.length === 2 ? g.members.find(x => x !== me.pub) : ''; // the pop-up zooms into them
  $('gameSheet').hidden = false; startPolling(); paint();
};
$('g-close').onclick = () => { $('gameSheet').hidden = true; paint(); };
$('gameSheet').onclick = e => { if (e.target === $('gameSheet')) { $('gameSheet').hidden = true; paint(); } };
$('gameList').onclick = e => { const b = e.target.closest('.game'); if (b) { current = b.dataset.id; paint(); } };
$('send').onclick = async () => {
  const sel = selectedMembers();
  let g = games[current];
  if (!g && sel.real.length) { g = gameFor([me.pub, ...sel.real]); current = g.id; }
  if (!g) return;
  const err = await sendHiu(g);
  $('sendMsg').textContent = err || LANG(g.members.length > 2 ? 'Sending to {n} people.' : 'Sending to {n} person.', { n: num(g.members.length - 1) });
};

// ---------- adding a person: your code to scan, and a scanner for theirs ----------
// The code holds only your public hiu.sh address (nostr:npub1...), never a private key.
function qrSvg(text) {
  const rows = encodeQR(text, 'raw', { ecc: 'medium', border: 2 });
  const n = rows.length;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (rows[y][x]) d += `M${x} ${y}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
function openAdd() {
  $('addA').value = ''; $('addName').value = ''; $('addMsg').textContent = '';
  $('myQr').innerHTML = qrSvg('nostr:' + me.npub);
  $('scanBox').hidden = true; $('addSheet').hidden = false;
}
function closeAdd() { stopScan(); $('addSheet').hidden = true; }
$('addBtn').onclick = openAdd;
$('showQr').onclick = () => { $('sheet').hidden = true; openAdd(); };
$('a-close').onclick = closeAdd;
$('copyMine').onclick = async e => {
  const b = e.currentTarget, was = b.textContent;
  try { await navigator.clipboard.writeText(me.npub); b.textContent = LANG('Copied'); } catch (err) { b.textContent = LANG('Copy blocked here'); }
  setTimeout(() => { b.textContent = was; }, 1600);
};

let stream = null, scanTimer = 0;
const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
function readImage(src, w, h) { // src: video or image; gives the text of a QR code in it, or null
  const s = Math.min(1, 800 / Math.max(w, h));
  canvas.width = Math.max(1, Math.round(w * s)); canvas.height = Math.max(1, Math.round(h * s));
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  try { return decodeQR({ width: img.width, height: img.height, data: img.data }); } catch (e) { return null; }
}
function found(text) {
  const pub = text && N.parseAddress(text);
  if (!pub || !N.validPub(pub)) { $('scanMsg').textContent = LANG('That code isn’t a hiu.sh address. Try their code under Add.'); return false; }
  stopScan();
  if (pub === me.pub) { $('addMsg').textContent = LANG('That’s your own code.'); return true; }
  $('addA').value = N.npub(pub);
  const known = personOf(pub);
  $('addName').value = known ? known.name : '';
  $('addMsg').textContent = known ? LANG('You already have {name}. Tap Add.', { name: grid.nameOf(known) }) : LANG('Got it. Give them a name, then tap Add.');
  if (!known) $('addName').focus();
  buzzOnce();
  return true;
}
const buzzOnce = () => { try { navigator.vibrate && navigator.vibrate(20); } catch (e) {} };
async function startScan() {
  $('scanBox').hidden = false;
  $('scanMsg').textContent = LANG('Point the camera at their code.');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    const v = $('scanVideo'); v.srcObject = stream; await v.play();
    const tick = () => {
      if (!stream) return;
      if (v.videoWidth && found(readImage(v, v.videoWidth, v.videoHeight) || '') === true) return;
      scanTimer = setTimeout(tick, 250);
    };
    tick();
  } catch (e) {
    stopScan(); $('scanBox').hidden = false;
    $('scanMsg').textContent = LANG('The camera isn’t available here. Use a photo of their code instead.');
  }
}
function stopScan() {
  clearTimeout(scanTimer);
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  const v = $('scanVideo'); if (v) v.srcObject = null;
  $('scanBox').hidden = true;
}
$('scanBtn').onclick = startScan;
$('scanStop').onclick = stopScan;
$('scanFile').onchange = async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const bmp = await createImageBitmap(f);
    const text = readImage(bmp, bmp.width, bmp.height);
    if (!text) { $('scanBox').hidden = false; $('scanMsg').textContent = LANG('No code found in that photo. Try again closer and straight on.'); return; }
    found(text);
  } catch (err) { $('scanMsg').textContent = LANG('That photo couldn’t be read.'); }
};

$('addGo').onclick = () => {
  const pub = N.parseAddress($('addA').value);
  if (!pub || !N.validPub(pub)) { $('addMsg').textContent = LANG('That isn’t a hiu.sh address. It starts with npub1.'); return; }
  if (pub === me.pub) { $('addMsg').textContent = LANG('That’s your own address.'); return; }
  const name = $('addName').value.trim().slice(0, 12) || 'friend';
  const p = grid.addPerson(pub, name);
  if (p) mirror({ person: { pub, name: p.name } });
  if (!p) { $('addMsg').textContent = LANG('The grid is full.'); return; }
  closeAdd();
  paint();
  note(p, LANG('tap to start'), 5000);
};

// ---------- start ----------
function start() {
  me = window.HIUSH_KEY;
  rescore(); // totals from the press history (v0.0.34)
  relays = N.pool(ev => ev.kind === N.PRESS_KIND ? heard(ev) : ev.kind === N.CHECK_KIND ? heardCheckpoint(ev) : receive(ev), (n, all) => { relayCount = [n, all]; paint(); }, me.priv, onOk);
  relays.subscribe(() => [{ kinds: [1059], '#p': [me.pub], since: Math.min(Math.max(SINCE - 120, Math.floor(Date.now() / 1000) - 2 * 86400), lastOpen()) },
    { kinds: [N.PRESS_KIND], '#t': ['hiush'], since: Math.floor(Date.now() / 1000) - 3600, limit: 500 }, // presses heard on the network
    { kinds: [N.CHECK_KIND], '#t': ['hiush'], since: Math.floor(Date.now() / 1000) - 2 * 86400, limit: 1000 }, // checkpoints
    ...(lookFor.size ? [{ ids: [...lookFor] }] : [])]); // public records being looked up by Verify my points
  setupWork(); setupAlerts(); mirrorLast();
  startPolling();
  setTimeout(() => setInterval(() => { if (!document.hidden) volunteer(); }, 10000), 20000); // after the relays have answered
  paint();
  setInterval(paint, 1000);
  setInterval(() => { if (!document.hidden) { resendMoves(); markOpen(); } }, 30000);
  let lastBeat = Date.now(); // a frozen timer means the phone slept, even if no visibility event came
  setInterval(() => { const n = Date.now(); if (n - lastBeat > 15000 && !document.hidden) wakeUp(); lastBeat = n; }, 2000);
  setInterval(() => { if (me) syncHexes(); }, 200); // the counter on your hexagon moves with each Solana slot
}
// ---------- Verify my points (v0.0.27) ----------
// Every press you send or receive is kept in its game's history (from v0.0.27 on), so this phone can
// check, press by press: the "hiu" proof of work, that the sealed details match the public record's
// hash and block stamps, that each press answers the one before it, the Solana wait, that no press
// counts twice, and that the points match the block gaps. It also looks up each press's public
// record on the relays. Points from before the history started can't be checked.
const lookFor = new Set(), foundOnRelays = new Set();
function addMove(g, mv) {
  (g.moves || (g.moves = [])).push(mv); mirror({ group: g.members, mv }); if (g.moves.length > 400) g.moves.splice(0, g.moves.length - 400);
  // Every press, yours and the ones you get, is stamped free with OpenTimestamps (v0.0.36). The
  // proof is kept with the press and finished later by Verify, once Bitcoin has it.
  if (mv.rec && mv.rec.id) C.stampId(mv.rec.id).then(p => { if (p) { mv.ots = p; saveGames(); } }).catch(() => {});
}
// Finishes the stamps that are more than an hour old and checks them against Bitcoin; gives counts.
async function checkStamps() {
  const out = { stamped: 0, inBitcoin: 0, pending: 0, none: 0, heights: new Set() }, jobs = [];
  for (const g of Object.values(games)) for (const m of g.moves || []) {
    if (!m.rec || !m.rec.id) continue;
    if (!m.ots) { out.none++; continue; }
    out.stamped++;
    jobs.push((async () => {
      if (!m.otsOk && m.stamp && Date.now() / 1000 - m.stamp.at > 3600) { try { m.ots = await C.upgradeStamp({ ots: m.ots, root: m.rec.id }) || m.ots; } catch (e) {} }
      const v = await C.verifyId(m.ots, m.rec.id);
      if (v.ok) { m.otsOk = true; out.inBitcoin++; v.bitcoin.filter(b => b.ok).forEach(b => out.heights.add(b.height)); } else out.pending++;
    })());
    if (jobs.length >= 60) break;
  }
  await Promise.all(jobs); saveGames();
  return out;
}
// v0.0.34: scores come from the press history, so both phones get the same totals from the same
// presses, and a wrong total can't stick. They are worked out again every time the app opens.
function creditsOf(g) {
  const sc = {}; let prev = null;
  for (const m of g.moves || []) {
    if (m.reset) { prev = null; continue; }
    if (prev && prev.from !== m.from && m.rec && W.check(m.rec).ok) {
      const slower = !(prev.stamp && prev.stamp.sol && m.stamp && m.stamp.sol) || m.stamp.sol.slot > prev.stamp.sol.slot;
      const gone = prev.stamp && m.stamp && prev.stamp.btc && m.stamp.btc && m.stamp.btc.h - prev.stamp.btc.h >= END_BLOCKS;
      if (slower && !gone) sc[prev.from] = (sc[prev.from] || 0) + points(prev.stamp, m.stamp);
    }
    prev = m;
  }
  return sc;
}
function rescore() { for (const g of Object.values(games)) if (g.moves) g.scores = creditsOf(g); saveGames(); }
// What can be wrong with a press: when it's yours, and when it's from someone else.
const ISSUES = {
  old: ['your press came from an older version without proof of work, so it earned nothing', 'a press from {name} came from an older version without proof of work, so it earned nothing'],
  bad: ['your press: {why}', 'a press from {name}: {why}'],
  sealed: ['your press: its sealed details don’t match its public record', 'a press from {name}: its sealed details don’t match its public record'],
  twice: ['your press was counted twice', 'a press from {name} was counted twice'],
  order: ['your press doesn’t answer the press before it', 'a press from {name} doesn’t answer the press before it'],
  soon: ['your press didn’t wait for a new Solana block, so it earned nothing', 'a press from {name} didn’t wait for a new Solana block, so it earned nothing'],
};
function verifyMine() {
  const out = { presses: 0, okWork: 0, issues: [], mine: 0, checked: 0, ids: [] }, seenIds = new Set();
  for (const g of Object.values(games)) {
    out.mine += g.scores[me.pub] || 0;
    const mv = g.moves || []; let prev = null, claimed = 0;
    for (const m of mv) {
      if (m.reset) { prev = null; continue; }
      out.presses++;
      const wrong = (what, why) => out.issues.push(LANG(ISSUES[what][m.from === me.pub ? 0 : 1], { name: nameOf(m.from), why }));
      let ok = false;
      if (!m.rec) wrong('old');
      else {
        const c = W.check(m.rec), o = m.open || {};
        const opened = W.commit(JSON.stringify({ salt: o.salt, group: g.id, turn: m.turn, ans: o.ans || '' })) === m.rec.c;
        if (!c.ok) wrong('bad', LANG(c.reason));
        else if (!opened) wrong('sealed');
        else if (seenIds.has(c.id)) wrong('twice');
        else { ok = true; out.okWork++; seenIds.add(c.id); if (m.ev) out.ids.push(m.ev); }
        if (ok && prev && prev.rec && (o.ans || '') !== prev.rec.id) wrong('order');
      }
      if (prev && prev.from !== m.from) {
        const slower = !(prev.stamp && prev.stamp.sol && m.stamp && m.stamp.sol) || m.stamp.sol.slot > prev.stamp.sol.slot;
        const gone = prev.stamp && m.stamp && prev.stamp.btc && m.stamp.btc && m.stamp.btc.h - prev.stamp.btc.h >= END_BLOCKS;
        const pts = ok && slower && !gone ? points(prev.stamp, m.stamp) : 0;
        if (ok && !slower) wrong('soon');
        if (prev.from === me.pub) claimed += pts;
      }
      prev = m;
    }
    out.checked += claimed;
  }
  return out;
}
async function runVerify() {
  const box = $('verifyOut'); box.textContent = LANG('Checking…');
  const r = verifyMine();
  for (const id of r.ids) lookFor.add(id);
  relays.subscribe(relays.filterFn); // ask the relays for those public records
  await new Promise(res => setTimeout(res, 4000));
  const found = r.ids.filter(id => foundOnRelays.has(id)).length;
  const old = Math.max(0, r.mine - r.checked), lines = [];
  lines.push('<p><b>' + LANG('Your points: {n}.', { n: num(r.mine) }) + '</b> ' +
    LANG(r.presses === 1 ? '{n} of them checked against the blocks of {presses} press.' : '{n} of them checked against the blocks of {presses} presses.', { n: num(r.checked), presses: num(r.presses) }) +
    (old ? ' ' + LANG('{n} came from before this phone kept a history (v0.0.27), so they can’t be checked.', { n: num(old) }) : '') + '</p>');
  lines.push('<p>' + LANG(r.okWork === 1 ? '{n} press with valid "hiu" proof of work, sealed details matching their public records, and no press counted twice.' : '{n} presses with valid "hiu" proof of work, sealed details matching their public records, and no press counted twice.', { n: num(r.okWork) }) + ' ' +
    LANG('{n} of {all} public records found on the relays right now (they leave after about 30 hours).', { n: num(found), all: num(r.ids.length) }) + '</p>');
  if (r.issues.length) lines.push('<p>' + LANG('Found:') + '</p><ul>' + r.issues.slice(0, 8).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>');
  else if (r.presses) lines.push('<p>' + LANG('Nothing wrong found.') + '</p>');
  if (perSec) {
    const took = { n: LANG.number(Math.round(perSec)), s: num(W.secondsFor(MIN_LVL, perSec) + W.lastMemMs / 1000, 1), mem: num(W.lastMemMs / 1000, 2), asked: num(W.secondsFor(myLevel, perSec), 1) };
    lines.push('<p class="small">' + (W.lastMemMs
      ? LANG(myLevel > MIN_LVL ? 'This device does about {n} tries a second, so the basic work takes it about {s} s on average (the memory step took {mem} s of that last time), and the level you ask of new people about {asked} s.' : 'This device does about {n} tries a second, so the basic work takes it about {s} s on average (the memory step took {mem} s of that last time).', took)
      : LANG(myLevel > MIN_LVL ? 'This device does about {n} tries a second, so the basic work takes it about {s} s on average, and the level you ask of new people about {asked} s.' : 'This device does about {n} tries a second, so the basic work takes it about {s} s on average.', took)) + '</p>');
  }
  const mineIds = [];
  for (const g of Object.values(games)) for (const m of g.moves || []) if (m.rec && m.rec.id) mineIds.push(m.rec.id);
  const inCk = mineIds.filter(id => [...ckpts.values()].some(l => l.some(x => x.c.ids.includes(id)))).length;
  const inThem = { n: num(inCk), all: num(mineIds.length), heard: num(ckpts.size) };
  lines.push('<p>' + (ckpts.size === 1
    ? LANG(mineIds.length === 1 ? 'Checkpoints: {n} of {all} press in your games are in a checkpoint heard here ({heard} checkpoint in the last 2 days).' : 'Checkpoints: {n} of {all} presses in your games are in a checkpoint heard here ({heard} checkpoint in the last 2 days).', inThem)
    : LANG(mineIds.length === 1 ? 'Checkpoints: {n} of {all} press in your games are in a checkpoint heard here ({heard} checkpoints in the last 2 days).' : 'Checkpoints: {n} of {all} presses in your games are in a checkpoint heard here ({heard} checkpoints in the last 2 days).', inThem)) +
    ' ' + LANG('A window’s checkpoint is posted about a minute after its 1,000 Solana blocks end.') + '</p>');
  box.innerHTML = lines.join('') + '<p class="small">' + LANG('Checking the OpenTimestamps stamps…') + '</p>';
  const st = await checkStamps();
  const inBtc = { n: num(st.inBitcoin), waiting: num(st.pending), blocks: [...st.heights].sort().map(h => num(h)).join(', ') };
  lines.push('<p>' + LANG(st.stamped === 1 ? 'OpenTimestamps: {n} press stamped.' : 'OpenTimestamps: {n} presses stamped.', { n: num(st.stamped) }) + ' ' + (!st.heights.size
    ? LANG('{n} are already in Bitcoin, {waiting} still waiting, which takes a few hours.', inBtc)
    : st.inBitcoin === 1
      ? LANG(st.heights.size > 1 ? '{n} is already in Bitcoin (blocks {blocks}, checked against each block’s Merkle root), {waiting} still waiting, which takes a few hours.' : '{n} is already in Bitcoin (block {blocks}, checked against each block’s Merkle root), {waiting} still waiting, which takes a few hours.', inBtc)
      : LANG(st.heights.size > 1 ? '{n} are already in Bitcoin (blocks {blocks}, checked against each block’s Merkle root), {waiting} still waiting, which takes a few hours.' : '{n} are already in Bitcoin (block {blocks}, checked against each block’s Merkle root), {waiting} still waiting, which takes a few hours.', inBtc)) +
    (st.none ? ' ' + LANG('{n} came from before stamping started (v0.0.36) or couldn’t reach the stamp servers.', { n: num(st.none) }) : '') + '</p>');
  lines.push('<p class="small">' + LANG('Not checked yet: that the Solana and Ethereum block hashes are the real ones on each chain.') + '</p>');
  box.innerHTML = lines.join('');
}
$('verifyBtn').onclick = () => { $('verifyOut').textContent = ''; $('verifySheet').hidden = false; runVerify(); };
$('v-close').onclick = () => { $('verifySheet').hidden = true; };
$('verifyAgain').onclick = runVerify;

// ---------- Alerts (v0.0.28) ----------
// While hiu.sh is open, even in another tab or behind another window, a press that arrives over the
// relay connection shows a system notification. No server is involved. When the phone closes or
// freezes the app, nothing arrives until it's opened again. On iPhone, notifications work only when
// hiu.sh is added to the Home Screen.
let swReg = null, alertsOn = false; try { alertsOn = localStorage.getItem('hiush.alerts') === '1'; } catch (e) {}
const canAlert = () => 'Notification' in window && 'serviceWorker' in navigator;
async function swReady() {
  if (swReg || !canAlert()) return swReg;
  try { swReg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; } catch (e) { swReg = null; }
  return swReg;
}
function alertPress(name, got) {
  if (!alertsOn || !canAlert() || Notification.permission !== 'granted') return;
  if (!document.hidden && document.hasFocus()) return; // you're looking at it: the button shows it
  const body = got !== null && got !== undefined ? LANG(got === 1 ? 'You got {n} point. Your turn.' : 'You got {n} points. Your turn.', { n: num(got) }) : LANG('Your turn.');
  swReady().then(r => { if (r) r.showNotification(LANG('{name} pressed', { name }), { body, tag: 'hiush-' + name, renotify: true, icon: 'images/icon-192.png', badge: 'images/favicon-32.png', vibrate: [60, 40, 60] }); });
}
// v0.0.31: alerts when hiu.sh is closed were taken out, because Google's
// push service refuses them. Anything v0.0.29 set up for them is removed once.
try {
  if (localStorage.getItem('hiush.mypush') || localStorage.getItem('hiush.pushinfo')) {
    localStorage.removeItem('hiush.mypush'); localStorage.removeItem('hiush.pushinfo');
    if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistration().then(r => r && r.pushManager && r.pushManager.getSubscription()).then(sub => sub && sub.unsubscribe()).catch(() => {});
  }
} catch (e) {}
function setupAlerts() {
  const b = $('alerts'); if (!b) return;
  if (!canAlert()) { b.hidden = true; return; }
  const show = () => { b.textContent = alertsOn && Notification.permission === 'granted' ? LANG('Alerts on') : LANG('Alerts off'); };
  b.onclick = async () => {
    if (alertsOn && Notification.permission === 'granted') { alertsOn = false; }
    else {
      const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
      alertsOn = perm === 'granted';
      if (perm === 'denied') toast(LANG('Notifications are blocked for hiu.sh in this browser’s settings.'));
      if (alertsOn) swReady();
    }
    try { localStorage.setItem('hiush.alerts', alertsOn ? '1' : '0'); } catch (e) {}
    show(); buzz(6);
  };
  if (alertsOn) swReady();
  show();
}

// The "Work" button in the bottom bar: your required level for presses from people you don't play
// with yet. Each step doubles the work; the label shows how long it takes on this phone.
function setupWork() {
  const b = $('work'); if (!b) return;
  const show = () => { b.textContent = perSec ? LANG('Work {n}s', { n: num(W.secondsFor(Math.max(MIN_LVL, myLevel), perSec) + W.lastMemMs / 1000, 1) }) : LANG('Work'); };
  const measure = async () => { perSec = (await W.workerRate()) || W.rate(); show(); };
  setTimeout(measure, 2500);
  b.onclick = () => { myLevel = myLevel < MIN_LVL ? MIN_LVL + 1 : myLevel + 1 > MIN_LVL + 5 ? MIN_LVL : myLevel + 1; saveLevels(); show(); buzz(6); if (!perSec) measure(); };
  show();
}
document.addEventListener('hiush:people', paint);
if (window.HIUSH_KEY) start(); else document.addEventListener('hiush:key', start, { once: true });
