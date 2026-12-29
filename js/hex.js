// hiu.sh hex grid. Plain JavaScript, no libraries.
// Layout ported from the ANY.network iOS app (HexLayout.swift, HexagonShape.swift,
// GridPriorityManager.swift): pointy-top hexagons in offset rows, odd rows
// indented half a cell, row step 3/4 of the cell height, spacing 8, rings around you.
{

const SQ3 = Math.sqrt(3);
const W = 85;               // cell step across (iOS cellSize width)
const S = W / SQ3;          // hexagon circumradius, about 49
const ROW = 1.5 * S;        // row step = 3/4 of the cell height
const RINGS = 5;            // sockets drawn: you plus 5 rings (91 places)
const R_SOCK = S - 3, R_CAP = S - 7.5, R_IN = S - 7;
const HOLD_MS = 380, MOVE_PX = 8, MIN_K = 0.3, MAX_K = 2.5;
const NS = 'http://www.w3.org/2000/svg';
const KEY = 'hiush.grid.v1';


const $ = id => document.getElementById(id);
const svg = $('board'), world = $('world'), defs = $('defs');
const gSock = $('sockets'), gGlow = $('glows'), gCells = $('cells'), gDrag = $('drag');
$('ver').textContent = window.PAGE_VERSION || '';
svg.setAttribute('aria-label', LANG('Hex grid of people'));

// ---------- geometry ----------
function hexPath(r, cr) { // rounded pointy-top hexagon centred on 0,0
  const v = [];
  for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 90); v.push([r * Math.cos(a), r * Math.sin(a)]); }
  let d = '';
  for (let i = 0; i < 6; i++) {
    const p = v[(i + 5) % 6], c = v[i], n = v[(i + 1) % 6];
    const t = cr / r; // corner cut as a share of the edge (edge length = r)
    const a = [c[0] + (p[0] - c[0]) * t, c[1] + (p[1] - c[1]) * t];
    const b = [c[0] + (n[0] - c[0]) * t, c[1] + (n[1] - c[1]) * t];
    d += (i ? 'L' : 'M') + a[0].toFixed(2) + ' ' + a[1].toFixed(2) + 'Q' + c[0].toFixed(2) + ' ' + c[1].toFixed(2) + ' ' + b[0].toFixed(2) + ' ' + b[1].toFixed(2);
  }
  return d + 'Z';
}
const key = (r, c) => r + ',' + c;
function axialToOffset(q, r) { return [r, q + (r - (r & 1)) / 2]; } // [row, col], odd rows indented
function centre(row, col) { return [W * (col + 0.5 * (row & 1)), ROW * row]; }
function pointToOffset(x, y) {
  let q = (SQ3 / 3 * x - y / 3) / S, r = (2 / 3 * y) / S, s = -q - r;
  let rq = Math.round(q), rr = Math.round(r), rs = Math.round(s);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs; else if (dr > ds) rr = -rq - rs;
  return axialToOffset(rq, rr);
}
// Places in rings around the centre, in priority order, like GridPriorityManager:
// each ring starts on the left and goes round clockwise.
function spiral(rings) {
  const out = [[0, 0]], dirs = [[1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1]];
  for (let k = 1; k <= rings; k++) {
    let q = -k, r = 0;
    for (const [dq, dr] of dirs) for (let i = 0; i < k; i++) { out.push(axialToOffset(q, r)); q += dq; r += dr; }
  }
  return out;
}
const SLOTS = spiral(RINGS);
const SLOT_SET = new Set(SLOTS.map(([r, c]) => key(r, c)));

// ---------- shared paint ----------
function el(name, attrs, parent) {
  const e = document.createElementNS(NS, name);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
function grad(id, type, stops, attrs) {
  const g = el(type, Object.assign({ id }, attrs || {}), defs);
  for (const [o, c] of stops) el('stop', { offset: o, 'stop-color': c }, g);
}
const PATH_SOCK = hexPath(R_SOCK, 9), PATH_FLOOR = hexPath(R_SOCK - 4, 8);
const PATH_CAP = hexPath(R_CAP, 8), PATH_SHEEN = hexPath(R_CAP - 5, 6);
const PATH_IN = hexPath(R_IN, 8);
const V = { x1: 0, y1: 0, x2: 0, y2: 1 };
grad('sockWall', 'linearGradient', [[0, '#07060a'], [0.55, '#15131c'], [1, '#3a3548']], V);
grad('sheen', 'linearGradient', [[0, '#ffffff55'], [0.38, '#ffffff12'], [0.5, '#ffffff00']], V);
// The top is a low dome, like a bubble in bubble wrap: light where it bulges up, darker toward the rim.
grad('dome', 'radialGradient', [[0, '#ffffff2e'], [0.35, '#ffffff0a'], [0.7, '#00000000'], [1, '#00000059']], { cx: .44, cy: .36, r: .72 });
grad('spec', 'radialGradient', [[0, '#ffffffb0'], [0.5, '#ffffff30'], [1, '#ffffff00']]);
// The name is printed on a sticker under the plastic, so it takes the dome's light too.
grad('ink', 'linearGradient', [[0, '#ffffffd8'], [0.55, '#ffffffa8'], [1, '#ffffff70']], V);
grad('rim', 'linearGradient', [[0, '#ffffff80'], [0.45, '#ffffff14'], [0.75, '#00000020'], [1, '#00000090']], V);
const clip = el('clipPath', { id: 'sockClip' }, defs); el('path', { d: PATH_IN }, clip);
// A pressed button sits below the plate, so its light only shows inside its own hole.
const hole = el('clipPath', { id: 'holeClip' }, defs); el('path', { d: PATH_SOCK }, hole);
const capClip = el('clipPath', { id: 'capClip' }, defs); el('path', { d: PATH_CAP }, capClip);
const made = new Set();
function paint(id, h, sat) { // gradients for one light colour
  if (made.has(id)) return; made.add(id);
  grad('off-' + id, 'linearGradient', [[0, `hsl(${h} ${sat * .3}% 36%)`], [1, `hsl(${h} ${sat * .32}% 19%)`]], V);
  grad('on-' + id, 'radialGradient', [[0, `hsl(${h} ${sat}% 94%)`], [0.32, `hsl(${h} ${sat}% 74%)`], [0.8, `hsl(${h} ${sat * .95}% 55%)`], [1, `hsl(${h} ${sat * .9}% 42%)`]], { cx: .5, cy: .44, r: .62 });
  grad('glow-' + id, 'radialGradient', [[0, `hsl(${h} ${sat}% 66% / .7)`], [0.62, `hsl(${h} ${sat}% 62% / .45)`], [1, `hsl(${h} ${sat}% 60% / 0)`]]);
}

// ---------- state ----------
// Real people you added by their hiu.sh address are kept in their own list.
const PEOPLE_KEY = 'hiush.people.v1';
let added = [];
try {
  // v0.0.7: start again from an empty grid with only you; people come from Add. Done once.
  if (!localStorage.getItem('hiush.fresh.v7')) {
    ['hiush.people.v1', 'hiush.games.v1', KEY].forEach(k => localStorage.removeItem(k));
    localStorage.setItem('hiush.fresh.v7', '1');
    localStorage.setItem('hiush.since', String(Math.floor(Date.now() / 1000))); // older HiUs on the relays stay ignored
  }
  added = JSON.parse(localStorage.getItem(PEOPLE_KEY) || '[]').filter(q => q && q.pub);
} catch (e) {}
const hueOf = pub => parseInt(pub.slice(0, 6), 16) % 360;
const people = [{ id: 'me', name: LANG('You'), h: 45, sat: 35, me: true }]
  .concat(added.map(q => ({ id: 'k' + q.pub.slice(0, 16), name: q.name, pub: q.pub, h: hueOf(q.pub), sat: 100 })));
let saved = null;
try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
const at = new Map();   // "row,col" -> person
function place(p, r, c) { p.r = r; p.c = c; at.set(key(r, c), p); }
function initialLayout() {
  at.clear();
  people.forEach((p, i) => place(p, SLOTS[i][0], SLOTS[i][1]));
}
initialLayout();
if (saved && saved.pos) {
  // Everyone goes back where they were; anyone new, or on a taken spot, takes the next free place.
  at.clear();
  const later = [];
  for (const p of people) {
    const pos = saved.pos[p.id];
    if (pos && SLOT_SET.has(key(...pos)) && !at.has(key(...pos))) place(p, ...pos); else later.push(p);
  }
  for (const p of later) { const free = SLOTS.find(([r, c]) => !at.has(key(r, c))); if (free) place(p, ...free); }
  // Early test saves did not store you (you were always on then).
  const on = new Set(saved.on || []); people.forEach(p => { p.on = on.has(p.id) || (!!p.me && saved.v !== 2); });
} else people.forEach(p => { p.on = !!p.me; });
function save() {
  const kept = people.filter(p => !p.demo); // demo buttons are never saved
  const pos = {}; kept.forEach(p => { pos[p.id] = [p.r, p.c]; });
  try { localStorage.setItem(KEY, JSON.stringify({ v: 2, pos, on: kept.filter(p => p.on).map(p => p.id) })); } catch (e) {}
}

// ---------- drawing ----------
const sockEls = new Map();
for (const [r, c] of SLOTS) {
  const [x, y] = centre(r, c);
  const g = el('g', { class: 'sock', transform: `translate(${x} ${y})` }, gSock);
  el('path', { class: 'wall', d: PATH_SOCK }, g);
  el('path', { class: 'floor', d: PATH_FLOOR, transform: 'translate(0 2)' }, g);
  sockEls.set(key(r, c), g);
}
// ---------- labels: names or emoji ----------
const EMOJI = ['😀','😎','🥳','🤠','👻','🐶','🐱','🦊','🐼','🐸','🐙','🦄','🐝','🦋','🐢','🐬','🌵','🌻','🍄','🌈','🔥','⭐','🌙','❄️','🍉','🍓','🍕','🍩','🍦','☕','⚽','🏀','🎸','🎧','🎲','🎈','🎁','🚀','🚲','⛵','🏝️','🗿','💎','🔑','💡','📷','🧩','🪁','🍀','🌊','🐳','🦁','🐯','🐨','🦉','🐧','🍋','🥑','🌶️','🎯'];
const hashOf = s => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const emojiOf = p => p.emoji || EMOJI[hashOf(p.pub || p.id) % EMOJI.length];
let labelMode = 'names';
try { labelMode = localStorage.getItem('hiush.labels') === 'emoji' ? 'emoji' : 'names'; } catch (e) {}
// The names the app gives by itself are kept as they always were, and shown in the reader's language.
function nameOf(p) {
  const code = /^new (\w{4})$/.exec(p.name);
  return code ? LANG('new {code}', { code: code[1] }) : p.name === 'friend' ? LANG('friend') : p.name;
}
const showCount = () => { $('count').textContent = LANG('{n} on', { n: num(people.filter(q => q.on).length) }); };
function showLabel(p) {
  if (p.note) return;
  const emo = p.demo || labelMode === 'emoji';
  p.el.name.textContent = emo ? emojiOf(p) : nameOf(p);
  p.el.name.classList.toggle('emo', emo);
  p.el.name.classList.toggle('joined', /[\u0590-\u0DFF]/.test(p.el.name.textContent)); // with room between the letters, Safari writes Hebrew and Arabic backwards here
}

function build(p) {
  paint(p.id === 'me' ? 'me' : 'h' + p.h, p.h, p.sat);
  const pid = p.me ? 'me' : 'h' + p.h;
  const glow = el('g', { class: 'glow', 'clip-path': 'url(#holeClip)' }, gGlow); // lights its own hole and nothing past its edge
  el('circle', { r: S * 1.15, fill: `url(#glow-${pid})` }, glow);
  const g = el('g', { class: 'cell', 'data-id': p.id }, gCells);
  g.style.setProperty('--ink-on', `hsl(${p.h} ${p.sat * .6}% 16%)`);
  const btn = el('g', { class: 'btn' }, g);
  const sh1 = el('path', { class: 'shadow', d: PATH_CAP, fill: '#00000040', transform: 'translate(0 9) scale(1.06)' }, btn);
  const sh2 = el('path', { class: 'shadow', d: PATH_CAP, fill: '#00000055', transform: 'translate(0 5)' }, btn);
  const cap = el('g', { class: 'cap' }, btn);
  const side = el('path', { class: 'side', d: PATH_CAP, fill: `hsl(${p.h} ${p.sat * .25}% 9%)`, transform: 'translate(0 6)' }, cap);
  el('path', { class: 'face-off', d: PATH_CAP, fill: `url(#off-${pid})` }, cap);
  const faceOn = el('path', { class: 'face-on', d: PATH_CAP, fill: `url(#on-${pid})` }, cap);
  // the clock sweep while Ethereum blocks are counted (see setSweep), under the sticker
  const sweep = el('path', { class: 'sweep', 'clip-path': 'url(#capClip)', d: '' }, cap);
  // the sticker: the name (or an emoji), slightly squashed toward the rim as if it follows the dome
  const label = el('g', { class: 'label', transform: 'translate(0 -1) scale(1 .94)' }, cap);
  const name = el('text', { class: 'name' }, label);
  const pts = el('text', { class: 'pts', y: 18 }, label); // points while a game with them runs, filled in by js/game.js
  const note = el('text', { class: 'note', y: -22 }, label); // a short note above the name ("gave 5", "got 22"), points stay shown
  // the plastic over it: dome shading, a soft highlight, the sheen and the rim
  el('path', { class: 'dome', d: PATH_CAP, fill: 'url(#dome)' }, cap);
  el('ellipse', { class: 'spec', cx: -S * .28, cy: -S * .42, rx: S * .34, ry: S * .17, fill: 'url(#spec)', transform: 'rotate(-18)' }, cap);
  el('path', { class: 'sheen', d: PATH_SHEEN, fill: 'url(#sheen)', transform: 'translate(0 -2)' }, cap);
  el('path', { d: PATH_CAP, fill: 'none', stroke: 'url(#rim)', 'stroke-width': 1.4 }, cap);
  // shadow the socket's top edge throws onto a pressed-in button
  const ins = el('g', { class: 'ins', 'clip-path': 'url(#sockClip)' }, btn);
  el('path', { d: PATH_IN, fill: 'none', stroke: '#000', 'stroke-opacity': .32, 'stroke-width': 14, transform: 'translate(0 6)' }, ins);
  el('path', { d: PATH_IN, fill: 'none', stroke: '#000', 'stroke-opacity': .45, 'stroke-width': 5, transform: 'translate(0 2.5)' }, ins);
  p.g = g; p.glow = glow;
  p.el = { cap, fade: [sh1, sh2, side], ins, faceOn, pts, name, label, sweep, note };
  showLabel(p);
  p.v = { x: 0, y: 0, ty: -4, s: 1, on: 0, glow: 0 };
  p.anim = {};
  setOn(p, p.on, true);
  for (const k in p.anim) { p.v[k] = p.anim[k].to; } p.anim = {}; // start exactly in place
  moveTo(p, ...centre(p.r, p.c), false);
}

// ---------- motion ----------
// Chrome draws the whole grid a fraction of a pixel off while any CSS transition is running inside
// the SVG, so every hexagon wobbled when one was pressed. So all movement is drawn frame by frame
// from here instead, and each frame is a still picture that Chrome draws in the same place.
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = {
  lin: t => t,
  in: t => t * t,
  out: t => 1 - (1 - t) * (1 - t) * (1 - t),
  back: t => { const c = 2.4, u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; }, // small overshoot, like a button springing out
};
const moving = new Set(); let rafId = 0;
function animate(p, k, to, ms, ease) {
  if (REDUCED || !ms || !p.v) { p.v[k] = to; delete p.anim[k]; draw(p); return; }
  if (p.anim[k] && p.anim[k].to === to) return;
  if (!p.anim[k] && p.v[k] === to) return;
  p.anim[k] = { from: p.v[k], to, t0: performance.now(), ms, ease };
  moving.add(p);
  if (!rafId) rafId = requestAnimationFrame(frame);
}
function frame(now) {
  for (const p of moving) {
    let busy = false;
    for (const k in p.anim) {
      const a = p.anim[k], t = Math.min(1, (now - a.t0) / a.ms);
      p.v[k] = a.from + (a.to - a.from) * a.ease(t);
      if (t >= 1) { p.v[k] = a.to; delete p.anim[k]; } else busy = true;
    }
    draw(p);
    if (!busy) moving.delete(p);
  }
  rafId = moving.size ? requestAnimationFrame(frame) : 0;
}
function draw(p) {
  const v = p.v, e = p.el;
  e.cap.setAttribute('transform', `translate(0 ${v.ty.toFixed(2)}) scale(${v.s.toFixed(4)})`);
  for (const f of e.fade) f.style.opacity = (1 - v.on).toFixed(3);
  e.ins.style.opacity = e.faceOn.style.opacity = v.on.toFixed(3);
  p.glow.style.opacity = Math.max(v.glow, p.pulse || 0).toFixed(3);
  p.g.style.transform = p.glow.style.transform = `translate(${v.x.toFixed(2)}px,${v.y.toFixed(2)}px)`;
}
// The button's shape follows its state: off stands up, on sits below the panel, and a finger on it
// pushes it a little further in.
function refresh(p) {
  const ty = p.on ? (p.squish ? 2.5 : 1.5) : (p.squish ? -1.5 : -4);
  const sc = p.on ? (p.squish ? .95 : .965) : (p.squish ? .985 : 1);
  const [ms, ease] = p.squish ? [40, EASE.out] : p.on ? [60, EASE.in] : [130, EASE.back];
  animate(p, 'ty', ty, ms, ease); animate(p, 's', sc, ms, ease);
  animate(p, 'on', p.on ? 1 : 0, 70, EASE.lin);
  animate(p, 'glow', p.on ? 1 : 0, 180, EASE.lin);
}
function setSquish(p, on) { if (p.squish !== on) { p.squish = on; refresh(p); } }
function moveTo(p, x, y, anim) {
  if (anim) { animate(p, 'x', x, 360, EASE.out); animate(p, 'y', y, 360, EASE.out); }
  else { delete p.anim.x; delete p.anim.y; p.v.x = x; p.v.y = y; draw(p); }
}
function setOn(p, on, quiet) {
  on = !!on; // always true or false, so the look and the state can't disagree
  p.on = on;
  p.g.classList.toggle('on', on);
  refresh(p);
  if (!quiet) { buzz(on ? 12 : 6); save(); }
  onPeople();
  showCount();
}
function buzz(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} }
const byId = new Map(people.map(p => [p.id, p]));
people.forEach(build);

// Used by js/game.js: who is on the grid, and adding a real person by their address.
window.HIUSH_GRID = {
  carrying: () => !!drag,
  people, nameOf,
  setOn(p, on, quiet) { setOn(p, on, quiet); },
  popOpen, popClose, popRect,
  me: () => people.find(q => q.me),
  // A slow breathing light under a hexagon that's out (off): the other player's points are counting.
  setWaiting(p, on) {
    on = !!on; if (!!p.waiting === on) return;
    p.waiting = on;
    if (on) waiting.add(p); else { waiting.delete(p); p.pulse = 0; draw(p); }
    if (waiting.size && !pulseTimer) pulseTimer = setInterval(pulse, 50);
  },
  setNote(p, text) { // a short note on its own line above the name, or null to clear it; name and points stay
    if ((p.note || null) === (text || null) || !p.el) return;
    p.note = text || null;
    p.el.note.textContent = p.note || '';
  },
  setCounter(p, v) { setCounter(p, v); },
  setSweep(p, t0, ms) { setSweep(p, t0, ms); },
  setProgress(p, f) { // the proof of work filling the button, one sixth at a time (null clears it)
    if (!p.el) return;
    if (f === null || f === undefined) { if (!p.sweep) p.el.sweep.setAttribute('d', ''); return; }
    sweeping.delete(p); p.sweep = null;
    p.el.sweep.setAttribute('d', sweepPath(Math.min(1, Math.max(1 / 6, Math.ceil(Math.min(f, 0.999) * 6) / 6))));
  },
  setLabel(p, text) { if (p.el && p.el.pts.textContent !== text) p.el.pts.textContent = text; },
  onTap: null, // js/game.js sets this: a tap on a real person's hexagon is a move in the game with them
  addPerson(pub, name) {
    const id = 'k' + pub.slice(0, 16);
    if (byId.has(id)) return byId.get(id);
    const free = SLOTS.find(([r, c]) => !at.has(key(r, c)));
    if (!free) return null;
    const p = { id, name, pub, h: hueOf(pub), sat: 100, on: false };
    people.push(p); byId.set(id, p); place(p, ...free); build(p);
    added.push({ pub, name });
    try { localStorage.setItem(PEOPLE_KEY, JSON.stringify(added)); } catch (e) {}
    save(); onPeople();
    return p;
  },
};
const waiting = new Set(); let pulseTimer = 0;
function pulse() {
  if (!waiting.size) { clearInterval(pulseTimer); pulseTimer = 0; return; }
  const t = performance.now() / 1000;
  for (const p of waiting) { p.pulse = REDUCED ? 0.25 : 0.12 + 0.18 * (0.5 - 0.5 * Math.cos(t * 2 * Math.PI / 2.4)); draw(p); }
}
// ---------- the counter: number drums, like an old electricity meter ----------
// Each digit sits on its own drum turning on a level axle, so a new number rolls up from below.
// Only the digits that change roll, and 9 rolls on round to 0. Drawn frame by frame (no CSS
// transitions inside the grid, see "motion" above).
const DW = 9, DH = 15, ROLL_MS = 260;
const rolling = new Set(); let rollRaf = 0;
function counterBuild(p, n) {
  const o = p.odo || (p.odo = { g: el('g', { class: 'odo', transform: 'translate(0 18)' }, p.el.label), d: [] });
  while (o.g.firstChild) o.g.firstChild.remove();
  o.d = [];
  const w = n * DW, x0 = -w / 2;
  for (let i = 0; i < n; i++) {
    const x = x0 + i * DW + DW / 2;
    const dg = el('g', { transform: `translate(${x} 0)` }, o.g);
    const cid = 'odc-' + p.id + '-' + i;
    const cp = el('clipPath', { id: cid }, dg); el('rect', { x: -DW / 2 + .5, y: -DH / 2, width: DW - 1, height: DH, rx: 2 }, cp);
    const win = el('g', { 'clip-path': `url(#${cid})` }, dg);
    const strip = el('g', {}, win);
    for (let k = 0; k <= 10; k++) el('text', { class: 'odo-d', y: k * DH }, strip).textContent = num(k % 10);
    o.d.push({ strip, pos: 0, from: 0, to: 0, t0: 0 });
  }
  o.n = n; o.v = null;
}
function setCounter(p, v) {
  if (!p.el) return;
  // While the counter runs, the whole sticker moves up a little and your total points stay under the
  // counter, so you always see them.
  if (v === null || v === undefined) { if (p.odo) p.odo.g.style.display = 'none'; p.el.pts.setAttribute('y', 18); p.el.label.setAttribute('transform', 'translate(0 -1) scale(1 .94)'); return; }
  p.el.pts.setAttribute('y', 33); p.el.label.setAttribute('transform', 'translate(0 -6) scale(1 .94)');
  const s = String(Math.max(0, Math.floor(v)));
  if (!p.odo || p.odo.n !== s.length) counterBuild(p, s.length);
  const o = p.odo; o.g.style.display = '';
  if (o.v === s) return;
  const now = performance.now();
  s.split('').forEach((ch, i) => {
    const d = o.d[i], want = +ch, have = Math.round(d.to) % 10;
    if (o.v === null) { d.pos = d.from = d.to = want; d.strip.style.transform = `translateY(${-want * DH}px)`; return; }
    if (have === want) return;
    d.from = d.pos % 10; d.to = want > d.from ? want : want + 10; // always roll upward; 9 goes on to 0
    if (d.to - d.from > 10) d.to -= 10;
    d.t0 = now; rolling.add(d);
  });
  o.v = s;
  if (rolling.size && !rollRaf) rollRaf = requestAnimationFrame(rollFrame);
}
function rollFrame(now) {
  for (const d of rolling) {
    const t = REDUCED ? 1 : Math.min(1, (now - d.t0) / ROLL_MS), e = 1 - (1 - t) * (1 - t);
    d.pos = d.from + (d.to - d.from) * e;
    if (t >= 1) { d.pos = d.to % 10; rolling.delete(d); }
    d.strip.style.transform = `translateY(${(-d.pos * DH).toFixed(2)}px)`;
  }
  rollRaf = rolling.size ? requestAnimationFrame(rollFrame) : 0;
}
// ---------- the clock sweep ----------
// While Ethereum blocks are counted, the button fills like an app downloading on iOS: a slice grows
// from the centre, clockwise from the top, and goes all the way round in 12 seconds (one sixth of
// the hexagon every 2 seconds), then starts again with the next block.
const sweeping = new Set(); let sweepTimer = 0;
function sweepPath(f) {
  if (f <= 0) return '';
  const R = S * 1.2;
  if (f >= 0.999) return `M0 ${-R}A${R} ${R} 0 1 1 0 ${R}A${R} ${R} 0 1 1 0 ${-R}Z`;
  const a = f * 2 * Math.PI, x = (R * Math.sin(a)).toFixed(2), y = (-R * Math.cos(a)).toFixed(2);
  return `M0 0L0 ${-R}A${R} ${R} 0 ${f > 0.5 ? 1 : 0} 1 ${x} ${y}Z`;
}
function sweepTick() {
  if (!sweeping.size) { clearInterval(sweepTimer); sweepTimer = 0; return; }
  const now = Date.now();
  for (const p of sweeping) p.el.sweep.setAttribute('d', sweepPath(((now - p.sweep.t0) % p.sweep.ms) / p.sweep.ms));
}
function setSweep(p, t0, ms) { // t0: when the current round started (ms), or null to stop
  if (!p.el) return;
  if (t0 === null || t0 === undefined) { if (p.sweep) { p.sweep = null; sweeping.delete(p); p.el.sweep.setAttribute('d', ''); } return; }
  p.sweep = { t0, ms: ms || 12000 }; sweeping.add(p);
  if (!sweepTimer) sweepTimer = setInterval(sweepTick, 40);
}
function onPeople() { document.dispatchEvent(new Event('hiush:people')); }

// ---------- pop-ups: the grid zooms into one hexagon ----------
// Two zoom levels, to play with:
//   close: the hexagon's socket fills about 90% of the screen width, and the edges of the hexagons
//          on its left and right still show.
//   loose: the grid zooms in less; the hexagon grows to fill the width and pushes the hexagons on its
//          left and right off the screen, so only the ones above and below (top left, top right,
//          bottom left, bottom right) show around it.
// The pop-up's own buttons are drawn on that hexagon by js/pop.js.
const POP = { close: { cell: 0.9, panel: 0.9 }, loose: { cell: 0.58, panel: 0.96 } };
let popSaved = null, popHome = null, popRow = [], camRaf = 0;
function popRect(p, mode) {
  const z = POP[mode] || POP.close, across = SQ3 * R_SOCK;           // socket width, flat side to flat side
  let cellW = innerWidth * z.cell, panelW = innerWidth * z.panel;
  const fit = (innerHeight * 0.86) * SQ3 / 2;                          // keep the hexagon's height on screen
  if (panelW > fit) { cellW *= fit / panelW; panelW = fit; }
  return { nk: cellW / across, w: panelW, h: panelW * 2 / SQ3, cx: innerWidth / 2, cy: innerHeight / 2 + 10 };
}
function camTo(goal, rowGoal, ms, done) {
  cancelAnimationFrame(camRaf);
  const from = { tx, ty, k }, t0 = performance.now();
  const rows = popRow.map(o => ({ o, from: o.cur, to: rowGoal(o) }));
  const step = now => {
    const t = REDUCED ? 1 : Math.min(1, (now - t0) / ms), e = EASE.out(t);
    tx = from.tx + (goal.tx - from.tx) * e; ty = from.ty + (goal.ty - from.ty) * e;
    k = Math.exp(Math.log(from.k) + (Math.log(goal.k) - Math.log(from.k)) * e); // zoom at an even pace
    apply();
    for (const r of rows) { r.o.cur = r.from + (r.to - r.from) * e; r.o.set(r.o.cur); }
    if (t < 1) camRaf = requestAnimationFrame(step); else { camRaf = 0; done && done(); }
  };
  camRaf = requestAnimationFrame(step);
}
function popOpen(p, mode, done) {
  if (!popSaved) popSaved = camRaf && popHome ? popHome : { tx, ty, k }; // opening while the last one still closes
  const r = popRect(p, mode), [x, y] = centre(p.r, p.c);
  // hexagons and empty sockets in the same row, which the loose level pushes out
  if (!popRow.length) {
    for (const q of people) if (q !== p && q.r === p.r) {
      const bx = centre(q.r, q.c)[0], dir = Math.sign(q.c - p.c);
      popRow.push({ dir, cur: 0, set: d => { q.v.x = bx + d; draw(q); } });
    }
    for (const [kk, g] of sockEls) {
      const [sr, sc] = kk.split(',').map(Number);
      if (sr !== p.r || sc === p.c) continue;
      const [sx, sy] = centre(sr, sc), dir = Math.sign(sc - p.c);
      popRow.push({ dir, cur: 0, set: d => g.setAttribute('transform', `translate(${(sx + d).toFixed(1)} ${sy})`) });
    }
  }
  const push = mode === 'loose' ? innerWidth / r.nk : 0;
  camTo({ tx: r.cx - x * r.nk, ty: r.cy - y * r.nk, k: r.nk }, o => o.dir * push, 380, done);
  return r;
}
function popClose() {
  if (!popSaved) return;
  const goal = popHome = popSaved; popSaved = null;
  camTo(goal, () => 0, 320, () => { popRow = []; popHome = null; });
}


// ---------- view: pan and zoom ----------
let tx = 0, ty = 0, k = 1;
// Whole pixels for the view's offset, so the grid never shifts by a fraction of a pixel when a button moves.
function apply() { world.setAttribute('transform', `translate(${Math.round(tx)} ${Math.round(ty)}) scale(${k})`); clearTimeout(viewTimer); viewTimer = setTimeout(saveView, 300); }
// The view (where you've panned and zoomed, and which hexagon a double tap zoomed into) is kept for
// this tab, so a reload for a new version lands on exactly the same view.
let viewTimer = 0;
function saveView() {
  try { sessionStorage.setItem('hiush.view', JSON.stringify({ tx, ty, k, w: innerWidth, h: innerHeight, dz: typeof dz !== 'undefined' ? dz : null })); } catch (e) {}
}
window.HIUSH_SAVE_VIEW = saveView;
function centreView() {
  const small = window.HIUSH_MODE === 'in'; // inside another page there is little room: closer, and clear of the buttons below
  k = Math.max(MIN_K, Math.min(1, innerWidth / (W * (small ? 3.6 : 6.2)), innerHeight / (ROW * (small ? 4.6 : 7.2))));
  tx = innerWidth / 2; ty = innerHeight / 2 + (small ? -20 : 20); apply();
}
centreView();
function zoomAt(x, y, nk) {
  nk = Math.max(MIN_K, Math.min(MAX_K, nk));
  tx = x - (x - tx) * nk / k; ty = y - (y - ty) * nk / k; k = nk; apply();
}
const toWorld = (x, y) => [(x - tx) / k, (y - ty) / k];

// ---------- input ----------
// Every finger is tracked on its own, so quick taps with several fingers each count.
// A tap switches its button the moment the finger lifts. Holding still on a button
// picks it up for dragging. Moving a finger more than a few pixels pans instead,
// and two moving fingers pinch to zoom.
const pts = new Map(); // pointerId -> {x, y, x0, y0, p, moved, timer}
let drag = null;       // the finger that carries a button
let pinch = null;      // {a, b, d0, k0, wx, wy}
let target = null;     // socket under a dragged button
let ghost = null;      // the copy of the button that follows the finger

function hideHint() { $('hint').classList.add('gone'); }
new ResizeObserver(() => { $('hint').style.bottom = $('tools').offsetHeight + 4 + 'px'; }).observe($('tools')); // above the buttons, however many rows they take
svg.addEventListener('contextmenu', e => e.preventDefault());
svg.addEventListener('pointerdown', e => {
  hideHint();
  try { svg.setPointerCapture(e.pointerId); } catch (_) {}
  const cell = e.target.closest && e.target.closest('.cell');
  const p = cell ? byId.get(cell.dataset.id) : null;
  const f = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, p, moved: false, timer: 0 };
  pts.set(e.pointerId, f);
  if (p && !drag) {
    setSquish(p, true);
    f.timer = setTimeout(() => startDrag(f), HOLD_MS);
  }
});
function stopTap(f) {
  clearTimeout(f.timer);
  if (f.p) setSquish(f.p, false);
  f.moved = true;
}
function startDrag(f) {
  if (f.moved || drag || pinch || !pts.has(f.id)) return;
  for (const o of pts.values()) if (o !== f) return; // only with one finger down
  const p = f.p;
  setSquish(p, false);
  drag = f;
  // The finger stays on the original button, which is left where it is (moving it in
  // the page would make some phones drop the touch). A copy follows the finger.
  ghost = p.g.cloneNode(true);
  ghost.classList.add('lift');
  ghost.querySelectorAll('.shadow').forEach(x => { x.style.opacity = '1'; });
  gDrag.appendChild(ghost);
  p.g.classList.add('carried');
  gGlow.appendChild(p.glow);
  buzz(18);
  dragTo(f.x, f.y);
}
function dragTo(x, y) {
  const p = drag.p, [wx, wy] = toWorld(x, y);
  drag.wx = wx; drag.wy = wy;
  ghost.style.transform = `translate(${wx}px,${wy}px)`;
  delete p.anim.x; delete p.anim.y; p.v.x = wx; p.v.y = wy; p.glow.style.transform = ghost.style.transform;
  const [r, c] = pointToOffset(wx, wy), kk = key(r, c);
  const t = SLOT_SET.has(kk) ? sockEls.get(kk) : null;
  if (t !== target) { target && target.classList.remove('tgt'); target = t; t && t.classList.add('tgt'); }
}
function startPinch() {
  const [a, b] = [...pts.values()];
  const [wx, wy] = toWorld((a.x + b.x) / 2, (a.y + b.y) / 2);
  pinch = { a, b, d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, k0: k, wx, wy };
  for (const f of pts.values()) stopTap(f);
}
svg.addEventListener('pointermove', e => {
  const f = pts.get(e.pointerId); if (!f) return;
  const dx = e.clientX - f.x, dy = e.clientY - f.y;
  f.x = e.clientX; f.y = e.clientY;
  if (drag === f) { dragTo(f.x, f.y); return; }
  if (drag) return;
  if (!f.moved && Math.hypot(f.x - f.x0, f.y - f.y0) > MOVE_PX) {
    stopTap(f);
    if (pts.size >= 2 && !pinch) startPinch();
    else svg.classList.add('panning');
  }
  if (!f.moved) return;
  if (pinch) {
    const { a, b } = pinch;
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    k = Math.max(MIN_K, Math.min(MAX_K, pinch.k0 * d / pinch.d0));
    tx = (a.x + b.x) / 2 - pinch.wx * k; ty = (a.y + b.y) / 2 - pinch.wy * k; apply();
  } else if (pts.size === 1) { tx += dx; ty += dy; apply(); }
});
function endPointer(e, cancelled) {
  const f = pts.get(e.pointerId); if (!f) return;
  pts.delete(e.pointerId);
  clearTimeout(f.timer);
  if (drag === f) { drag = null; drop(f.p, f.wx, f.wy); return; }
  if (pinch && (pinch.a === f || pinch.b === f)) {
    pinch = null;
    for (const o of pts.values()) stopTap(o); // a finger left after a pinch pans
  }
  if (f.p) setSquish(f.p, false);
  if (!f.moved && !cancelled) tapped(f);
  if (!pts.size) svg.classList.remove('panning');
}
// Double tap anywhere zooms into the hexagon at that spot; double tap it again to
// zoom back out. A tap on a person you play with waits a moment to see whether a second tap follows,
// so a double tap never sends a HiU. Other buttons switch at once, and a double tap switches them back.
const DOUBLE_MS = 280;
let lastTap = null, dz = null; // dz: the view before the double-tap zoom, and the place zoomed into
try { // back to the view this tab had before a reload
  const v = JSON.parse(sessionStorage.getItem('hiush.view') || 'null');
  if (v && isFinite(v.k) && v.k > 0) {
    const dx = (innerWidth - v.w) / 2, dy = (innerHeight - v.h) / 2;
    tx = v.tx + dx; ty = v.ty + dy; k = v.k; apply();
    if (v.dz && v.dz.view) dz = { at: v.dz.at, view: { tx: v.dz.view.tx + dx, ty: v.dz.view.ty + dy, k: v.dz.view.k } };
  }
} catch (e) {}
function tapped(f) {
  const now = performance.now();
  if (lastTap && now - lastTap.t < DOUBLE_MS && Math.hypot(f.x - lastTap.x, f.y - lastTap.y) < 40) {
    clearTimeout(lastTap.timer);
    if (lastTap.undo) lastTap.undo();
    lastTap = null;
    zoomToSpot(f.x, f.y);
    return;
  }
  lastTap = { t: now, x: f.x, y: f.y, timer: 0, undo: null };
  const p = f.p; if (!p) return;
  if (p.pub && window.HIUSH_GRID.onTap) { // the game decides: it can only switch on
    const t = lastTap;
    t.timer = setTimeout(() => { if (lastTap === t) lastTap = null; window.HIUSH_GRID.onTap(p); }, DOUBLE_MS);
  } else {
    setOn(p, !p.on);
    lastTap.undo = () => setOn(p, !p.on, true);
  }
}
function zoomToSpot(x, y) {
  const [wx, wy] = toWorld(x, y);
  let best = null, bd = Infinity;
  for (const [r, c] of SLOTS) { const [cx, cy] = centre(r, c), d = Math.hypot(cx - wx, cy - wy); if (d < bd) { bd = d; best = [r, c, cx, cy]; } }
  if (!best) return;
  const k2 = key(best[0], best[1]);
  if (dz && dz.at === k2) { const back = dz.view; dz = null; camTo(back, () => 0, 320, saveView); return; } // zoom back out
  if (!dz) dz = { view: { tx, ty, k } };
  dz.at = k2;
  const r = popRect(null, 'close');
  camTo({ tx: innerWidth / 2 - best[2] * r.nk, ty: innerHeight / 2 - best[3] * r.nk, k: r.nk }, () => 0, 380);
}
svg.addEventListener('pointerup', e => endPointer(e, false));
svg.addEventListener('pointercancel', e => endPointer(e, true));

function drop(p, wx, wy) {
  // Put the real button where the copy was let go, then slide it into its hole.
  ghost && ghost.remove(); ghost = null;
  moveTo(p, wx, wy, false);
  p.g.classList.remove('carried');
  gCells.appendChild(p.g); // safe now: the finger has lifted
  p.g.getBoundingClientRect();
  const t = target; target = null;
  t && t.classList.remove('tgt');
  let dest = null;
  if (t) for (const [kk, s] of sockEls) if (s === t) dest = kk.split(',').map(Number);
  if (dest && (dest[0] !== p.r || dest[1] !== p.c)) {
    const other = at.get(key(...dest));
    at.delete(key(p.r, p.c));
    if (other) { place(other, p.r, p.c); moveTo(other, ...centre(other.r, other.c), true); } // swap: the other one slides over
    place(p, ...dest);
    buzz(10); save();
  }
  moveTo(p, ...centre(p.r, p.c), true);
}

svg.addEventListener('wheel', e => {
  e.preventDefault(); hideHint();
  zoomAt(e.clientX, e.clientY, k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
}, { passive: false });

// ---------- header buttons ----------
$('center').onclick = centreView;
// ---------- names or emoji, and a demo of many buttons ----------
$('labels').textContent = labelMode === 'emoji' ? LANG('Names') : LANG('Emoji');
$('labels').onclick = () => {
  labelMode = labelMode === 'emoji' ? 'names' : 'emoji';
  try { localStorage.setItem('hiush.labels', labelMode); } catch (e) {}
  $('labels').textContent = labelMode === 'emoji' ? LANG('Names') : LANG('Emoji');
  people.forEach(showLabel);
};
// Demo: fill the empty places for a moment with buttons showing random emoji,
// some on and some off, to see the look. They go away after 15 seconds or on End demo, and are never saved.
let demo = null, demoTimer = 0;
function startDemo() {
  const free = SLOTS.filter(([r, c]) => !at.has(key(r, c))).slice(0, 36);
  demo = free.map(([r, c], i) => {
    const p = { id: 'demo' + i, name: '', emoji: EMOJI[Math.floor(Math.random() * EMOJI.length)], h: Math.floor(Math.random() * 360), sat: 90, demo: true, on: Math.random() < 0.4 };
    people.push(p); byId.set(p.id, p); place(p, r, c); build(p);
    return p;
  });
  $('demo').textContent = LANG('End demo');
  showCount();
  demoTimer = setTimeout(endDemo, 15000);
}
function endDemo() {
  clearTimeout(demoTimer);
  for (const p of demo || []) {
    p.g.remove(); p.glow.remove(); moving.delete(p);
    if (at.get(key(p.r, p.c)) === p) at.delete(key(p.r, p.c));
    people.splice(people.indexOf(p), 1); byId.delete(p.id);
  }
  demo = null;
  $('demo').textContent = LANG('Demo');
  showCount();
  save(); onPeople();
}
$('demo').onclick = () => { demo ? endDemo() : startDemo(); };

$('clear').onclick = () => { people.forEach(p => { if (p.on && !p.pub) setOn(p, false, true); }); save(); }; // a game hexagon goes off only when they reply
let resetArmed = 0;
$('reset').onclick = e => {
  const b = e.currentTarget;
  if (!resetArmed) { b.textContent = LANG('Sure?'); resetArmed = setTimeout(() => { b.textContent = LANG('Reset'); resetArmed = 0; }, 2500); return; }
  clearTimeout(resetArmed); resetArmed = 0; b.textContent = LANG('Reset');
  initialLayout();
  people.forEach(p => { if (!p.pub) setOn(p, !!p.me, true); moveTo(p, ...centre(p.r, p.c), true); });
  if (window.HIUSH_RESET_GAMES) window.HIUSH_RESET_GAMES(); // nobody waits on anybody after a reset (scores stay)
  save(); centreView();
};
let vw = innerWidth, vh = innerHeight;
addEventListener('resize', () => { tx += (innerWidth - vw) / 2; ty += (innerHeight - vh) / 2; vw = innerWidth; vh = innerHeight; apply(); });
}
