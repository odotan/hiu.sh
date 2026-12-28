/* hiu.sh key: a rhyming poem made on this device, which is turned into a 12-word BIP-39
   seed phrase and an Ethereum-style address.

   Poem to seed is exactly the phrase-to-seed app's way, with its default settings, so the same
   poem typed into that app gives the same 12 words:
     1. the poem is made lowercase, NFKD, with every run of spaces made one space, and trimmed
     2. PBKDF2-SHA256 with the fixed salt "hiu-phrase-v1" and 200,000 rounds gives 32 bytes
     3. the first 16 bytes are the entropy for 12 BIP-39 words
   The address is the first Ethereum address of those words (BIP-44 path m/44'/60'/0'/0/0, no
   passphrase), the same one the phrase-to-seed app shows for Ethereum.

   The poem is kept only in this browser's local storage for this site. */
import { entropyToMnemonic, mnemonicToSeedSync } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';
import { HDKey } from '@scure/bip32';
import { secp256k1 } from '@noble/curves/secp256k1';
import { keccak_256 } from '@noble/hashes/sha3';
import { keyFromWords, npub } from './nostr.js';

const KEY = 'hiush.key.v1';
const enc = new TextEncoder();
const $ = id => document.getElementById(id);
const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const makePoem = window.HIUSH_POEM(wordlist);

const normalise = t => t.normalize('NFKD').toLowerCase().replace(/\s+/g, ' ').trim();
async function poemToWords(poem) {
  const k = await crypto.subtle.importKey('raw', enc.encode(normalise(poem)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('hiu-phrase-v1'), iterations: 200000 }, k, 256);
  return entropyToMnemonic(new Uint8Array(bits).slice(0, 16), wordlist);
}
function ethAddress(words) {
  const priv = HDKey.fromMasterSeed(mnemonicToSeedSync(words)).derive("m/44'/60'/0'/0/0").privateKey;
  const lower = hex(keccak_256(secp256k1.getPublicKey(priv, false).slice(1)).slice(-20));
  const h = hex(keccak_256(enc.encode(lower)));
  let out = '0x';
  for (let i = 0; i < 40; i++) out += parseInt(h[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
  return out;
}

let me = null; // { poem, backedUp, words, address }
function load() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
function store() { try { localStorage.setItem(KEY, JSON.stringify({ poem: me.poem, backedUp: me.backedUp })); } catch (e) {} }
async function use(poem, backedUp) {
  const words = await poemToWords(poem);
  const nostr = keyFromWords(words);
  me = { poem, backedUp, words, address: ethAddress(words), nostr, npub: npub(nostr.pub) };
  store(); paint();
}
const lines = p => p.split(/  +|\n/).map(s => s.trim()).filter(Boolean);

// ---------- the Back up panel ----------
function paint() {
  if (!me) return;
  $('backup').classList.toggle('due', !me.backedUp);
  $('poem').replaceChildren(...lines(me.poem).map(l => Object.assign(document.createElement('p'), { textContent: l })));
  $('words').replaceChildren(...me.words.split(' ').map((w, i) => Object.assign(document.createElement('li'), { textContent: w, value: i + 1 })));
  $('addr').textContent = me.npub;
  $('ethAddr').textContent = me.address;
  $('state').textContent = me.backedUp ? LANG('You marked this poem as written down.') : LANG('Not backed up yet.');
}
function show(id) { for (const s of ['main', 'check', 'restore']) $('k-' + s).hidden = s !== id; }
function open() { show('main'); $('poemBox').classList.add('hidden'); $('words').hidden = true; $('sheet').hidden = false; }
function close() { $('sheet').hidden = true; }
async function copy(text, btn) {
  const was = btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = LANG('Copied'); }
  catch (e) { btn.textContent = LANG('Copy blocked here'); }
  setTimeout(() => { btn.textContent = was; }, 1600);
}
let checkLine = 0;
$('backup').onclick = open;
$('k-close').onclick = close;
$('sheet').onclick = e => { if (e.target === $('sheet')) close(); };
$('reveal').onclick = () => $('poemBox').classList.remove('hidden');
$('copyPoem').onclick = e => copy(lines(me.poem).join('\n'), e.currentTarget);
$('showWords').onclick = () => { $('words').hidden = !$('words').hidden; };
$('copyAddr').onclick = e => copy(me.npub, e.currentTarget);
$('wrote').onclick = () => {
  const ls = lines(me.poem);
  checkLine = Math.floor(Math.random() * ls.length);
  $('checkQ').textContent = LANG('What is the last word of line {n} of your poem?', { n: num(checkLine + 1) });
  $('checkA').value = ''; $('checkMsg').textContent = '';
  show('check'); $('checkA').focus();
};
$('checkGo').onclick = () => {
  const want = normalise(lines(me.poem)[checkLine]).split(' ').pop();
  if (normalise($('checkA').value) === want) { me.backedUp = true; store(); paint(); show('main'); $('state').textContent = LANG('Backed up. Keep the paper somewhere safe.'); }
  else $('checkMsg').textContent = LANG('That isn\'t it. Check your paper and try again.');
};
$('checkBack').onclick = () => show('main');
$('useSaved').onclick = () => { $('restoreA').value = ''; $('restoreMsg').textContent = ''; $('restoreGo').dataset.sure = ''; show('restore'); };
$('restoreBack').onclick = () => show('main');
$('restoreGo').onclick = async () => {
  const text = $('restoreA').value.trim();
  if (normalise(text).split(' ').length < 6) { $('restoreMsg').textContent = LANG('Type the whole poem, every line.'); return; }
  if (!me.backedUp && !$('restoreGo').dataset.sure) {
    $('restoreGo').dataset.sure = '1';
    $('restoreMsg').textContent = LANG('The poem on this device isn\'t backed up and will be replaced for good. Tap again to go ahead.');
    return;
  }
  await use(text.replace(/\n+/g, '  '), true);
  location.reload(); // start again with the new key
};

// ---------- start ----------
(async () => {
  const saved = load();
  if (saved && saved.poem) await use(saved.poem, !!saved.backedUp);
  else await use(makePoem(), false);
  window.HIUSH_KEY = { pub: me.nostr.pub, priv: me.nostr.priv, npub: me.npub };
  document.dispatchEvent(new Event('hiush:key'));
})();
