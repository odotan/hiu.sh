/* hiu.sh proof-of-work worker, written for this project (v0.0.35).
   Runs the "hiu" search off the page, in a tight loop, so the screen never slows it down and a
   browser doesn't throttle it when the tab isn't in front. It uses its own SHA-256 (FIPS 180-4),
   checked against the noble library's SHA-256 on every press: the page recomputes the winning hash
   with noble before it's used (js/work.js), so a mistake here can't produce a bad press.
   The part of the record before the nonce is hashed once; each try only hashes the last block.
   From v0.0.37 it also does the memory step (4 MB table and its Merkle tree) before the search. */
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const W = new Uint32Array(64);
function block(st, b, off) { // st: Uint32Array(8) in/out, b: Uint8Array, off: start of a 64-byte block
  for (let i = 0; i < 16; i++) { const j = off + i * 4; W[i] = (b[j] << 24) | (b[j + 1] << 16) | (b[j + 2] << 8) | b[j + 3]; }
  rounds(st);
}
function rounds(st) { // the 64 rounds over W[0..15], added into st
  for (let i = 16; i < 64; i++) {
    const x = W[i - 15], y = W[i - 2];
    const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
    const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
    W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
  }
  let a = st[0], bb = st[1], c = st[2], d = st[3], e = st[4], f = st[5], g = st[6], h = st[7];
  for (let i = 0; i < 64; i++) {
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const t2 = (S0 + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
    h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
  }
  st[0] = (st[0] + a) | 0; st[1] = (st[1] + bb) | 0; st[2] = (st[2] + c) | 0; st[3] = (st[3] + d) | 0;
  st[4] = (st[4] + e) | 0; st[5] = (st[5] + f) | 0; st[6] = (st[6] + g) | 0; st[7] = (st[7] + h) | 0;
}
// ---------- the memory step (v0.0.37); the rules are in js/work.js, which checks it with noble ----------
const MEM_LOG = 17, MEM_N = 1 << MEM_LOG, MEM_K = 6;
const PAD64 = new Uint32Array(16); PAD64[0] = 0x80000000; PAD64[15] = 512; // padding block of a 64-byte message
const hs = new Uint32Array(8);
function h64(dst, d, A, a, B, b) { // dst[d..d+8] = SHA-256(A[a..a+8] | B[b..b+8]), all as big-endian words
  for (let i = 0; i < 8; i++) { W[i] = A[a + i]; W[8 + i] = B[b + i]; }
  hs.set(IV); rounds(hs);
  for (let i = 0; i < 16; i++) W[i] = PAD64[i];
  rounds(hs);
  for (let i = 0; i < 8; i++) dst[d + i] = hs[i];
}
function shaBytes(bytes) { // SHA-256 of any bytes, as 8 words
  const len = bytes.length, total = Math.ceil((len + 9) / 64) * 64, buf = new Uint8Array(total);
  buf.set(bytes); buf[len] = 0x80; const bits = len * 8;
  buf[total - 5] = Math.floor(bits / 4294967296) & 255; buf[total - 4] = (bits >>> 24) & 255; buf[total - 3] = (bits >>> 16) & 255; buf[total - 2] = (bits >>> 8) & 255; buf[total - 1] = bits & 255;
  const out = new Uint32Array(IV); for (let o = 0; o < total; o += 64) block(out, buf, o); return out;
}
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function b64url(u8) { let s = ''; for (let i = 0; i < u8.length; i += 3) { const n = (u8[i] << 16) | ((u8[i + 1] || 0) << 8) | (u8[i + 2] || 0); s += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < u8.length ? B64[(n >> 6) & 63] : '') + (i + 2 < u8.length ? B64[n & 63] : ''); } return s; }
const wordsToBytes = (w, o, n) => { const b = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { const x = w[o + i]; b[i * 4] = x >>> 24; b[i * 4 + 1] = (x >>> 16) & 255; b[i * 4 + 2] = (x >>> 8) & 255; b[i * 4 + 3] = x & 255; } return b; };
// Fills the table and its Merkle tree; levels[0] is the table, levels[MEM_LOG] the root.
function memBuild(base) {
  const seed = shaBytes(base), levels = [new Uint32Array(MEM_N * 8)], T = levels[0];
  h64(T, 0, seed, 0, seed, 0);
  for (let i = 1; i < MEM_N; i++) { const j = (T[(i - 1) * 8] >>> 0) % i; h64(T, i * 8, T, (i - 1) * 8, T, j * 8); }
  for (let l = 0; l < MEM_LOG; l++) {
    const up = new Uint32Array((MEM_N >> (l + 1)) * 8), lo = levels[l];
    for (let i = 0; i < up.length / 8; i++) h64(up, i * 8, lo, i * 16, lo, i * 16 + 8);
    levels.push(up);
  }
  return levels;
}
function memProof(levels, hWords) { // the challenged entries and their Merkle paths, as bytes
  const T = levels[0], parts = [], path = idx => { for (let l = 0; l < MEM_LOG; l++, idx >>= 1) parts.push(wordsToBytes(levels[l], (idx ^ 1) * 8, 8)); };
  path(0);
  const kw = new Uint32Array(8), cw = new Uint32Array(8);
  for (let k = 0; k < MEM_K; k++) {
    kw[7] = k; h64(cw, 0, hWords, 0, kw, 0);
    const i = 1 + (cw[0] >>> 0) % (MEM_N - 1), j = (T[(i - 1) * 8] >>> 0) % i;
    parts.push(wordsToBytes(T, (i - 1) * 8, 8), wordsToBytes(T, j * 8, 8));
    path(i - 1); path(j); path(i);
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// Set up the search: the preimage's full blocks are hashed once; the tail (rest of the preimage, the
// 8-byte nonce and the padding) is one or two blocks, hashed per try.
function prepare(pre) {
  const total = pre.length + 8, full = Math.floor(pre.length / 64) * 64, mid = new Uint32Array(IV);
  for (let o = 0; o < full; o += 64) block(mid, pre, o);
  const restLen = total - full, tailLen = restLen + 9 <= 64 ? 64 : 128, tail = new Uint8Array(tailLen);
  tail.set(pre.subarray(full), 0); tail[restLen] = 0x80;
  const bits = total * 8; tail[tailLen - 4] = (bits >>> 24) & 255; tail[tailLen - 3] = (bits >>> 16) & 255; tail[tailLen - 2] = (bits >>> 8) & 255; tail[tailLen - 1] = bits & 255;
  return { mid, tail, at: restLen - 8 };
}
const st = new Uint32Array(8);
function tryN(P, n) { // the first 6 bytes of SHA-256(preimage | nonce n), as two numbers
  const t = P.tail, at = P.at, hi = Math.floor(n / 4294967296), lo = n >>> 0;
  t[at] = hi >>> 24; t[at + 1] = (hi >>> 16) & 255; t[at + 2] = (hi >>> 8) & 255; t[at + 3] = hi & 255;
  t[at + 4] = lo >>> 24; t[at + 5] = (lo >>> 16) & 255; t[at + 6] = (lo >>> 8) & 255; t[at + 7] = lo & 255;
  st.set(P.mid); block(st, t, 0); if (t.length === 128) block(st, t, 64);
  return st;
}
// "hiu" in base64url is the bits 100001 100010 101110: the hash starts 0x86 0x2b and then 10.
// A level asks for the next 24 bits, read as a number from 0 to 1, to be below 2^-level.
onmessage = e => {
  const { lvl, start, bench, mem } = e.data; let pre = e.data.pre, levels = null, m = '', memMs = 0;
  if (mem) { // the memory step first: its root goes into what the search hashes
    const t = performance.now(); levels = memBuild(pre); m = b64url(wordsToBytes(levels[MEM_LOG], 0, 8)); memMs = performance.now() - t;
    const tail = new TextEncoder().encode(m + '|'), full = new Uint8Array(pre.length + tail.length); full.set(pre); full.set(tail, pre.length); pre = full;
  }
  const P = prepare(pre), limit = Math.pow(2, -(lvl || 0)) * 16777216;
  let n = start || 0, tries = 0, t0 = performance.now(), last = t0;
  for (;;) {
    const s = tryN(P, n);
    if (!bench && (s[0] >>> 14) === 0x218ae) { // 0x86, 0x2b, then the bits 10
      const after = ((s[0] & 0x3fff) << 10) | (s[1] >>> 22);
      if (after < limit) {
        const out = { n, tries: tries + 1, ms: performance.now() - t0 };
        if (levels) { out.m = m; out.mp = b64url(memProof(levels, new Uint32Array(s))); out.memMs = memMs; }
        postMessage(out); return;
      }
    }
    n++; tries++;
    if ((tries & 0xffff) === 0) {
      const now = performance.now();
      if (bench && now - t0 > 300) { postMessage({ rate: tries / ((now - t0) / 1000) }); return; }
      if (!bench && now - last > 100) { postMessage({ progress: tries }); last = now; }
    }
  }
};
