/* hiu.sh checkpoints, written for this project (v0.0.36). Used by both the app and the explorer.
   Ofir's design (2026-12-23): every 1,000 Solana blocks (about 7 minutes) anyone running hiu.sh
   can post a checkpoint of the presses heard in those blocks, and everything is stamped free with
   OpenTimestamps. No one is in charge and nothing costs money: whichever open app gets there first
   posts it, after a random wait so they don't all post at once, and only if nobody has yet.

   A checkpoint is a public Nostr event (kind 2028, tag t=hiush, signed by a one-time key) holding:
     w     the window: Solana blocks w*1000 up to w*1000+999
     ids   the IDs of the valid presses heard whose Solana block falls in that window, sorted
     root  their Merkle root (the same root the explorer shows for each Bitcoin block)
     prev  the root of the checkpoint before it that this app heard, so checkpoints form a chain
     sol   the latest Solana block when it was made: it was made after that block
     ots   an OpenTimestamps proof of the root: it existed before a Bitcoin block (pending for the
           first few hours, then finished by whoever checks it)
   Anyone can check a checkpoint: the root must be the Merkle root of its IDs, and every ID must be a
   press with valid "hiu" proof of work in that window. Two apps that heard different presses post
   different checkpoints; the explorer shows where they disagree.

   The Solana memo that the points research names (about $0.0003 each) needs a funded wallet, so it
   isn't posted for now; the Solana block hash in each checkpoint ties it to Solana's clock for free. */
import { base64url } from '@scure/base';
import * as W from './work.js';
import * as OTS from './ots.js';

export const KIND = 2028, SPAN = 1000, GRACE = 150; // 150 Solana blocks, about a minute, for late presses
export const windowOf = slot => Math.floor(slot / SPAN);
const digestOf = root => base64url.decode(root + '='.repeat((4 - root.length % 4) % 4));

export function check(c) { // c: a checkpoint's content; gives { ok, reason }
  if (!c || c.v !== 1 || !Number.isSafeInteger(c.w) || !Array.isArray(c.ids) || typeof c.root !== 'string') return { ok: false, reason: 'not a checkpoint' };
  if (!c.ids.length) return { ok: false, reason: 'no presses' };
  if (c.ids.some((x, i) => typeof x !== 'string' || (i && c.ids[i - 1] >= x))) return { ok: false, reason: 'IDs not sorted or repeated' };
  if (W.merkleRoot(c.ids) !== c.root) return { ok: false, reason: 'root does not match its IDs' };
  if (c.n !== c.ids.length) return { ok: false, reason: 'count does not match' };
  return { ok: true };
}
export const verifyStamp = c => c.ots ? OTS.verify(c.ots, digestOf(c.root)) : Promise.resolve({ ok: false, error: 'no stamp' });
export const upgradeStamp = c => c.ots ? OTS.upgrade(c.ots) : Promise.resolve(null);
export const stampId = id => OTS.stamp(digestOf(id)); // a press ID is base64url of its 32-byte hash
export const verifyId = (proof, id) => OTS.verify(proof, digestOf(id));

// The volunteer: call tick() every few seconds with what this app knows.
//   slot()       the latest Solana block, or 0
//   sol()        { slot, hash } of the latest Solana block read
//   pressesIn(w) the IDs of valid presses heard with their Solana block in window w
//   known(w)     true once a checkpoint for window w has been heard
//   prev()       the root of the newest checkpoint heard, or ''
//   publish(c)   sends the checkpoint content
// listeningSince is the Solana block when this app started listening: it only checkpoints a window
// it heard from the start (presses from the hour before opening are read from the relays too).
export function volunteer(o) {
  const done = new Set(); let timer = 0;
  return function tick() {
    const s = o.slot(); if (!s || timer) return;
    const w = windowOf(s) - 1;
    if (s < (w + 1) * SPAN + GRACE || done.has(w) || o.known(w)) return;
    const ids = o.pressesIn(w); if (!ids.length) { done.add(w); return; }
    timer = setTimeout(async () => {
      timer = 0;
      if (o.known(w) || done.has(w)) return;
      done.add(w);
      const list = [...new Set(o.pressesIn(w))].sort(), root = W.merkleRoot(list);
      let ots = null; try { ots = await OTS.stamp(digestOf(root)); } catch (e) {}
      if (o.known(w)) return; // someone else posted while the stamp was made
      const sol = o.sol();
      o.publish({ v: 1, w, from: w * SPAN, to: w * SPAN + SPAN - 1, n: list.length, ids: list, root, prev: o.prev() || '', sol: sol && { slot: sol.slot, hash: sol.hash }, ots });
    }, 5000 + Math.random() * 85000);
  };
}
