/* hiu.sh pop-ups as a zoom into the hex grid.
   When a panel opens (Back up, Add, Play), the grid zooms into one hexagon until it almost fills the
   screen, and the panel's buttons are drawn on that hexagon. Back up and Add zoom into you; Play zooms
   into the person you're playing with. The button at the top switches between the two zoom levels
   (see popOpen in js/hex.js); the choice is kept in this browser. */
const grid = window.HIUSH_GRID;
const MODE_KEY = 'hiush.popzoom';
let mode = 'close';
try { mode = localStorage.getItem(MODE_KEY) === 'loose' ? 'loose' : 'close'; } catch (e) {}
const modeBtn = document.getElementById('popMode'), tongue = document.getElementById('tongue'); // the zoom button takes the language menu's place on a phone
let open = null;

function targetFor(sheet) {
  const pub = sheet.dataset.pub;
  return (pub && grid.people.find(p => p.pub === pub)) || grid.me();
}
function place(sheet) {
  const p = targetFor(sheet), sec = sheet.querySelector('section');
  const r = grid.popOpen(p, mode, () => { if (open === sheet) sheet.classList.add('shown'); });
  Object.assign(sec.style, { left: (r.cx - r.w / 2) + 'px', top: (r.cy - r.h / 2) + 'px', width: r.w + 'px', height: r.h + 'px' });
  sec.style.setProperty('--h', p.h); sec.style.setProperty('--s', (p.me ? 35 : p.sat * 0.5) + '%');
  modeBtn.textContent = mode === 'close' ? LANG('Zoom: close') : LANG('Zoom: loose');
}
function body(sheet) { // the panel's content goes in a box kept to the middle of the hexagon, where it scrolls
  const sec = sheet.querySelector('section');
  if (sec.querySelector(':scope > .hexbody')) return;
  const box = document.createElement('div'); box.className = 'hexbody';
  for (const n of [...sec.childNodes]) if (!(n.classList && n.classList.contains('x'))) box.appendChild(n);
  sec.appendChild(box);
}
function opened(sheet) {
  open = sheet; body(sheet);
  sheet.classList.add('hexpop'); sheet.classList.remove('shown');
  modeBtn.hidden = false; tongue.style.visibility = 'hidden';
  place(sheet);
}
function closed(sheet) {
  sheet.classList.remove('hexpop', 'shown');
  ['left', 'top', 'width', 'height'].forEach(k => { sheet.querySelector('section').style[k] = ''; });
  if (open !== sheet) return;
  open = null; modeBtn.hidden = true; tongue.style.visibility = '';
  grid.popClose();
}
for (const sheet of document.querySelectorAll('.sheet')) {
  new MutationObserver(() => { sheet.hidden ? closed(sheet) : opened(sheet); }).observe(sheet, { attributes: true, attributeFilter: ['hidden'] });
}
modeBtn.onclick = () => {
  mode = mode === 'close' ? 'loose' : 'close';
  try { localStorage.setItem(MODE_KEY, mode); } catch (e) {}
  if (open) place(open);
};
addEventListener('resize', () => { if (open) place(open); });
