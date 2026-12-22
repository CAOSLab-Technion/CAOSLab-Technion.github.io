// Visit counts with GoatCounter (https://www.goatcounter.com), switched on by the
// [analytics] section of config.toml. GoatCounter sets no cookies and keeps no personal data.
//
// - Every page view on the public site is counted, under its path (/research.html,
//   /projects/…, /demos/<slug>.html, /films/<slug>.html, …). Other hosts (local builds,
//   the hosted preview) count nothing.
// - A demo or film shown in a frame on its own page is counted by that page, not twice;
//   opened directly ("Open full screen", /static/demos/… or /static/films/…), it counts itself.
// - Lecture films also send two events: "films/<slug>/started" the first time the film
//   plays in a page view, and "films/<slug>/finished" when it reaches the end after
//   at least 80 % of its running time was played (so skipping to the end does not count).
//
// The build adds this script to every page, and to its copies of static/demos and static/films.
(function () {
  'use strict';
  var me = document.currentScript;
  if (!me) return;
  var endpoint = me.getAttribute('data-endpoint'), host = me.getAttribute('data-host');
  if (!endpoint || !host || location.hostname !== host) return;
  if (window.top !== window) return; // inside a frame: the page around it counts

  var queue = [];
  function send(vars) {
    if (window.goatcounter && typeof window.goatcounter.count === 'function') window.goatcounter.count(vars);
    else queue.push(vars);
  }
  var gc = document.createElement('script');
  gc.async = true;
  gc.src = 'https://gc.zgo.at/count.js';
  gc.setAttribute('data-goatcounter', endpoint);
  gc.addEventListener('load', function () {
    while (queue.length && window.goatcounter && window.goatcounter.count) window.goatcounter.count(queue.shift());
  });
  document.head.appendChild(gc);

  // ---- lecture films: started and played to the end
  function watch(win, slug) {
    var film;
    try { film = win && win.film; } catch (e) { return false; }
    if (!film || typeof film.on !== 'function' || !(film.duration > 0)) return false;
    var started = false, finished = false, played = 0, since = null;
    var name = 'films/' + slug + '/', title = film.title || slug;
    film.on(function (f) {
      if (f.playing && since === null) {
        since = performance.now();
        if (!started) { started = true; send({ path: name + 'started', title: title, event: true }); }
      } else if (!f.playing && since !== null) {
        played += performance.now() - since;
        since = null;
        if (!finished && f.t >= f.duration - 0.5 && played >= 800 * f.duration) {
          finished = true;
          send({ path: name + 'finished', title: title, event: true });
        }
      }
    });
    return true;
  }
  var slugOf = function (path) { var m = /\/static\/films\/([^\/?#]+)\.html$/.exec(path || ''); return m && m[1]; };
  var own = slugOf(location.pathname);
  if (own) { watch(window, own); return; } // a film opened on its own
  var frame = document.querySelector('iframe.film-frame');
  if (!frame) return;
  var slug = slugOf(new URL(frame.getAttribute('src'), location.href).pathname);
  if (!slug) return;
  var hooked = false, hook = function () { if (!hooked) hooked = watch(frame.contentWindow, slug); };
  frame.addEventListener('load', hook);
  try { if (frame.contentDocument && frame.contentDocument.readyState === 'complete') hook(); } catch (e) { /* not ready yet */ }
})();
