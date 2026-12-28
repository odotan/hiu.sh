/* hiu.sh explorer, written for this project.
   Lists every public press record heard on the relays over the last 150 Bitcoin blocks (about
   25 hours), grouped by the Bitcoin block each one cites, newest first. Every record's proof of work
   is checked here, in the browser: its ID must be the hash of its contents and start with "hiu",
   with the extra work its level asks for. Each press links to the last press its phone had heard,
   from any game; tap one to see it and follow that link. Each Bitcoin block shows a Merkle root over
   the IDs heard in it. The records carry no player keys: who plays whom stays sealed. */
import * as N from './nostr.js';
import * as W from './work.js';
import * as C from './checkpoint.js';

const $ = id => document.getElementById(id);
const WINDOW_BLOCKS = 150, WINDOW_S = WINDOW_BLOCKS * 600;
const presses = new Map(); // id -> { id, r, at, ok, reason, el }
let tip = 0, relayCount = [0, N.RELAYS.length], bad = 0, firstPaint = true;

async function getTip() {
  for (const u of ['https://mempool.space/api/blocks/tip/height', 'https://blockstream.info/api/blocks/tip/height']) {
    try { const r = await fetch(u, { cache: 'no-store' }); if (r.ok) { tip = +(await r.text()) || tip; render(); return; } } catch (e) {}
  }
}
const short = id => id.slice(0, 10) + '…';
const rootOf = start => LANG('root {start}', { start: start + '…' });
const timeOf = s => new Date(s * 1000).toLocaleTimeString(LANG.now === 'en' ? [] : LANG.local, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

// Checkpoints (v0.0.36): every 1,000 Solana blocks an open app posts the presses it heard in them.
const ckpts = new Map(); // event id -> { c, ok, reason, at, stamp }
function onCheckpoint(ev) {
  if (!N.verify(ev) || ckpts.has(ev.id)) return;
  let c; try { c = JSON.parse(ev.content); } catch (e) { return; }
  const k = C.check(c); ckpts.set(ev.id, { c, ok: k.ok, reason: k.reason, at: ev.created_at, stamp: null });
  schedule();
}
function renderCheckpoints() {
  const box = $('ckpts'); if (!box) return;
  const list = [...ckpts.values()].filter(x => x.c && Number.isSafeInteger(x.c.w)).sort((a, b) => b.c.w - a.c.w || a.at - b.at).slice(0, 40);
  if (!list.length) { box.innerHTML = '<p class="empty">' + LANG('No checkpoints heard yet. An open hiu.sh app posts one about a minute after each 1,000 Solana blocks that had presses.') + '</p>'; return; }
  box.innerHTML = '<div class="bh"><b>' + LANG('Checkpoints') + '</b><span>' + LANG('every 1,000 Solana blocks') + '</span></div>' + list.map(x => {
    const heard = x.ok ? x.c.ids.filter(id => presses.has(id)).length : 0;
    const st = x.stamp ? (x.stamp.ok ? LANG('in Bitcoin block {n}', { n: x.stamp.bitcoin.filter(b => b.ok).map(b => LANG.number(b.height)).join(', ') }) : x.stamp.pending && x.stamp.pending.length ? LANG('stamp waiting for Bitcoin') : LANG('stamp not checked')) : x.c.ots ? LANG('stamped') : LANG('no stamp');
    return `<div class="ck${x.ok ? '' : ' bad'}"><b>Solana ${LANG.number(x.c.w * C.SPAN)}</b> · ${x.ok ? LANG(x.c.n === 1 ? '{n} press, {heard} heard here' : '{n} presses, {heard} heard here', { n: num(x.c.n), heard: num(heard) }) + ' · ' + rootOf(x.c.root.slice(0, 12)) + ' · ' + st : LANG('not valid: {why}', { why: LANG(x.reason) })}</div>`;
  }).join('');
}
function onEvent(ev) {
  if (ev.kind === N.CHECK_KIND) return onCheckpoint(ev);
  if (ev.kind !== N.PRESS_KIND || !N.verify(ev)) return;
  let r; try { r = JSON.parse(ev.content); } catch (e) { return; }
  const c = W.check(r), id = c.id || r.id;
  if (!id) return;
  if (presses.has(id)) { if (presses.get(id).ev !== ev.id) dupes++; return; }
  if (!c.ok) bad++;
  presses.set(id, { id, r, at: ev.created_at, ok: c.ok, mem: !!c.mem, reason: c.reason, fresh: !firstPaint, ev: ev.id });
  schedule();
}
let timer = 0;
const schedule = () => { if (!timer) timer = setTimeout(() => { timer = 0; render(); renderCheckpoints(); if (!$('verdict').hidden) verifyAll(); }, 150); };

function render() {
  const min = tip ? tip - WINDOW_BLOCKS + 1 : 0;
  const groups = new Map();
  for (const p of presses.values()) {
    const h = p.r.btc && Number.isFinite(p.r.btc.h) ? p.r.btc.h : -1;
    if (tip && h >= 0 && h < min) continue;
    if (!groups.has(h)) groups.set(h, []);
    groups.get(h).push(p);
  }
  const ok = [...presses.values()].filter(p => p.ok).length;
  $('status').textContent = LANG('Relays {n} of {all}', { n: num(relayCount[0]), all: num(relayCount[1]) }) + ' · ' + LANG(ok === 1 ? '{n} press checked' : '{n} presses checked', { n: num(ok) }) +
    (bad ? ' · ' + LANG('{n} failed the check', { n: num(bad) }) : '') + (tip ? ' · ' + LANG('Bitcoin block {n}', { n: LANG.number(tip) }) : '');
  const list = $('list');
  if (!groups.size) { list.innerHTML = '<p class="empty">' + LANG('No presses heard yet in the last 150 Bitcoin blocks. Presses from hiu.sh v0.0.26 on appear here as they happen.') + '</p>'; return; }
  list.textContent = '';
  for (const h of [...groups.keys()].sort((a, b) => b - a)) {
    const ps = groups.get(h).sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
    const sec = document.createElement('section'); sec.className = 'block';
    const head = document.createElement('div'); head.className = 'bh';
    const okIds = ps.filter(p => p.ok).map(p => p.id);
    head.innerHTML = `<b>${h >= 0 ? LANG('Bitcoin block {n}', { n: LANG.number(h) }) : LANG('No Bitcoin block yet')}</b><span>${LANG(ps.length === 1 ? '{n} press' : '{n} presses', { n: num(ps.length) })}</span>` +
      (okIds.length ? `<span class="root">${rootOf(W.merkleRoot(okIds).slice(0, 16))}</span>` : '');
    if (okIds.length) head.lastChild.title = LANG('Merkle root of the press IDs in this block');
    sec.appendChild(head);
    const stream = document.createElement('div'); stream.className = 'stream';
    for (const p of ps) {
      const el = document.createElement('div'); el.className = 'press' + (p.ok ? '' : ' bad') + (p.fresh ? ' new' : ''); p.fresh = false;
      el.dataset.id = p.id;
      el.innerHTML = `<div class="id" translate="no" dir="ltr"><span class="px">${p.id.slice(0, 3)}</span>${p.id.slice(3, 10)}…</div><div class="meta">${timeOf(p.at)}${(+p.r.lvl || 0) ? ' · ' + LANG('level {n}', { n: num(+p.r.lvl) }) : ''}</div>`;
      el.onclick = () => show(p.id);
      p.el = el; stream.appendChild(el);
    }
    sec.appendChild(stream); list.appendChild(sec);
  }
  firstPaint = false;
}

function show(id) {
  const p = presses.get(id); if (!p) return;
  document.querySelectorAll('.press.hl').forEach(e => e.classList.remove('hl'));
  if (p.el) p.el.classList.add('hl');
  const r = p.r, d = $('detail');
  const code = id => `<code translate="no" dir="ltr">${short(id)}</code>`, go = id => `<a href="#" data-go="${id}">${code(id)}</a>`;
  const linked = [...presses.values()].filter(q => q.r.prev === id).map(q => go(q.id)).join(', ');
  const level = +r.lvl || 0, n = { n: num(level) };
  const held = p.mem
    ? LANG(level ? 'Proof of work checked: the ID is the hash of this record and starts with hiu, with level {n} work, and its 4 MB memory step holds.' : 'Proof of work checked: the ID is the hash of this record and starts with hiu, and its 4 MB memory step holds.', n)
    : LANG(level ? 'Proof of work checked: the ID is the hash of this record and starts with hiu, with level {n} work, from before the memory step (v0.0.37).' : 'Proof of work checked: the ID is the hash of this record and starts with hiu, from before the memory step (v0.0.37).', n);
  d.innerHTML = `<button type="button" id="close">${LANG('Close')}</button>
    <div class="row"><code translate="no" dir="ltr">${p.id}</code></div>
    <div class="row">${p.ok ? held : LANG('Failed the check: {why}.', { why: LANG(p.reason) })}</div>
    <div class="row">${LANG('Heard {time}', { time: timeOf(p.at) })} · Solana ${r.sol ? LANG.number(r.sol.slot) : '-'} · Ethereum ${r.eth ? LANG.number(r.eth.n) : '-'} · Bitcoin ${r.btc ? LANG.number(r.btc.h) : '-'}</div>
    <div class="row">${!r.prev ? LANG('Last press its phone heard: none') : presses.has(r.prev) ? LANG('Last press its phone heard: {press}', { press: go(r.prev) }) : LANG('Last press its phone heard: {press} (not heard here)', { press: code(r.prev) })}</div>
    <div class="row">${linked ? LANG('Presses that heard this one: {presses}', { presses: linked }) : LANG('Presses that heard this one: none yet')}</div>`;
  d.classList.add('show');
  $('close').onclick = () => { d.classList.remove('show'); document.querySelectorAll('.press.hl').forEach(e => e.classList.remove('hl')); };
  d.querySelectorAll('[data-go]').forEach(a => a.onclick = e => { e.preventDefault(); const q = presses.get(a.dataset.go); if (q && q.el) q.el.scrollIntoView({ block: 'center', behavior: 'smooth' }); show(a.dataset.go); });
}

// ---------- Verify all network points (v0.0.27) ----------
// What can be checked about every press heard: its "hiu" proof of work, that no ID appears twice,
// that each link points to a press heard here, and that a press's Solana block isn't older than the
// press it says it heard before it. The points themselves stay private to the players: checking
// them network-wide needs the zero-knowledge proofs planned for stage 2.
let dupes = 0;
async function checkCheckpoints() { // finishes and checks each checkpoint's OpenTimestamps stamp
  await Promise.all([...ckpts.values()].filter(x => x.ok && x.c.ots && !(x.stamp && x.stamp.ok)).slice(0, 40).map(async x => {
    if (Date.now() / 1000 - x.at > 3600) { try { x.c.ots = await C.upgradeStamp(x.c) || x.c.ots; } catch (e) {} }
    x.stamp = await C.verifyStamp(x.c);
  }));
  renderCheckpoints(); verifyAll(true);
}
const no = text => `<span class="no">${text}</span>`;
function verifyAll(noStamps) {
  if (noStamps !== true) checkCheckpoints();
  const all = [...presses.values()], ok = all.filter(p => p.ok);
  let unresolved = 0, order = 0;
  for (const p of ok) {
    if (!p.r.prev) continue;
    const q = presses.get(p.r.prev);
    if (!q) { unresolved++; continue; }
    if (p.r.sol && q.r.sol && q.r.sol.slot > p.r.sol.slot) order++;
  }
  const bads = all.length - ok.length, v = $('verdict');
  v.hidden = false;
  v.innerHTML = '<p>' + (ok.length ? '<b>' + LANG('{n} of {all} presses passed.', { n: num(ok.length), all: num(all.length) }) + '</b>' : LANG('No presses to check yet.')) + ' ' + LANG('Each passing one has valid "hiu" proof of work.') +
    (bads ? ' ' + no(LANG('{n} failed the check.', { n: num(bads) })) : '') + ' ' + (dupes ? no(LANG('{n} IDs appeared twice.', { n: num(dupes) })) : LANG('No ID appears twice.')) + '</p><p>' +
    (order ? no(LANG(order === 1 ? '{n} press cite a Solana block older than the press they heard.' : '{n} presses cite a Solana block older than the press they heard.', { n: num(order) })) : LANG('Every link is in time order.')) +
    (unresolved ? ' ' + LANG(unresolved === 1 ? '{n} link point to presses not heard here, usually older than this page\'s window.' : '{n} links point to presses not heard here, usually older than this page\'s window.', { n: num(unresolved) }) : '') + '</p>' +
    ckLine() +
    '<p>' + LANG('Not checked yet: the points themselves, which stay private and need the zero-knowledge proofs, and that the Solana and Ethereum block hashes are the real ones on each chain.') + '</p>';
}
function ckLine() {
  const all = [...ckpts.values()], good = all.filter(x => x.ok);
  if (!all.length) return '<p>' + LANG('No checkpoints heard yet.') + '</p>';
  // presses this page heard that fall in a checkpointed window but aren't in any checkpoint for it
  const byW = new Map(); for (const x of good) { if (!byW.has(x.c.w)) byW.set(x.c.w, new Set()); x.c.ids.forEach(id => byW.get(x.c.w).add(id)); }
  let missing = 0, notOk = 0, disagree = 0;
  for (const p of presses.values()) if (p.ok && p.r.sol && byW.has(C.windowOf(p.r.sol.slot)) && !byW.get(C.windowOf(p.r.sol.slot)).has(p.id)) missing++;
  for (const x of good) for (const id of x.c.ids) { const p = presses.get(id); if (p && (!p.ok || !p.r.sol || C.windowOf(p.r.sol.slot) !== x.c.w)) notOk++; }
  for (const w of byW.keys()) if (new Set(good.filter(x => x.c.w === w).map(x => x.c.root)).size > 1) disagree++;
  const inBtc = good.filter(x => x.stamp && x.stamp.ok).length, waiting = good.filter(x => x.c.ots && !(x.stamp && x.stamp.ok)).length;
  return '<p>' + LANG(all.length === 1 ? '{n} of {all} checkpoint valid: each root matches its press IDs.' : '{n} of {all} checkpoints valid: each root matches its press IDs.', { n: num(good.length), all: num(all.length) }) +
    (all.length - good.length ? ' ' + no(LANG('{n} not valid.', { n: num(all.length - good.length) })) : '') +
    (notOk ? ' ' + no(LANG(notOk === 1 ? '{n} ID in checkpoints failed the proof of work or sit in the wrong window.' : '{n} IDs in checkpoints failed the proof of work or sit in the wrong window.', { n: num(notOk) })) : '') +
    (missing ? ' ' + LANG(missing === 1 ? '{n} press heard here isn’t in the checkpoint for its window (the app that posted it hadn’t heard it).' : '{n} presses heard here aren’t in the checkpoint for their window (the app that posted it hadn’t heard them).', { n: num(missing) }) : '') +
    (disagree ? ' ' + LANG(disagree === 1 ? '{n} window has checkpoints from apps that heard different presses.' : '{n} windows have checkpoints from apps that heard different presses.', { n: num(disagree) }) : '') +
    ' ' + LANG('OpenTimestamps: {n} in Bitcoin, checked against the block’s Merkle root, {waiting} waiting (it takes a few hours).', { n: num(inBtc), waiting: num(waiting) }) + '</p>';
}
$('verifyAll').onclick = e => { e.preventDefault(); verifyAll(); };
if (location.hash === '#verify') setTimeout(verifyAll, 4000);

const relays = N.pool(onEvent, (n, all) => { relayCount = [n, all]; render(); }, null);
relays.subscribe(() => [{ kinds: [N.PRESS_KIND], '#t': ['hiush'], since: Math.floor(Date.now() / 1000) - WINDOW_S - 3600, limit: 5000 },
  { kinds: [N.CHECK_KIND], '#t': ['hiush'], since: Math.floor(Date.now() / 1000) - WINDOW_S - 3600, limit: 2000 }]);
getTip(); setInterval(getTip, 60000); renderCheckpoints();
document.addEventListener('visibilitychange', () => { if (!document.hidden) { relays.wake(); getTip(); } });
