/* hiu.sh: a small Nostr client, written for this project.
   - NIP-06: the Nostr key comes from the 12 seed words (path m/44'/1237'/0'/0/0)
   - NIP-01: events, ids and Schnorr signatures; NIP-19: npub addresses
   - NIP-44 v2: encryption (ChaCha20 + HMAC-SHA256, keys from HKDF), checked against the official test vectors
   - NIP-59: gift wraps (the data is sealed and signed by the sender, then wrapped with a one-time key)
   - NIP-40: every gift wrap carries an expiry stamp
   - NIP-09: the receiver asks relays to delete a gift wrap once it is delivered
   It uses only the pinned noble and scure libraries in the external folder. */
import { secp256k1, schnorr } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha256';
import { hmac } from '@noble/hashes/hmac';
import { extract as hkdfExtract, expand as hkdfExpand } from '@noble/hashes/hkdf';
import { chacha20 } from '@noble/ciphers/chacha';
import { bech32, base64 } from '@scure/base';
import { HDKey } from '@scure/bip32';
import { mnemonicToSeedSync } from '@scure/bip39';

const enc = new TextEncoder(), dec = new TextDecoder();
export const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
export const unhex = h => Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16)));
const concat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const now = () => Math.floor(Date.now() / 1000);

// ---------- keys and addresses ----------
export function keyFromWords(words) {
  const priv = HDKey.fromMasterSeed(mnemonicToSeedSync(words)).derive("m/44'/1237'/0'/0/0").privateKey;
  return { priv, pub: hex(schnorr.getPublicKey(priv)) };
}
export const shortId = text => hex(sha256(enc.encode(text))).slice(0, 16);
export const npub = pubHex => bech32.encode('npub', bech32.toWords(unhex(pubHex)), 1000);
export function parseAddress(text) { // npub1... or 64 hex characters, gives hex or null
  const t = text.trim().replace(/^nostr:/, '');
  if (/^[0-9a-f]{64}$/i.test(t)) return t.toLowerCase();
  try { const d = bech32.decode(t, 1000); if (d.prefix === 'npub') { const b = bech32.fromWords(d.words); if (b.length === 32) return hex(b); } } catch (e) {}
  return null;
}
export const validPub = h => { try { secp256k1.ProjectivePoint.fromHex('02' + h); return true; } catch (e) { return false; } };

// ---------- NIP-01 events ----------
function eventId(e) { return hex(sha256(enc.encode(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content])))); }
export function sign(e, priv) {
  const ev = { ...e, pubkey: hex(schnorr.getPublicKey(priv)) };
  ev.id = eventId(ev);
  ev.sig = hex(schnorr.sign(ev.id, priv));
  return ev;
}
export function verify(e) {
  try { return e.id === eventId(e) && schnorr.verify(e.sig, e.id, e.pubkey); } catch (err) { return false; }
}

// ---------- NIP-44 v2 ----------
export function conversationKey(priv, pubHex) {
  const shared = secp256k1.getSharedSecret(priv, '02' + pubHex).subarray(1, 33);
  return hkdfExtract(sha256, shared, enc.encode('nip44-v2'));
}
function messageKeys(ck, nonce) {
  const k = hkdfExpand(sha256, ck, nonce, 76);
  return { key: k.subarray(0, 32), nonce: k.subarray(32, 44), mac: k.subarray(44, 76) };
}
export function paddedLen(n) {
  if (n <= 32) return 32;
  const next = 1 << (Math.floor(Math.log2(n - 1)) + 1);
  const chunk = next <= 256 ? 32 : next / 8;
  return chunk * (Math.floor((n - 1) / chunk) + 1);
}
export function encrypt(text, ck, nonce = rand(32)) {
  const p = enc.encode(text);
  if (p.length < 1 || p.length > 65535) throw new Error('bad length');
  const padded = new Uint8Array(2 + paddedLen(p.length));
  padded[0] = p.length >> 8; padded[1] = p.length & 255; padded.set(p, 2);
  const k = messageKeys(ck, nonce);
  const ct = chacha20(k.key, k.nonce, padded);
  return base64.encode(concat([2], nonce, ct, hmac(sha256, k.mac, concat(nonce, ct))));
}
export function decrypt(payload, ck) {
  const d = base64.decode(payload);
  if (d.length < 99 || d.length > 65603 || d[0] !== 2) throw new Error('unknown version or length');
  const nonce = d.subarray(1, 33), ct = d.subarray(33, d.length - 32), mac = d.subarray(d.length - 32);
  const k = messageKeys(ck, nonce);
  const want = hmac(sha256, k.mac, concat(nonce, ct));
  let diff = 0; for (let i = 0; i < 32; i++) diff |= want[i] ^ mac[i];
  if (diff) throw new Error('bad mac');
  const padded = chacha20(k.key, k.nonce, ct);
  const n = (padded[0] << 8) | padded[1];
  if (n < 1 || padded.length !== 2 + paddedLen(n)) throw new Error('bad padding');
  return dec.decode(padded.subarray(2, 2 + n));
}

// ---------- NIP-59 gift wraps ----------
export const DATA_KIND = 2026; // hiu.sh game data inside the seal; chat apps don't show it as text
// The public record of each press (proof of work, block stamps, link to the last press heard), signed
// by a one-time key so it can't be tied to a player. Tagged t=hiush so the explorer can find them all.
export const PRESS_KIND = 2027;
export function pressEvent(rec, expiresAt) {
  return sign({ created_at: now(), kind: PRESS_KIND, tags: [['t', 'hiush'], ['expiration', String(expiresAt)]], content: JSON.stringify(rec) }, rand(32));
}
// A checkpoint of the presses heard over 1,000 Solana blocks (js/checkpoint.js), also signed by a
// one-time key. The w tag names its window, so a checkpoint for a window can be looked up.
export const CHECK_KIND = 2028;
export function checkpointEvent(c, expiresAt) {
  return sign({ created_at: now(), kind: CHECK_KIND, tags: [['t', 'hiush'], ['w', String(c.w)], ['expiration', String(expiresAt)]], content: JSON.stringify(c) }, rand(32));
}
export function wrap(data, priv, toPub, expiresAt) {
  const me = hex(schnorr.getPublicKey(priv));
  const rumor = { pubkey: me, created_at: now(), kind: DATA_KIND, tags: [['p', toPub]], content: JSON.stringify(data) };
  rumor.id = eventId(rumor);
  const exp = ['expiration', String(expiresAt)];
  const seal = sign({ created_at: now(), kind: 13, tags: [exp], content: encrypt(JSON.stringify(rumor), conversationKey(priv, toPub)) }, priv);
  const once = rand(32);
  return sign({ created_at: now(), kind: 1059, tags: [['p', toPub], exp], content: encrypt(JSON.stringify(seal), conversationKey(once, toPub)) }, once);
}
export function unwrap(w, priv) {
  if (!verify(w) || w.kind !== 1059) throw new Error('bad wrap');
  const seal = JSON.parse(decrypt(w.content, conversationKey(priv, w.pubkey)));
  if (!verify(seal) || seal.kind !== 13) throw new Error('bad seal');
  const rumor = JSON.parse(decrypt(seal.content, conversationKey(priv, seal.pubkey)));
  if (rumor.pubkey !== seal.pubkey) throw new Error('sender mismatch');
  const exp = Number((w.tags.find(t => t[0] === 'expiration') || [])[1] || 0);
  return { from: seal.pubkey, at: rumor.created_at, kind: rumor.kind, data: rumor.kind === DATA_KIND ? JSON.parse(rumor.content) : null, expires: exp };
}
export const deletion = (wrapId, priv) => sign({ created_at: now(), kind: 5, tags: [['e', wrapId], ['k', '1059']], content: '' }, priv);

// ---------- relays ----------
export const RELAYS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom'];
// Some relays only hand gift wraps to their recipient after the phone proves who it is (NIP-42),
// so the pool answers a relay's AUTH challenge with a signed kind 22242 event, then asks again.
// onOk(eventId, relayUrl, accepted, message) reports what each relay said about each event sent.
export function pool(onEvent, onStatus, priv, onOk) {
  const conns = new Map(); let filter = null;
  // Events a relay hasn't answered OK yet, kept per relay across reconnects and sent again on every
  // new connection: a phone that slept can have a socket that looks open but is dead, and an event
  // sent into it would otherwise be lost (Ofir, 2026-12-23: both sides stuck pressed after sleep).
  const unacked = new Map(RELAYS.map(u => [u, new Map()]));
  const status = () => onStatus && onStatus([...conns.values()].filter(c => c.ws.readyState === 1).length, RELAYS.length);
  const req = () => { const f = typeof filter === 'function' ? filter() : filter; return JSON.stringify(['REQ', 'hiush', ...(Array.isArray(f) ? f : [f])]); }; // one filter or several
  function open(url) {
    let ws;
    try { ws = new WebSocket(url); } catch (e) { return; }
    const c = { ws, url, wait: [], sent: new Map(), authId: null, authed: false };
    conns.set(url, c);
    ws.onopen = () => { status(); if (filter) ws.send(req()); c.wait = []; for (const m of unacked.get(url).values()) ws.send(m); };
    ws.onmessage = m => {
      let d; try { d = JSON.parse(m.data); } catch (e) { return; }
      if (d[0] === 'EVENT' && d[2]) { try { onEvent(d[2], url); } catch (e) {} }
      else if (d[0] === 'AUTH' && typeof d[1] === 'string' && priv) {
        const ev = sign({ created_at: now(), kind: 22242, tags: [['relay', url], ['challenge', d[1]]], content: '' }, priv);
        c.authId = ev.id; ws.send(JSON.stringify(['AUTH', ev]));
      } else if (d[0] === 'OK') {
        const msg = String(d[3] || '');
        if (d[1] === c.authId) { // signed in: ask again for what this relay held back
          c.authed = !!d[2];
          if (d[2]) { if (filter) ws.send(req()); for (const [id, s] of c.sent) if (s.retry) { s.retry = false; ws.send(s.msg); } }
          return;
        }
        const s = c.sent.get(d[1]);
        if (s && !d[2] && /^auth-required/.test(msg) && !c.authed) { s.retry = true; return; }
        unacked.get(url).delete(d[1]);
        if (onOk) onOk(d[1], url, !!d[2], msg);
      } else if (d[0] === 'CLOSED' && d[1] === 'hiush' && /^auth-required/.test(String(d[2] || ''))) {
        /* the relay asks for AUTH first; the REQ is sent again once it is done */
      }
    };
    ws.onclose = () => { status(); if (conns.get(url) === c) setTimeout(() => { if (conns.get(url) === c) open(url); }, 5000 + Math.random() * 5000); };
    ws.onerror = () => {};
  }
  RELAYS.forEach(open);
  return {
    subscribe(f) { filter = f; this.filterFn = f; for (const c of conns.values()) if (c.ws.readyState === 1) c.ws.send(req()); },
    publish(ev) {
      const msg = JSON.stringify(['EVENT', ev]);
      for (const c of conns.values()) {
        c.sent.set(ev.id, { msg, retry: false });
        if (c.sent.size > 200) c.sent.delete(c.sent.keys().next().value);
        const u = unacked.get(c.url); u.set(ev.id, msg); if (u.size > 50) u.delete(u.keys().next().value);
        if (c.ws.readyState === 1) c.ws.send(msg);
      }
      return ev.id;
    },
    // After the phone wakes, open every connection again (sockets often die silently in sleep), which
    // also asks each relay again for anything sent while asleep and resends what wasn't confirmed.
    wake() {
      for (const [url, c] of conns) { conns.delete(url); try { c.ws.onclose = null; c.ws.close(); } catch (e) {} open(url); }
      status();
    },
  };
}
