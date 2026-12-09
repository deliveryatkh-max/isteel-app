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
    // Each tab keeps its screen as it was (Kim, 10 Dec 2026): when you leave a tab its filters, typed text, ticks and scroll are
    // saved, and put back after the screen redraws when you return. Saved in memory only (a refresh starts clean).
    var MEM = {};
    function ctl(root) { return Array.prototype.filter.call(root.querySelectorAll('input,select,textarea'), function (c) { return (c.id || c.name) && c.type !== 'file' && c.type !== 'password' && c.type !== 'button' && c.type !== 'submit' && !c.closest('#apptabs, nav.tabs'); }); }
    function snap(k) {
      var root = document.querySelector('main, #view, #app') || document.body, v = {};
      ctl(root).forEach(function (c) { v[(c.id ? '#' + c.id : '[' + c.name + ']')] = (c.type === 'checkbox' || c.type === 'radio') ? c.checked : c.value; });
      MEM[k] = { v: v, y: window.scrollY };
    }
    function restore(k) {
      var m = MEM[k]; if (!m) return;
      var root = document.querySelector('main, #view, #app') || document.body;
      ctl(root).forEach(function (c) {
        var key = c.id ? '#' + c.id : '[' + c.name + ']', val = m.v[key];
        if (val === undefined || document.activeElement === c) return;
        var cur = (c.type === 'checkbox' || c.type === 'radio') ? c.checked : c.value;
        if (cur === val) return;
        if (c.type === 'checkbox' || c.type === 'radio') c.checked = val; else c.value = val;
        c.dispatchEvent(new Event(c.tagName === 'SELECT' || c.type === 'checkbox' || c.type === 'radio' ? 'change' : 'input', { bubbles: true }));
      });
      window.scrollTo(0, m.y || 0);
    }
    // Each tab keeps its real screen (Kim, 10 Dec 2026): the page's own nodes are kept while you are on another tab and put back
    // as they were (sub-screens, lists, typed text), with their buttons still working. A tab you never opened is opened normally.
    var STASH = {};
    function view() { return document.getElementById('view') || document.querySelector('main'); }
    function curTab() { return items().filter(function (x) { return x.classList.contains('on'); })[0]; }
    function leave() {
      var cur = curTab(), v = view(); if (!cur || !v) return;
      STASH[label(cur)] = { nodes: Array.prototype.slice.call(v.childNodes), y: window.scrollY, hash: location.hash };
      snap(label(cur));
    }
    function back(k, el) {
      var st = STASH[k], v = view(); if (!st || !v) return false;
      leave();
      v.replaceChildren.apply(v, st.nodes);
      items().forEach(function (x) { x.classList.remove('on'); });
      el.classList.add('on');
      try { history.replaceState(null, '', st.hash || location.pathname + location.search); } catch (e) { /* file */ }
      window.scrollTo(0, st.y || 0);
      delete STASH[k];
      return true;
    }
    function go(el, k) {
      if (back(k, el)) return;
      leave();
      el.click();
      [250, 800, 1800].forEach(function (ms) { setTimeout(function () { restore(k); }, ms); });
    }
    nav.addEventListener('click', function (e) {   // the side menu too
      var t = e.target.closest('.tab'); if (!t || t.classList.contains('on') || items().indexOf(t) < 0) return;
      var k = label(t);
      if (STASH[k]) { e.preventDefault(); e.stopPropagation(); back(k, t); return; }
      leave();
      [250, 800, 1800].forEach(function (ms) { setTimeout(function () { restore(k); }, ms); });
    }, true);
    strip.addEventListener('click', function (e) {
      var x = e.target.closest('[data-x]'), t = e.target.closest('.at'); if (!t) return;
      var k = (x ? x.getAttribute('data-x') : t.getAttribute('data-k'));
      var el;
      if (x) {
        var i = open.indexOf(k), wasOn = t.classList.contains('on');
        open.splice(i, 1); save(open); delete STASH[k];
        if (wasOn) { var nk = open[Math.min(i, open.length - 1)]; el = find(nk); if (el) go(el, nk); }
        draw(); return;
      }
      el = find(k); if (el && !t.classList.contains('on')) go(el, k);
    });
    var pend; new MutationObserver(function () { clearTimeout(pend); pend = setTimeout(draw, 30); })
      .observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true, characterData: true });
    draw();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.addEventListener('load', init);
})();
