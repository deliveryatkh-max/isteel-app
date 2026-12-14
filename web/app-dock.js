/* Right dock for Admin (Kim, 12 Dec 2026): app icons on the right edge of the screen (computers, 1100px and wider).
   Clicking one opens that app as an extra tab in the top bar, inside the same screen; the app's own tabs and side menu work inside it.
   Admin only (the server still checks every action). Load after app-tabs.js: <script src="../app-dock.js"></script> */
(function () {
  if (window.APPDOCK || window !== window.top) return;
  window.APPDOCK = true;
  var APPS = [
    ['fuel', 'ចាក់សាំង', 'Fuel Refill', 'fuel/'], ['transport', 'ដឹកជញ្ជូន', 'Transport', 'delivery/'], ['overtime', 'ថែមម៉ោង', 'Overtime', 'overtime/'],
    ['meeting', 'ប្រជុំ', 'Meetings', 'minutes/'], ['incident', 'គ្រោះថ្នាក់', 'Incident', 'incident/'], ['inbound', 'ទទួលទំនិញ', 'Inbound', 'inbound/'],
    ['stockcount', 'ការរាប់ស្តុក', 'Stock Count', 'stock-count/'], ['dataentry', 'បញ្ចូលទិន្នន័យ', 'Data Entry', 'dataentry/'], ['safety', 'សុវត្ថិភាព', 'Safety & 5S', 'safety/'],
    ['scale', 'ជញ្ជីងឡាន', 'Truck Scale', 'scale/'], ['dashboard', 'Dashboard', 'Dashboards', 'dashboards/'], ['users', 'អ្នកប្រើប្រាស់', 'Users', 'users/']
  ];
  var W = 56, TOP = 54;
  var mq = window.matchMedia('(min-width: 1100px)');
  function isAdmin() { try { var me = JSON.parse(localStorage.getItem('steel_me') || 'null') || {}; return String(me.role || '').toLowerCase() === 'admin'; } catch (e) { return false; } }
  function allowed() {   // apps this admin can open: the last home answer, else all
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('home_c_') === 0) { var d = JSON.parse(localStorage.getItem(k) || 'null'); if (d && d.apps && d.apps.length) return d.apps; }
      }
    } catch (e) { /* private window */ }
    return null;
  }
  var t = function (km, en) { return window.LANG ? LANG.t(km, en) : en; };
  var open = [], cur = '', dock, host;
  var css = document.createElement('style');
  css.textContent =
    '#appdock{position:fixed;top:' + TOP + 'px;right:0;bottom:0;width:' + W + 'px;background:#091f3f;border-left:1px solid rgba(255,255,255,.12);z-index:9;display:none;flex-direction:column;gap:4px;padding:8px 4px;overflow-y:auto;scrollbar-width:none}' +
    '#appdock::-webkit-scrollbar{display:none}' +
    '#appdock button{background:none;border:0;border-radius:12px;color:rgba(255,255,255,.85);font:inherit;font-size:11px;line-height:1.2;padding:8px 2px;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:3px}' +
    '#appdock button:hover{background:rgba(255,255,255,.12)}#appdock button.on{background:rgba(97,203,244,.25);color:#fff}' +
    '#appdock img{width:32px;height:32px}#appdock b{display:none}#appdock .dtop{display:flex;flex-direction:column;gap:4px;padding-bottom:6px;margin-bottom:2px;border-bottom:1px solid rgba(255,255,255,.15)}#appdock .dtop:empty{display:none}#appdock .dtop button{font-size:20px;padding:6px 2px;color:#fff}' +
    '#dockhost{position:fixed;top:' + TOP + 'px;right:' + W + 'px;bottom:0;left:0;z-index:7;display:none;background:var(--bg,#eef2f7)}' +
    '#dockhost iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:none;background:var(--bg,#eef2f7)}#dockhost iframe.on{display:block}' +
    'body.adock{padding-right:' + W + 'px}' +
    '.apptabs.dockfb:empty{display:none!important}' +
    '.apptabs.dockfb{position:fixed;top:8px;left:250px;right:' + (W + 16) + 'px;height:46px;z-index:8;display:flex;align-items:flex-end;gap:3px;overflow-x:auto;scrollbar-width:none}' +
    '.apptabs.dockfb .at{display:flex;align-items:center;gap:7px;flex:0 1 190px;min-width:70px;max-width:190px;padding:8px 10px;border-radius:10px 10px 0 0;background:rgba(255,255,255,.14);color:#fff;font:600 13px system-ui,sans-serif;cursor:pointer;white-space:nowrap}' +
    '.apptabs.dockfb .at b{overflow:hidden;text-overflow:ellipsis;min-width:0}.apptabs.dockfb .at.on{background:#fff;color:#0f2340}.apptabs.dockfb .at i{font-style:normal;opacity:.7}' +
    '.apptabs.dk .at:not(.dockat).on{background:rgba(255,255,255,.1);color:rgba(255,255,255,.8)}';
  document.head.appendChild(css);

  function label(a) { return t(a[1], a[2]); }
  function byKey(k) { return APPS.filter(function (a) { return a[0] === k; })[0]; }
  function strip() {
    var s = document.getElementById('apptabs');
    if (s) return s;
    // Apps without their own tab strip (Fuel, Transport, Home, dashboards): a small one of our own, in the top bar.
    if (!dock || !document.body) return null;
    s = document.createElement('div'); s.id = 'apptabs'; s.className = 'apptabs dockfb'; s.setAttribute('role', 'tablist');
    var head = document.querySelector('header.bar, .topbar'), right = head && head.querySelector('.bar-right');
    if (head && (head.getBoundingClientRect().height || 0) > 0 && !document.querySelector('.apptabs')) { s.className = 'apptabs'; if (right) head.insertBefore(s, right); else head.appendChild(s); }
    else document.body.appendChild(s);
    return s;
  }
  function chips() {
    var s = strip(); if (!s) return;
    Array.prototype.forEach.call(s.querySelectorAll('.dockat'), function (x) { x.remove(); });
    open.forEach(function (k) {
      var a = byKey(k), c = document.createElement('span');
      c.className = 'at dockat' + (k === cur ? ' on' : ''); c.setAttribute('role', 'tab'); c.setAttribute('data-dock', k);
      c.innerHTML = '<img src="/icons/' + k + '.svg" alt="" width="16" height="16"><b></b><i data-dx="' + k + '" aria-label="Close">✕</i>';
      c.querySelector('b').textContent = label(a);
      s.appendChild(c);
    });
    s.classList.toggle('dk', !!cur);
  }
  function show() {
    host.style.display = cur ? 'block' : 'none';
    Array.prototype.forEach.call(host.children, function (f) { f.classList.toggle('on', f.getAttribute('data-k') === cur); });
    Array.prototype.forEach.call(dock.querySelectorAll('button'), function (b) { b.classList.toggle('on', b.getAttribute('data-k') === cur); });
    chips();
  }
  function openApp(k) {
    var a = byKey(k); if (!a) return;
    if (open.indexOf(k) < 0) {
      open.push(k);
      var f = document.createElement('iframe'); f.setAttribute('data-k', k); f.src = '/' + a[3] + (a[3].indexOf('?') < 0 ? '?dock=1' : '');
      host.appendChild(f);
    }
    cur = k; show();
  }
  function closeApp(k) {
    var i = open.indexOf(k); if (i < 0) return;
    open.splice(i, 1);
    var f = host.querySelector('iframe[data-k="' + k + '"]'); if (f) f.remove();
    if (cur === k) cur = open.length ? open[Math.min(i, open.length - 1)] : '';
    show();
  }
  function layout() {
    var on = mq.matches && isAdmin();
    dock.style.display = on ? 'flex' : 'none';
    document.body.classList.toggle('adock', on);
    if (!on) { cur = ''; host.style.display = 'none'; chips(); }
  }
  function init() {
    if (!isAdmin() || document.getElementById('appdock')) return;
    dock = document.createElement('div'); dock.id = 'appdock'; dock.setAttribute('aria-label', 'Apps');
    var ok = allowed();
    var top = document.createElement('div'); top.className = 'dtop'; top.id = 'dockTop'; dock.appendChild(top);   // pages can put their own icon buttons here (Tasks: view switch)
    APPS.forEach(function (a) {
      if (ok && ok.indexOf(a[0]) < 0) return;
      var b = document.createElement('button'); b.type = 'button'; b.setAttribute('data-k', a[0]); b.title = label(a);
      b.innerHTML = '<img src="/icons/' + a[0] + '.svg" alt=""><b></b>'; b.querySelector('b').textContent = label(a);
      dock.appendChild(b);
    });
    host = document.createElement('div'); host.id = 'dockhost';
    document.body.appendChild(host); document.body.appendChild(dock);
    dock.addEventListener('click', function (e) { var b = e.target.closest('button[data-k]'); if (b) openApp(b.getAttribute('data-k')); });
    document.addEventListener('click', function (e) {
      var x = e.target.closest('[data-dx]'), c = e.target.closest('.dockat');
      if (x) { closeApp(x.getAttribute('data-dx')); e.stopPropagation(); return; }
      if (c) { cur = c.getAttribute('data-dock'); show(); return; }
      // the app's own tabs or side menu bring its screen back
      if (cur && (e.target.closest('#apptabs .at') || e.target.closest('nav.tabs'))) { cur = ''; show(); }
    }, true);
    var s = strip(); if (s) new MutationObserver(function () { if (!s.querySelector('.dockat') && open.length) chips(); }).observe(s, { childList: true });
    if (mq.addEventListener) mq.addEventListener('change', layout);
    layout(); window.addEventListener('resize', layout);
    window.addEventListener('load', function () { layout(); chips(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
