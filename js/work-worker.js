/* hiu.sh proof-of-work worker, written for this project (v0.0.35).
   Runs the "hiu" search off the page, in a tight loop, so the screen never slows it down and a
   browser doesn't throttle it when the tab isn't in front. It uses its own SHA-256 (FIPS 180-4),
   checked against the noble library's SHA-256 on every press: the page recomputes the winning hash
   with noble before it's used (js/work.js), so a mistake here can't produce a bad press.
   The part of the record before the nonce is hashed once; each try only hashes the last block. */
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
  const { pre, lvl, start, bench } = e.data;
  const P = prepare(pre), limit = Math.pow(2, -(lvl || 0)) * 16777216;
  let n = start || 0, tries = 0, t0 = performance.now(), last = t0;
  for (;;) {
    const s = tryN(P, n);
    if (!bench && (s[0] >>> 14) === 0x218ae) { // 0x86, 0x2b, then the bits 10
      const after = ((s[0] & 0x3fff) << 10) | (s[1] >>> 22);
      if (after < limit) { postMessage({ n, tries: tries + 1, ms: performance.now() - t0 }); return; }
    }
    n++; tries++;
    if ((tries & 0xffff) === 0) {
      const now = performance.now();
      if (bench && now - t0 > 300) { postMessage({ rate: tries / ((now - t0) / 1000) }); return; }
      if (!bench && now - last > 100) { postMessage({ progress: tries }); last = now; }
    }
  }
};
