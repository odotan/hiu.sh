/* hiu.sh doors: playing the same game from inside another page.

   hiu.sh/?in is this same app, drawn small, for a frame on one of the pages in SITES. Browsers give a
   framed page a storage of its own, so the frame starts without a player. It never makes one. It shows
   one button, which opens hiu.sh/?door in a window of its own. That page has the player's real storage. It
   asks "Play as you there too?", and only a press on Yes hands the player and the games over.

   The key goes from hiu.sh's window straight to hiu.sh's frame, with postMessage. Both ends name
   hiu.sh's own origin, so the page around the frame can't read it. It is never in an address, in a
   log or in a message to any other page. The page around the frame is only told which of the two
   screens is showing ("door" or "play"), and yes or no: would a refresh lose something here now?

   From then on both places are the same player. js/game.js sends each move to the player's own
   address too, sealed like every other one, so the other place has it (see "two doors" there).

   window.HIUSH_MODE is set in index.html: "in" (the frame), "door" (the window) or "" (hiu.sh itself). */
(function () {
  var MODE = window.HIUSH_MODE, SITE = window.HIUSH_SITE, HERE = location.origin;
  var $ = function (id) { return document.getElementById(id); };
  // what makes up a player and their games; everything else (block cache, view, alerts) stays where it is
  var KEEP = ['hiush.key.v1', 'hiush.people.v1', 'hiush.games.v1', 'hiush.seen.v1', 'hiush.grid.v1', 'hiush.since',
    'hiush.fresh.v7', 'hiush.fresh.v30', 'hiush.levels', 'hiush.level', 'hiush.labels'];
  var name = SITE ? SITE.replace(/^https?:\/\//, '') : '';

  // ---------- the frame ----------
  if (MODE === 'in') {
    var player = false; try { player = !!localStorage.getItem('hiush.key.v1'); } catch (e) {}
    var tell = function () { parent.postMessage({ hiush: player ? 'play' : 'door' }, SITE); };
    tell(); addEventListener('load', tell);
    var win = null, held = null, tellHolds = function () {
      var h = !!(win && !win.closed) || !!(window.HIUSH_HOLDS && HIUSH_HOLDS());
      if (h !== held) { held = h; parent.postMessage({ holds: h }, SITE); }
    };
    addEventListener('load', function () { tellHolds(); setInterval(tellHolds, 200); });
    if (player) {
      var sure = 0, leave = $('leave');
      leave.hidden = false;
      leave.onclick = function () { // forgets the player here only; hiu.sh itself keeps everything
        if (!sure) { sure = 1; leave.textContent = LANG('Tap again to leave'); setTimeout(function () { sure = 0; leave.textContent = LANG('Leave'); }, 3000); return; }
        try { Object.keys(localStorage).forEach(function (k) { if (/^hiush\./.test(k)) localStorage.removeItem(k); }); } catch (e) {}
        location.reload();
      };
      return;
    }
    var box = $('doorIn'), ask = '';
    box.hidden = false;
    $('doorOpen').onclick = function () {
      ask = Array.from(crypto.getRandomValues(new Uint8Array(16)), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      win = window.open(location.pathname + '?door&lang=' + LANG.now, 'hiush-door-' + ask, 'popup,width=440,height=640'); // a new name each time, so no window another page named can be reused
      $('doorNote').textContent = win ? LANG('Say yes in the hiu.sh window that opened.') : LANG('Your browser stopped the hiu.sh window. Allow it, then tap again.');
    };
    addEventListener('message', function (e) {
      if (!win || e.source !== win || e.origin !== HERE || !e.data) return;
      if (e.data.hiush === 'ready') win.postMessage({ hiush: 'ask', site: SITE, ask: ask }, HERE);
      if (e.data.hiush !== 'give' || e.data.ask !== ask || !e.data.kept || !e.data.kept['hiush.key.v1']) return;
      try {
        KEEP.forEach(function (k) { if (typeof e.data.kept[k] === 'string') localStorage.setItem(k, e.data.kept[k]); });
        localStorage.setItem('hiush.doors', '1');
      } catch (err) { $('doorNote').textContent = LANG('This browser doesn’t let hiu.sh keep anything here. Play at hiu.sh instead.'); win.postMessage({ hiush: 'failed' }, HERE); return; }
      win.postMessage({ hiush: 'took' }, HERE);
      location.reload();
    });
    return;
  }

  // ---------- the window, on hiu.sh itself ----------
  if (MODE !== 'door') return;
  if (window !== top) { $('doorWin').hidden = false; $('doorTitle').textContent = LANG('Nothing to do here'); return; } // never inside another page's frame
  var from = window.opener, asked = null, say = function (t, more) { $('doorTitle').textContent = t; $('doorMore').textContent = more || ''; };
  var buttons = function (on) { $('doorYes').hidden = $('doorNo').hidden = !on; };
  $('doorWin').hidden = false;
  if (!from) { say(LANG('Nothing to do here'), LANG('This page opens from the game on another site.')); return; }
  var knock = setInterval(function () { try { from.postMessage({ hiush: 'ready' }, HERE); } catch (e) {} }, 250);
  setTimeout(function () { if (!asked) { clearInterval(knock); say(LANG('Nothing to do here'), LANG('Go back and tap the button there again.')); } }, 8000);
  addEventListener('message', function (e) {
    if (e.source !== from || e.origin !== HERE || !e.data) return;
    if (e.data.hiush === 'ask' && !asked && window.HIUSH_SITES.indexOf(e.data.site) >= 0) {
      asked = e.data; clearInterval(knock);
      say(LANG('Play as you on {site} too?', { site: asked.site.replace(/^https?:\/\//, '') }), LANG('Same people, same games, same points as here. Your key goes only to hiu.sh’s own game there. The site around it can’t see it.'));
      ready();
    }
    if (e.data.hiush === 'took') { say(LANG('Done'), LANG('You can close this and go back to play.')); setTimeout(function () { window.close(); }, 700); }
    if (e.data.hiush === 'failed') say(LANG('It didn’t work'), LANG('That browser doesn’t let hiu.sh keep anything there. You can play here at hiu.sh.'));
  });
  function ready() { // js/key.js makes a player here first if this browser has none
    if (window.HIUSH_KEY) buttons(true); else document.addEventListener('hiush:key', function () { buttons(true); }, { once: true });
  }
  $('doorNo').onclick = function () { window.close(); say(LANG('Nothing was shared'), LANG('You can close this.')); buttons(false); };
  $('doorYes').onclick = function () {
    var kept = {};
    KEEP.forEach(function (k) { var v = localStorage.getItem(k); if (v !== null) kept[k] = v; });
    localStorage.setItem('hiush.doors', '1');
    buttons(false); say(LANG('One moment'));
    from.postMessage({ hiush: 'give', ask: asked.ask, kept: kept }, HERE);
  };
})();
