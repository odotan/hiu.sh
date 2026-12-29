/* hiu.sh auto-update: while the app is open and in front, it checks every
   5 seconds (and whenever you come back to it) whether hiu.sh has a newer version, and if so it
   reloads itself. It reads the version straight from the live index.html, so PAGE_VERSION stays
   the only place the version is written. It waits while a refresh would lose something (holds). */
(function () {
  var running = window.PAGE_VERSION, busy = false, found = null;
  // the game in a frame stays that way (js/doors.js), and a language in the address stays there
  var lang = /[?&](lang=[\w-]+)/.exec(location.search), stay = [window.HIUSH_MODE === 'in' ? 'in' : '', lang ? lang[1] : ''].filter(Boolean);
  function inside(mark) { return stay.length ? mark + stay.join('&') : ''; }
  // a fresh load after an update arrives as ?v=...; tidy the address bar back to plain hiu.sh
  if (/[?&]v=/.test(location.search)) history.replaceState(null, '', location.pathname + inside('?') + location.hash);
  function popupOpen() {
    var s = document.querySelectorAll('.sheet');
    for (var i = 0; i < s.length; i++) if (!s[i].hidden) return true;
    return false;
  }
  // true while a refresh would lose something: a pop-up, a press still being made, a hexagon being moved. js/doors.js tells the page around the frame.
  var holds = window.HIUSH_HOLDS = function () {
    return popupOpen() || !!(window.HIUSH_PRESSING && HIUSH_PRESSING()) || !!(window.HIUSH_GRID && HIUSH_GRID.carrying());
  };
  function go() {
    if (holds()) return; // try again on the next check
    if (window.HIUSH_SAVE_VIEW) window.HIUSH_SAVE_VIEW(); // keep the exact view across the reload
    var t = document.getElementById('toast');
    if (t) { t.textContent = LANG('Updating to {version}…', { version: found }); t.classList.add('show'); }
    setTimeout(function () { if (holds()) { if (t) t.classList.remove('show'); return; } location.replace(location.pathname + '?v=' + encodeURIComponent(found.slice(1)) + inside('&') + location.hash); }, 600);
  }
  function check() {
    if (busy || document.hidden) return;
    if (found) { go(); return; }
    busy = true;
    fetch(location.pathname + '?check=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (html) {
        var m = /PAGE_VERSION = '([^']+)'/.exec(html);
        if (m && m[1] !== running) { found = m[1]; go(); }
      })
      .catch(function () {})
      .then(function () { busy = false; });
  }
  setInterval(check, 5000);
  document.addEventListener('visibilitychange', check);
  addEventListener('focus', check);
})();
