// Checks the languages: node tools/lang.mjs
// Every sentence that hiu.sh can show has to be in every file of lang/, with the same {places} in it. It reads the pages and scripts themselves, so a new sentence can't be forgotten.
//   node tools/lang.mjs --list      writes all the English ones, one to a line
import { readFileSync, readdirSync } from 'fs';
const at = f => new URL('../' + f, import.meta.url), file = f => readFileSync(at(f), 'utf8'), dir = d => readdirSync(at(d));
// names, and what stays as it is in every language
const SAME = new Set(['hiu.sh', 'npub1…']);
const all = new Set(), add = t => { t = t?.replace(/\s+/g, ' ').trim(); if (t && /\p{L}/u.test(t) && !SAME.has(t)) all.add(t); };
const plain = t => t.replace(/&amp;/g, '&').replace(/&nbsp;/g, '\u00A0');
for (const f of ['index.html', 'explorer.html']) {
  const page = file(f).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');
  for (const m of page.matchAll(/<(\w+)([^>]*)>([^<]*)|<\/\w+>([^<]*)/g)) if (!/translate="no"/.test(m[2] || '')) add(plain(m[3] ?? m[4]));
  for (const m of page.matchAll(/\s(placeholder|aria-label|title|alt)="([^"]*)"/g)) add(plain(m[2]));
  add(/<meta name="description" content="([^"]*)"/.exec(page)?.[1]);
}
const text = /'((?:[^'\\\n]|\\.)*)'/g, read = t => t.replace(/\\(u([0-9a-f]{4})|.)/gi, (m, c, u) => u ? String.fromCharCode(parseInt(u, 16)) : c), every = t => { for (const m of t.matchAll(text)) add(read(m[1])); };
// in the scripts: LANG('…') and LANG(when ? '…' : '…'), the sentence and not what goes into it
for (const f of [...dir('js').map(f => 'js/' + f), 'lang/lang.js']) {
  const js = file(f);
  for (const m of js.matchAll(/\bLANG\(|\bsay\((?=')/g)) {
    let deep = 1, i = m.index + m[0].length, quote = ''; const from = i;
    for (; deep && i < js.length; i++) { const c = js[i]; if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; } else if (c === "'") quote = c; else if ('([{'.includes(c)) deep++; else if (')]}'.includes(c)) deep--; else if (c === ',' && deep === 1) break; }
    every(js.slice(from, i));
  }
}
// words that wait in a list until they are shown, and what can be wrong with a record
every(/const ISSUES = \{[\s\S]*?\n\};/.exec(file('js/game.js'))[0]);
const work = file('js/work.js'), PREFIX = /PREFIX = '(\w+)'/.exec(work)[1];
for (const m of (work + file('js/checkpoint.js')).matchAll(/reason: '([^']*)'(?: \+ (\w+))?/g)) if (m[2] !== 'why') add(m[1] + (m[2] ? PREFIX : ''));
for (const m of /function memCheck[\s\S]*?\n\}/.exec(work)[0].matchAll(/return '([^']+)'/g)) add('memory step: ' + m[1]);
if (process.argv[2] === '--list') { console.log([...all].join('\n')); process.exit(); }
let bad = 0;
const places = t => [...new Set(t.match(/\{\w+\}/g) || [])].sort().join();
for (const f of dir('lang').filter(f => /^[a-z]{2}\.js$/.test(f))) {
  let words; new Function('LANG', file('lang/' + f))({ words: w => { words = w; } });
  const gone = [...all].filter(t => !Object.hasOwn(words, t)), extra = Object.keys(words).filter(t => !all.has(t)), odd = Object.entries(words).filter(([k, t]) => !t || places(k) !== places(t)), tags = Object.entries(words).filter(([, t]) => /[<>]/.test(t));
  bad += gone.length + extra.length + odd.length + tags.length;
  console.log(`${f} ${Object.keys(words).length} of ${all.size}`); for (const [what, list] of [['missing', gone], ['not used any more', extra], ['its places differ', odd.map(o => o[0])], ['has < or >', tags.map(o => o[0])]]) for (const t of list) console.log(`  ${what}: ${t}`);
}
console.log(bad ? `${bad} BAD` : 'all good'); process.exit(bad ? 1 : 0);
