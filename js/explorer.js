/* hiu.sh explorer, written for this project (Ofir, 2026-12-23).
   Lists every public press record heard on the relays over the last 150 Bitcoin blocks (about
   25 hours), grouped by the Bitcoin block each one cites, newest first. Every record's proof of work
   is checked here, in the browser: its ID must be the hash of its contents and start with "hiu",
   with the extra work its level asks for. Each press links to the last press its phone had heard,
   from any game; tap one to see it and follow that link. Each Bitcoin block shows a Merkle root over
   the IDs heard in it. The records carry no player keys: who plays whom stays sealed. */
import * as N from './nostr.js';
import * as W from './work.js';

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
const timeOf = s => new Date(s * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function onEvent(ev) {
  if (ev.kind !== N.PRESS_KIND || !N.verify(ev)) return;
  let r; try { r = JSON.parse(ev.content); } catch (e) { return; }
  const c = W.check(r), id = c.id || r.id;
  if (!id) return;
  if (presses.has(id)) { if (presses.get(id).ev !== ev.id) dupes++; return; }
  if (!c.ok) bad++;
  presses.set(id, { id, r, at: ev.created_at, ok: c.ok, reason: c.reason, fresh: !firstPaint, ev: ev.id });
  schedule();
}
let timer = 0;
const schedule = () => { if (!timer) timer = setTimeout(() => { timer = 0; render(); if (!$('verdict').hidden) verifyAll(); }, 150); };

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
  $('status').textContent = `Relays ${relayCount[0]} of ${relayCount[1]} · ${ok} press${ok === 1 ? '' : 'es'} checked` +
    (bad ? ` · ${bad} failed the check` : '') + (tip ? ` · Bitcoin block ${tip.toLocaleString()}` : '');
  const list = $('list');
  if (!groups.size) { list.innerHTML = '<p class="empty">No presses heard yet in the last 150 Bitcoin blocks. Presses from hiu.sh v0.0.26 on appear here as they happen.</p>'; return; }
  list.textContent = '';
  for (const h of [...groups.keys()].sort((a, b) => b - a)) {
    const ps = groups.get(h).sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
    const sec = document.createElement('section'); sec.className = 'block';
    const head = document.createElement('div'); head.className = 'bh';
    const okIds = ps.filter(p => p.ok).map(p => p.id);
    head.innerHTML = `<b>${h >= 0 ? 'Bitcoin block ' + h.toLocaleString() : 'No Bitcoin block yet'}</b><span>${ps.length} press${ps.length === 1 ? '' : 'es'}</span>` +
      (okIds.length ? `<span class="root" title="Merkle root of the press IDs in this block">root ${W.merkleRoot(okIds).slice(0, 16)}…</span>` : '');
    sec.appendChild(head);
    const stream = document.createElement('div'); stream.className = 'stream';
    for (const p of ps) {
      const el = document.createElement('div'); el.className = 'press' + (p.ok ? '' : ' bad') + (p.fresh ? ' new' : ''); p.fresh = false;
      el.dataset.id = p.id;
      el.innerHTML = `<div class="id"><span class="px">${p.id.slice(0, 3)}</span>${p.id.slice(3, 10)}…</div><div class="meta">${timeOf(p.at)}${(+p.r.lvl || 0) ? ' · level ' + p.r.lvl : ''}</div>`;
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
  const prev = r.prev ? (presses.has(r.prev) ? `<a href="#" data-go="${r.prev}"><code>${short(r.prev)}</code></a>` : `<code>${short(r.prev)}</code> (not heard here)`) : 'none';
  const linked = [...presses.values()].filter(q => q.r.prev === id).map(q => `<a href="#" data-go="${q.id}"><code>${short(q.id)}</code></a>`).join(', ') || 'none yet';
  d.innerHTML = `<button type="button" id="close">Close</button>
    <div class="row"><code>${p.id}</code></div>
    <div class="row">${p.ok ? 'Proof of work checked: the ID is the hash of this record and starts with hiu' + ((+r.lvl || 0) ? ', with level ' + r.lvl + ' extra work' : '') + '.' : 'Failed the check: ' + p.reason + '.'}</div>
    <div class="row">Heard ${timeOf(p.at)} · Solana ${r.sol ? r.sol.slot.toLocaleString() : '-'} · Ethereum ${r.eth ? r.eth.n.toLocaleString() : '-'} · Bitcoin ${r.btc ? r.btc.h.toLocaleString() : '-'}</div>
    <div class="row">Last press its phone heard: ${prev}</div>
    <div class="row">Presses that heard this one: ${linked}</div>`;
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
function verifyAll() {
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
  v.innerHTML = `<p>${ok.length ? `<b>${ok.length} of ${all.length} presses passed.</b>` : 'No presses to check yet.'} Each passing one has valid "hiu" proof of work.` +
    (bads ? ` <span class="no">${bads} failed the check.</span>` : '') + (dupes ? ` <span class="no">${dupes} IDs appeared twice.</span>` : ' No ID appears twice.') + '</p>' +
    `<p>${order ? `<span class="no">${order} press${order === 1 ? '' : 'es'} cite a Solana block older than the press they heard.</span>` : 'Every link is in time order.'}` +
    (unresolved ? ` ${unresolved} link${unresolved === 1 ? '' : 's'} point to presses not heard here, usually older than this page's window.` : '') + '</p>' +
    '<p>Not checked yet: the points themselves, which stay private and need the zero-knowledge proofs, that the block hashes are the real ones on each chain, and the Solana checkpoints every 1,000 Solana blocks and OpenTimestamps stamps, which come in a later version.</p>';
}
$('verifyAll').onclick = e => { e.preventDefault(); verifyAll(); };
if (location.hash === '#verify') setTimeout(verifyAll, 4000);

const relays = N.pool(onEvent, (n, all) => { relayCount = [n, all]; render(); }, null);
relays.subscribe(() => [{ kinds: [N.PRESS_KIND], '#t': ['hiush'], since: Math.floor(Date.now() / 1000) - WINDOW_S - 3600, limit: 5000 }]);
getTip(); setInterval(getTip, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { relays.wake(); getTip(); } });
