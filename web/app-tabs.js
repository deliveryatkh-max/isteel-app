/* Chrome-style tabs in the top bar (Kim, 10 Dec 2026), every app, computers only (900px and wider).
   Each menu you open stays as a tab with an ✕; click a tab to go back to it. Open tabs are remembered per app.
   It reads the app's own menu (nav.tabs) and clicks the real button, so no app code changes. Load with <script src="../app-tabs.js"></script> at the end of <body>. */
(function () {
  if (window.APPTABS) return;
  window.APPTABS = true;
  var mq = window.matchMedia('(min-width: 900px)');
  var KEY = 'apptabs_' + location.pathname.replace(/[^a-z0-9]+/gi, '_');
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } }
  function save(a) { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) { /* private window */ } }
  function init() {
    var nav = document.querySelector('nav.tabs'), head = document.querySelector('header.bar, .topbar');
    if (!nav || !head || document.getElementById('apptabs')) return;
    var open = load(), strip = document.createElement('div');
    strip.id = 'apptabs'; strip.className = 'apptabs'; strip.setAttribute('role', 'tablist');
    var right = head.querySelector('.bar-right');
    if (right) head.insertBefore(strip, right); else head.appendChild(strip);
    function items() {
      return Array.prototype.filter.call(nav.querySelectorAll('.tab'), function (el, i) {
        var h = el.getAttribute('href') || '';
        return !(i === 0 && (h === '../' || h === '/' || /home/.test(el.className))) && label(el);
      });
    }
    function label(el) { var b = el.querySelector('b, .lb'); return ((b && b.textContent) || el.getAttribute('aria-label') || el.textContent || '').trim(); }
    function icon(el) {
      var im = el.querySelector('img'); if (im) return '<img src="' + im.src + '" alt="" width="16" height="16">';
      var s = el.querySelector('span'); return s ? '<span>' + (s.firstChild && s.firstChild.nodeType === 3 ? s.firstChild.textContent : s.textContent.replace(/\d+$/, '')) + '</span>' : '';
    }
    function find(key) { return items().filter(function (el) { return label(el) === key; })[0]; }
    function draw() {
      var its = items(), on = its.filter(function (el) { return el.classList.contains('on'); })[0];
      if (on && open.indexOf(label(on)) < 0) { open.push(label(on)); save(open); }
      open = open.filter(function (k) { return its.some(function (el) { return label(el) === k; }); });
      var cur = on ? label(on) : '';
      strip.innerHTML = open.map(function (k) {
        var el = find(k), esc = k.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
        return '<span class="at' + (k === cur ? ' on' : '') + '" role="tab" data-k="' + esc + '">' + icon(el) + '<b>' + esc + '</b>' + (open.length > 1 ? '<i data-x="' + esc + '" aria-label="Close">✕</i>' : '') + '</span>';
      }).join('');
    }
    strip.addEventListener('click', function (e) {
      var x = e.target.closest('[data-x]'), t = e.target.closest('.at'); if (!t) return;
      var k = (x ? x.getAttribute('data-x') : t.getAttribute('data-k'));
      var el;
      if (x) {
        var i = open.indexOf(k), wasOn = t.classList.contains('on');
        open.splice(i, 1); save(open);
        if (wasOn) { el = find(open[Math.min(i, open.length - 1)]); if (el) el.click(); }
        draw(); return;
      }
      el = find(k); if (el) el.click();
    });
    var pend; new MutationObserver(function () { clearTimeout(pend); pend = setTimeout(draw, 30); })
      .observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true, characterData: true });
    draw();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.addEventListener('load', init);
})();
