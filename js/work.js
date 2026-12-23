/* hiu.sh proof of work, written for this project (Ofir, 2026-12-23).
   Every press does the same fixed amount of work, whatever the phone: the press's ID is a SHA-256
   hash, written in base64url, and it must start with "hiu". That is 18 bits, about 262,000 tries,
   roughly a second on a current phone (older phones take longer, newer ones less). On top of that
   each person can ask for more: their "required level". Each level doubles the work, and levels
   can be fractional, so the step between them is smooth.

   What gets hashed (the press record, public on the relays):
     hiush1 | commitment | last press heard | level | Solana slot and hash | Ethereum block and hash |
     Bitcoin block and hash | nonce
   The commitment is a hash over the private game data (who it's for, which press it answers,
   the turn), so the public record doesn't show who plays whom. The receiver gets the opening inside
   the sealed message and checks it.

   Checking a press is one hash. A memory-hard step that is also quick to check comes next. */
import { sha256 } from '@noble/hashes/sha256';
import { base64url } from '@scure/base';

export const PREFIX = 'hiu';
export const PREFIX_BITS = 18; // 3 base64 characters, 6 bits each
const enc = new TextEncoder();

export function preimage(r) {
  const s = r.sol || {}, e = r.eth || {}, b = r.btc || {};
  return enc.encode(['hiush1', r.c, r.prev || '', Number(r.lvl || 0).toFixed(1),
    s.slot ?? '', s.hash || '', e.n ?? '', e.hash || '', b.h ?? '', b.hash || ''].join('|') + '|');
}
const nonceBytes = n => { const a = new Uint8Array(8); const dv = new DataView(a.buffer); dv.setUint32(0, Math.floor(n / 4294967296)); dv.setUint32(4, n >>> 0); return a; };
const idOf = h => base64url.encode(h).replace(/=+$/, '');

// The 24 bits right after the prefix, as a number from 0 to 1: a level asks for this to be below 2^-level.
const after = h => (((h[2] & 0x3f) << 18) | (h[3] << 10) | (h[4] << 2) | (h[5] >> 6)) / 16777216;
const meets = (h, lvl) => after(h) < Math.pow(2, -lvl);
const prefixOk = h => h[0] === 0x86 && h[1] === 0x2b && (h[2] >> 6) === 2; // base64url "hiu" = 100001 100010 101110

export function check(r) { // r: the public record; gives { ok, id, reason }
  try {
    if (!r || typeof r.c !== 'string' || !Number.isSafeInteger(r.n) || r.n < 0) return { ok: false, reason: 'bad record' };
    const h = sha256.create().update(preimage(r)).update(nonceBytes(r.n)).digest(), id = idOf(h);
    if (r.id && r.id !== id) return { ok: false, id, reason: 'ID does not match the hash' };
    if (!id.startsWith(PREFIX) || !prefixOk(h)) return { ok: false, id, reason: 'does not start with ' + PREFIX };
    if (!meets(h, Number(r.lvl || 0))) return { ok: false, id, reason: 'not enough work for its level' };
    return { ok: true, id };
  } catch (e) { return { ok: false, reason: 'bad record' }; }
}

// v0.0.35: the search runs in a Web Worker (js/work-worker.js), a tight loop off the page, so the
// screen can't slow it down and the browser doesn't throttle it in a tab that isn't in front. The
// winning nonce is checked again here with noble's SHA-256 before it's used. Where workers aren't
// available it falls back to the loop on the page (mineHere).
const WORKER = new URL('./work-worker.js' + (new URL(import.meta.url).search || ''), import.meta.url);
export function mine(r, onProgress) {
  if (typeof Worker === 'undefined') return mineHere(r, onProgress);
  return new Promise(resolve => {
    let w; try { w = new Worker(WORKER); } catch (e) { resolve(mineHere(r, onProgress)); return; }
    const lvl = Number(r.lvl || 0), expected = Math.pow(2, PREFIX_BITS + lvl);
    w.onmessage = e => {
      const m = e.data;
      if (m.progress !== undefined) { if (onProgress) onProgress(m.progress / expected); return; }
      w.terminate();
      const out = { ...r, n: m.n }, c = check(out);
      if (c.ok) { if (onProgress) onProgress(1); resolve({ ...out, id: c.id }); }
      else resolve(mineHere(r, onProgress)); // should never happen: noble disagreed, so search here
    };
    w.onerror = () => { w.terminate(); resolve(mineHere(r, onProgress)); };
    w.postMessage({ pre: preimage(r), lvl, start: Math.floor(Math.random() * 1e9) });
  });
}
// Tries a second in the worker, measured over about 0.3 s (null if workers aren't available).
export function workerRate() {
  if (typeof Worker === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    let w; try { w = new Worker(WORKER); } catch (e) { resolve(null); return; }
    w.onmessage = e => { w.terminate(); resolve(e.data.rate || null); };
    w.onerror = () => { w.terminate(); resolve(null); };
    w.postMessage({ pre: preimage({ c: 'x'.repeat(43), prev: 'hiu' + 'x'.repeat(40), sol: { slot: 1, hash: 'x'.repeat(44) }, eth: { n: 1, hash: '0x' + 'x'.repeat(64) }, btc: { h: 1, hash: 'x'.repeat(64) } }), lvl: 0, bench: true });
  });
}
// The search on the page itself: yields every ~16 ms so the app stays smooth.
export async function mineHere(r, onProgress) {
  const mid = sha256.create().update(preimage(r)), lvl = Number(r.lvl || 0);
  const expected = Math.pow(2, PREFIX_BITS + lvl);
  let n = Math.floor(Math.random() * 1e9), tries = 0;
  for (;;) {
    const t0 = performance.now();
    while (performance.now() - t0 < 16) {
      for (let i = 0; i < 500; i++, n++, tries++) {
        const h = mid.clone().update(nonceBytes(n)).digest();
        if (h[0] === 0x86 && h[1] === 0x2b && (h[2] >> 6) === 2 && meets(h, lvl)) { if (onProgress) onProgress(1); return { ...r, n, id: idOf(h) }; }
      }
    }
    if (onProgress) onProgress(tries / expected);
    await new Promise(res => setTimeout(res, 0));
  }
}

// How many tries a second this phone does, measured once over about 200 ms.
export function rate() {
  const mid = sha256.create().update(preimage({ c: 'x'.repeat(64), sol: { slot: 1, hash: 'x'.repeat(44) } }));
  let n = 0; const t0 = performance.now();
  while (performance.now() - t0 < 200) for (let i = 0; i < 500; i++) mid.clone().update(nonceBytes(n++)).digest();
  return n / ((performance.now() - t0) / 1000);
}
export const secondsFor = (lvl, perSec) => Math.pow(2, PREFIX_BITS + lvl) / perSec;

// A Merkle root over press IDs (sorted, SHA-256 of pairs, an odd one carried up), for the explorer.
export function merkleRoot(ids) {
  let level = [...ids].sort().map(x => sha256(enc.encode(x)));
  if (!level.length) return '';
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) next.push(i + 1 < level.length ? sha256(new Uint8Array([...level[i], ...level[i + 1]])) : level[i]);
    level = next;
  }
  return idOf(level[0]);
}
export const commit = text => idOf(sha256(enc.encode(text)));
