/* hiu.sh OpenTimestamps client, written for this project (v0.0.36).
   OpenTimestamps (opentimestamps.org) is a free, open-source service: public calendar servers
   collect hashes, put one combined hash into a Bitcoin transaction a few times a day and pay its fee
   themselves. A stamp proves a hash existed before that Bitcoin block, and anyone can check it
   against Bitcoin alone, without trusting the calendars.

   This file writes and reads the standard .ots proof format (the same files opentimestamps.org and
   the `ots` command line tool use), so every proof made here can also be checked there:
     stamp(digest)   send a 32-byte hash to several calendars; gives a .ots proof, pending at first
     upgrade(proof)  ask the calendars for the Bitcoin part once it exists (a few hours later)
     verify(proof)   follow the proof's steps and check each Bitcoin block's Merkle root on
                     mempool.space or blockstream.info
   Only the operations the public calendars use are supported (SHA-256, append, prepend, reverse,
   hexlify); a proof with any other operation is reported, not guessed at. */
import { sha256 } from '@noble/hashes/sha256';
import { hex, unhex } from './nostr.js';

export const CALENDARS = ['https://a.pool.opentimestamps.org', 'https://b.pool.opentimestamps.org', 'https://a.pool.eternitywall.com', 'https://ots.btc.catallaxy.com'];
// The pools above hand each hash on to these calendars, and a pending proof names one of them; only
// these are asked for the finished part (the default list of the opentimestamps client).
const UPGRADE = [...CALENDARS, 'https://alice.btc.calendar.opentimestamps.org', 'https://bob.btc.calendar.opentimestamps.org', 'https://finney.calendar.eternitywall.com', 'https://btc.calendar.catallaxy.com'];
const MAGIC = Uint8Array.from([0x00, 0x4f, 0x70, 0x65, 0x6e, 0x54, 0x69, 0x6d, 0x65, 0x73, 0x74, 0x61, 0x6d, 0x70, 0x73, 0x00, 0x00, 0x50, 0x72, 0x6f, 0x6f, 0x66, 0x00, 0xbf, 0x89, 0xe2, 0xe8, 0x84, 0xe8, 0x92, 0x94]);
const PENDING = '83dfe30d2ef90c8e', BITCOIN = '0588960d73d71901';
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const b64 = u => btoa(String.fromCharCode(...u));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// ---------- reading and writing ----------
function reader(b) {
  let i = 0;
  const r = {
    u8() { if (i >= b.length) throw new Error('proof ends too soon'); return b[i++]; },
    bytes(n) { if (i + n > b.length) throw new Error('proof ends too soon'); const o = b.slice(i, i + n); i += n; return o; },
    uint() { let v = 0, s = 0, x; do { x = r.u8(); v += (x & 0x7f) * 2 ** s; s += 7; } while (x & 0x80); return v; },
    varbytes() { return r.bytes(r.uint()); },
    get done() { return i === b.length; },
  };
  return r;
}
const putUint = v => { const o = []; do { let x = v % 128; v = Math.floor(v / 128); if (v) x |= 0x80; o.push(x); } while (v); return Uint8Array.from(o); };
const putBytes = b => cat(putUint(b.length), b);
// A timestamp is a tree: each node is a list of items, each item an operation (with the node below
// it) or an attestation (pending at a calendar, or in a Bitcoin block).
function readNode(r, depth = 0) {
  if (depth > 256) throw new Error('proof too deep');
  const items = [], one = tag => {
    if (tag === 0x00) { items.push({ att: hex(r.bytes(8)), payload: r.varbytes() }); return; }
    const it = { op: tag };
    if (tag === 0xf0 || tag === 0xf1) it.arg = r.varbytes();
    else if (![0x08, 0xf2, 0xf3].includes(tag)) throw new Error('operation 0x' + tag.toString(16) + ' is not supported here');
    it.child = readNode(r, depth + 1); items.push(it);
  };
  let tag = r.u8();
  while (tag === 0xff) { one(r.u8()); tag = r.u8(); }
  one(tag);
  return items;
}
function writeNode(items) {
  const parts = [];
  items.forEach((it, k) => {
    if (k < items.length - 1) parts.push(Uint8Array.of(0xff));
    if (it.att) parts.push(Uint8Array.of(0x00), unhex(it.att), putBytes(it.payload));
    else parts.push(Uint8Array.of(it.op), ...(it.arg ? [putBytes(it.arg)] : []), writeNode(it.child));
  });
  return cat(...parts);
}
function apply(op, arg, msg) {
  if (op === 0xf0) return cat(msg, arg);
  if (op === 0xf1) return cat(arg, msg);
  if (op === 0x08) return sha256(msg);
  if (op === 0xf2) return msg.slice().reverse();
  if (op === 0xf3) return new TextEncoder().encode(hex(msg));
  throw new Error('unsupported operation');
}
export function parse(proof) { // the .ots file as base64 -> { digest, items }
  const r = reader(unb64(proof));
  const m = r.bytes(MAGIC.length);
  if (hex(m) !== hex(MAGIC)) throw new Error('not an OpenTimestamps proof');
  if (r.uint() !== 1) throw new Error('unknown proof version');
  if (r.u8() !== 0x08) throw new Error('only SHA-256 proofs are used here');
  const digest = r.bytes(32), items = readNode(r);
  if (!r.done) throw new Error('extra bytes after the proof');
  return { digest, items };
}
export const serialize = p => b64(cat(MAGIC, putUint(1), Uint8Array.of(0x08), p.digest, writeNode(p.items)));
// Every attestation in the proof, with the message it attests to.
function walk(items, msg, out = []) {
  for (const it of items) {
    if (it.att) out.push({ it, msg, att: it.att, payload: it.payload });
    else walk(it.child, apply(it.op, it.arg, msg), out);
  }
  return out;
}
const pendingUrl = payload => new TextDecoder().decode(reader(payload).varbytes());

// ---------- talking to the calendars ----------
// The calendars answer browsers directly (they allow any site), and nothing here needs an account.
function fetchT(url, opts = {}, ms = 10000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  return fetch(url, { ...opts, signal: c.signal, cache: 'no-store' }).finally(() => clearTimeout(t));
}
const ACCEPT = { accept: 'application/vnd.opentimestamps.v1' };
export async function stamp(digest) { // digest: 32 bytes; gives the .ots proof as base64, or null
  const answers = await Promise.allSettled(CALENDARS.map(async u => {
    const r = await fetchT(u + '/digest', { method: 'POST', headers: { ...ACCEPT, 'content-type': 'application/x-www-form-urlencoded' }, body: digest });
    if (!r.ok) throw new Error(r.status);
    return readNode(reader(new Uint8Array(await r.arrayBuffer())));
  }));
  const items = answers.filter(a => a.status === 'fulfilled').flatMap(a => a.value);
  return items.length ? serialize({ digest, items }) : null;
}
// Asks each calendar whose part is still pending for the finished part. Gives the new proof (or the
// same one) and how many parts are now in Bitcoin.
export async function upgrade(proof) {
  const p = parse(proof); let changed = false;
  for (const a of walk(p.items, p.digest)) {
    if (a.att !== PENDING) continue;
    const url = pendingUrl(a.payload);
    if (!UPGRADE.includes(url.replace(/\/$/, ''))) continue; // only the calendars named above are asked
    try {
      const r = await fetchT(url.replace(/\/$/, '') + '/timestamp/' + hex(a.msg), { headers: ACCEPT });
      if (!r.ok) continue; // still pending (404)
      const add = readNode(reader(new Uint8Array(await r.arrayBuffer())));
      if (walk(add, a.msg).some(x => x.att === BITCOIN)) { a.it.att = null; a.it.replace = add; changed = true; }
    } catch (e) {}
  }
  if (changed) { // the finished part takes the place of the pending note
    const fix = items => items.flatMap(it => it.replace ? it.replace : it.att === null ? [] : [it.att ? it : { ...it, child: fix(it.child) }]);
    p.items = fix(p.items);
  }
  return changed ? serialize(p) : proof;
}

// ---------- checking against Bitcoin ----------
const BTC_APIS = ['https://mempool.space/api', 'https://blockstream.info/api'];
const roots = new Map(); // height -> Merkle root as stored in the block header
async function merkleRootAt(h) {
  if (roots.has(h)) return roots.get(h);
  for (const u of BTC_APIS) {
    try {
      const hash = (await (await fetchT(u + '/block-height/' + h)).text()).trim();
      const b = await (await fetchT(u + '/block/' + hash)).json();
      if (b && b.merkle_root) { const v = hex(unhex(b.merkle_root).reverse()); roots.set(h, v); return v; }
    } catch (e) {}
  }
  return null;
}
// Gives { ok, digest, bitcoin: [{ height, ok }], pending: [calendar], error }.
// ok is true when at least one Bitcoin block's Merkle root matches the proof.
export async function verify(proof, digest) {
  try {
    const p = parse(proof);
    if (digest && hex(p.digest) !== hex(digest)) return { ok: false, error: 'the proof is for another hash' };
    const out = { ok: false, digest: hex(p.digest), bitcoin: [], pending: [] };
    for (const a of walk(p.items, p.digest)) {
      if (a.att === PENDING) out.pending.push(pendingUrl(a.payload));
      else if (a.att === BITCOIN) {
        const height = reader(a.payload).uint(), root = await merkleRootAt(height);
        const ok = root !== null && a.msg.length === 32 && hex(a.msg) === root;
        out.bitcoin.push({ height, ok, unread: root === null }); if (ok) out.ok = true;
      }
    }
    return out;
  } catch (e) { return { ok: false, error: e.message }; }
}
export const fileOf = proof => new Blob([unb64(proof)], { type: 'application/octet-stream' }); // to save as a .ots file
