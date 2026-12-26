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

   Checking a press is one hash.

   The memory step (v0.0.37, record version 2). Before the "hiu" search, the phone fills a table of
   131,072 entries of 32 bytes (4 MB), each the hash of the entry before it and of an earlier entry
   that the one before it points to, so it has to be built in order and kept whole:
     seed = SHA-256(the record's text before the memory root)
     T[0] = H(seed, seed);  T[i] = H(T[i-1], T[j]) with j = (first 4 bytes of T[i-1]) mod i
   where H(a, b) is SHA-256 of the 64 bytes a|b. The table's Merkle root (pairs hashed with H, up to
   one root) goes into the record as m, so the "hiu" search hashes it too. Once the search has found
   its hash h, 6 entries are picked from h (entry i = 1 + (first 4 bytes of H(h, k)) mod 131071, for
   k = 0..5), so they can't be known before the work is done. The record carries those entries, the
   ones they were made from and their Merkle paths (mp, about 14 KB), plus the path of T[0]. Checking
   is about 330 hashes instead of rebuilding 4 MB: each picked entry must be the hash of the two
   before it, every path must lead to m, and T[0] must come from this record's seed. A phone that
   skipped part of the table, or built it for another record, fails a check unless it is very lucky,
   and each new try costs it the whole "hiu" search again. This follows the Merkle tree proof idea
   (MTP, Biryukov and Khovratovich, 2016), kept small; like MTP it can be shortcut by trading time
   for memory, so it adds a wait and a memory cost but doesn't guarantee one. */
import { sha256 } from '@noble/hashes/sha256';
import { base64url } from '@scure/base';

export const PREFIX = 'hiu';
export const PREFIX_BITS = 18; // 3 base64 characters, 6 bits each
const enc = new TextEncoder();

// The record's text before the memory root: what the memory table is built from.
export function base(r) {
  const s = r.sol || {}, e = r.eth || {}, b = r.btc || {};
  return enc.encode([r.v === 2 ? 'hiush2' : 'hiush1', r.c, r.prev || '', Number(r.lvl || 0).toFixed(1),
    s.slot ?? '', s.hash || '', e.n ?? '', e.hash || '', b.h ?? '', b.hash || ''].join('|') + '|');
}
export function preimage(r) { // everything the search hashes before the nonce
  return r.v === 2 ? enc.encode(new TextDecoder().decode(base(r)) + (r.m || '') + '|') : base(r);
}
const nonceBytes = n => { const a = new Uint8Array(8); const dv = new DataView(a.buffer); dv.setUint32(0, Math.floor(n / 4294967296)); dv.setUint32(4, n >>> 0); return a; };
const idOf = h => base64url.encode(h).replace(/=+$/, '');

// The 24 bits right after the prefix, as a number from 0 to 1: a level asks for this to be below 2^-level.
const after = h => (((h[2] & 0x3f) << 18) | (h[3] << 10) | (h[4] << 2) | (h[5] >> 6)) / 16777216;
const meets = (h, lvl) => after(h) < Math.pow(2, -lvl);
const prefixOk = h => h[0] === 0x86 && h[1] === 0x2b && (h[2] >> 6) === 2; // base64url "hiu" = 100001 100010 101110

export function check(r) { // r: the public record; gives { ok, id, reason, mem }
  try {
    if (!r || typeof r.c !== 'string' || !Number.isSafeInteger(r.n) || r.n < 0) return { ok: false, reason: 'bad record' };
    if (r.v === 2 && (typeof r.m !== 'string' || typeof r.mp !== 'string')) return { ok: false, reason: 'memory step missing' };
    const h = sha256.create().update(preimage(r)).update(nonceBytes(r.n)).digest(), id = idOf(h);
    if (r.id && r.id !== id) return { ok: false, id, reason: 'ID does not match the hash' };
    if (!id.startsWith(PREFIX) || !prefixOk(h)) return { ok: false, id, reason: 'does not start with ' + PREFIX };
    if (!meets(h, Number(r.lvl || 0))) return { ok: false, id, reason: 'not enough work for its level' };
    if (r.v === 2) { const why = memCheck(r, h); if (why) return { ok: false, id, reason: 'memory step: ' + why }; }
    return { ok: true, id, mem: r.v === 2 };
  } catch (e) { return { ok: false, reason: 'bad record' }; }
}

// ---------- the memory step, checked with noble (see the top of this file) ----------
export const MEM_LOG = 17, MEM_N = 1 << MEM_LOG, MEM_K = 6;
const H = (a, b) => { const x = new Uint8Array(64); x.set(a); x.set(b, 32); return sha256(x); };
const u32 = b => ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
const kBytes = k => { const b = new Uint8Array(32); b[31] = k; return b; };
const unb64u = t => base64url.decode(t + '='.repeat((4 - t.length % 4) % 4));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
function memCheck(r, h) { // gives '' when it holds, or what failed
  let root, p; try { root = unb64u(r.m); p = unb64u(r.mp); } catch (e) { return 'unreadable'; }
  if (root.length !== 32 || p.length !== 32 * MEM_LOG + MEM_K * 32 * (2 + 3 * MEM_LOG)) return 'wrong size';
  let o = 0; const take = () => { const x = p.subarray(o, o + 32); o += 32; return x; };
  const climb = (leaf, idx) => { let x = leaf; for (let l = 0; l < MEM_LOG; l++, idx >>= 1) { const sib = take(); x = idx & 1 ? H(sib, x) : H(x, sib); } return same(x, root); };
  const seed = sha256(base(r));
  if (!climb(H(seed, seed), 0)) return 'its first entry is not from this record';
  for (let k = 0; k < MEM_K; k++) {
    const i = 1 + u32(H(h, kBytes(k))) % (MEM_N - 1), a = take().slice(), b = take().slice(), j = u32(a) % i;
    if (!climb(a, i - 1) || !climb(b, j)) return 'an entry is not in its table';
    if (!climb(H(a, b), i)) return 'an entry is not the hash of the two before it';
  }
  return '';
}
// The same table built here with noble, for browsers without workers (slower).
function memBuildHere(r) {
  const seed = sha256(base(r)), T = new Array(MEM_N); T[0] = H(seed, seed);
  for (let i = 1; i < MEM_N; i++) T[i] = H(T[i - 1], T[u32(T[i - 1]) % i]);
  const levels = [T]; for (let l = 0; l < MEM_LOG; l++) { const lo = levels[l], up = []; for (let i = 0; i < lo.length; i += 2) up.push(H(lo[i], lo[i + 1])); levels.push(up); }
  return levels;
}
function memProofHere(levels, h) {
  const parts = [], path = idx => { for (let l = 0; l < MEM_LOG; l++, idx >>= 1) parts.push(levels[l][idx ^ 1]); }, T = levels[0];
  path(0);
  for (let k = 0; k < MEM_K; k++) { const i = 1 + u32(H(h, kBytes(k))) % (MEM_N - 1), j = u32(T[i - 1]) % i; parts.push(T[i - 1], T[j]); path(i - 1); path(j); path(i); }
  const out = new Uint8Array(parts.length * 32); parts.forEach((x, n) => out.set(x, n * 32)); return idOf(out);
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
      const out = { ...r, n: m.n, ...(r.v === 2 ? { m: m.m, mp: m.mp } : {}) }, c = check(out);
      if (m.memMs) lastMemMs = m.memMs;
      if (c.ok) { if (onProgress) onProgress(1); resolve({ ...out, id: c.id }); }
      else resolve(mineHere(r, onProgress)); // should never happen: noble disagreed, so search here
    };
    w.onerror = () => { w.terminate(); resolve(mineHere(r, onProgress)); };
    w.postMessage({ pre: r.v === 2 ? base(r) : preimage(r), mem: r.v === 2, lvl, start: Math.floor(Math.random() * 1e9) });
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
export let lastMemMs = 0; // how long the memory step took on this device the last time
export async function mineHere(r, onProgress) {
  let levels = null;
  if (r.v === 2) { const t = performance.now(); levels = memBuildHere(r); r = { ...r, m: idOf(levels[MEM_LOG][0]) }; lastMemMs = performance.now() - t; }
  const mid = sha256.create().update(preimage(r)), lvl = Number(r.lvl || 0);
  const expected = Math.pow(2, PREFIX_BITS + lvl);
  let n = Math.floor(Math.random() * 1e9), tries = 0;
  for (;;) {
    const t0 = performance.now();
    while (performance.now() - t0 < 16) {
      for (let i = 0; i < 500; i++, n++, tries++) {
        const h = mid.clone().update(nonceBytes(n)).digest();
        if (h[0] === 0x86 && h[1] === 0x2b && (h[2] >> 6) === 2 && meets(h, lvl)) { if (onProgress) onProgress(1); return { ...r, n, id: idOf(h), ...(levels ? { mp: memProofHere(levels, h) } : {}) }; }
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
