/**
 * 📱 / 🖥️ switch next to the language button (Kim, 13 Nov 2026), in every app.
 * Phone look on a computer: the app opens in a phone-sized frame in the middle of the screen.
 * Computer look on a phone: the page is drawn 1280px wide (pinch to zoom).
 * The choice is remembered on this device (localStorage isteel_view); picking the device's own look clears it.
 * Load it in <head> (it must run before the page body): <script src="../view-mode.js"></script>
 * Header (Kim, 13 Nov 2026, option B): one ⚙️ button in the bar; language, phone/computer and dark mode sit in its menu.
 * Back ‹ and Forward › buttons left of ⚙️ on every screen of every app (Kim, 17 Nov 2026).
 */
(function () {
  // Phones (Kim, 12 Dec 2026, "screen isn't auto fit"): a double tap on a tile zooms the page in on iPhone and the screen no longer fits.
  // touch-action: manipulation turns the double-tap zoom off (pinch still works).
  try { const st = document.createElement('style'); st.textContent = 'html{touch-action:manipulation;-webkit-text-size-adjust:100%}'; (document.head || document.documentElement).appendChild(st); } catch (e) { /* no DOM yet */ }
  // 3 screens (Kim, 8 Dec 2026, Admin on a PC, Transportation app): each of the three frames is named isteel_scr1..3 and keeps its own
  // sign-in, so the frames can show different people or different apps side by side. Screen 1 starts from the main sign-in.
  if (/^isteel_scr[123]$/.test(window.name)) {
    try {
      const P = window.name + '_', own = { fr_id_token: 1, steel_me: 1 }, SP = Storage.prototype, g = SP.getItem, st = SP.setItem, rm = SP.removeItem;
      const k = (o, key) => (o === window.localStorage && own[key] ? P + key : key);
      if (window.name === 'isteel_scr1' && g.call(localStorage, P + 'fr_id_token') == null) {
        ['fr_id_token', 'steel_me'].forEach(x => { const v = g.call(localStorage, x); if (v != null) st.call(localStorage, P + x, v); });
      }
      SP.getItem = function (key) { return g.call(this, k(this, key)); };
      SP.setItem = function (key, v) { return st.call(this, k(this, key), v); };
      SP.removeItem = function (key) { return rm.call(this, k(this, key)); };
    } catch (e) { /* storage blocked */ }
  }
  const KEY = 'isteel_view';
  const ROOT = new URL('./', document.currentScript ? document.currentScript.src : location.href).href;   // the home menu
  const get = () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
  const put = v => { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch (e) { /* private window */ } };
  const mode = get();
  // Inside the phone frame: also true after moving to another app inside it (that page has no ?vm=in), so the
  // 🖥️ button reloads the whole window and not only the frame (Kim, 14 Nov 2026: "switch back to desktop doesn't work").
  const inFrame = (() => { try { return window !== window.top && !!window.top.document.querySelector('.vmf'); } catch (e) { return false; } })();
  // Phones and tablets (touch screen up to tablet size): the computer look widens the page instead of framing it.
  const phoneDevice = Math.min(screen.width, screen.height) < 1100 && matchMedia('(pointer: coarse)').matches;

  const isDelivery = /\/delivery(\/|$)/.test(location.pathname);
  const isAdmin = (() => { try { return /admin/i.test((JSON.parse(localStorage.getItem('steel_me') || 'null') || {}).role || ''); } catch (e) { return false; } })();
  const canTri = isDelivery && isAdmin && !phoneDevice;
  // 3 screens: three phone frames side by side (needs a window about 1000px wide); a narrower window shows the single frame.
  if (mode === 'tri' && canTri && !inFrame && window === window.top && window.innerWidth >= 1000) {
    const u = new URL(location.href);
    u.searchParams.set('vm', 'in');
    let ft3 = ''; try { ft3 = localStorage.getItem('fr_theme') || ''; } catch (e) { /* private window */ }
    const outer3 = (ft3 ? ft3 !== 'dark' : !matchMedia('(prefers-color-scheme: dark)').matches) ? '#e6ebf2' : '#0b1a2e';
    const pages = ['', '#/record', '#/scan'];
    document.write('<style>html,body{margin:0;height:100%;background:' + outer3 + '}body{display:flex;justify-content:center;align-items:center;gap:20px}' +
      '.vmf{flex:none;width:min(440px,calc((100vw - 100px) / 3));height:min(956px,calc(100vh - 32px));border:0;border-radius:24px;background:#fff;box-shadow:0 0 0 1px rgba(255,255,255,.08),0 20px 60px rgba(0,0,0,.45)}</style>' +
      pages.map((h, i) => '<iframe class="vmf" id="vmFrame' + (i + 1) + '" name="isteel_scr' + (i + 1) + '" title="Screen ' + (i + 1) + '" src="' + (u.href.replace(/#.*$/, '') + h).replace(/"/g, '&quot;') + '"></iframe>').join('') + '<plaintext hidden>');
    return;
  }
  // Phone view on a computer (Kim, 9 Dec 2026: "opening OT, it refreshes and returns to Delivery"): the outer page keeps the first app's
  // address, so any reload of it brought that app back. The frame now copies its own address to the outer page.
  if (inFrame && mode === 'mobile') {
    const sync = () => { try { const q = new URLSearchParams(location.search); q.delete('vm'); const s = q.toString(); window.top.history.replaceState(null, '', location.pathname + (s ? '?' + s : '') + location.hash); } catch (e) { /* not allowed */ } };
    sync(); window.addEventListener('hashchange', sync);
  }
  // Phone look on a computer: the rest of this page is not run; a frame loads the same page at phone width.
  if ((mode === 'mobile' || mode === 'tri') && !inFrame && window === window.top && !phoneDevice) {
    const u = new URL(location.href);
    u.searchParams.set('vm', 'in');
    // Transportation app, Kim 8 Dec 2026 (option A): light grey-blue around the phone frame; dark mode keeps the navy.
    // Kim, 13 Dec 2026 (option B): every app in phone view sits inside an iPhone 15 Pro Max body (430 x 932 screen, black bezel,
    // Dynamic Island, home bar); a shorter window shrinks the whole phone so it is never cut off.
    let ft = ''; try { ft = localStorage.getItem('fr_theme') || ''; } catch (e) { /* private window */ }
    const outer = (ft ? ft !== 'dark' : !matchMedia('(prefers-color-scheme: dark)').matches) ? '#e6ebf2' : '#0b1a2e';
    document.write('<style>html,body{margin:0;height:100%;background:' + outer + '}' +
      '#vmPhone{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);height:min(960px,calc(100% - 16px));aspect-ratio:536/1124;max-width:calc(100% - 8px)}' +
      '#vmPhone .scr{position:absolute;left:2.985%;top:1.6%;width:93.84%;height:96.7%;border-radius:12% / 5.5%;overflow:hidden;background:#011e41;display:flex;flex-direction:column}' +
      '#vmPhone .vmf{display:block;flex:1;min-height:0;width:100%;border:0;background:#fff}' +
      '#vmPhone .tp{flex:none;height:5%}#vmPhone .bt{flex:none;height:2.4%;background:#111}' +
      '#vmPhone .fr{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3}' +
      '#vmPhone i{position:absolute;pointer-events:none;z-index:2}' +
      '#vmPhone .isl{top:1.6%;left:35.8%;width:27.8%;height:3.8%;border-radius:99px;background:#000}' +
      '#vmPhone .hm{bottom:1%;left:34.5%;width:31%;height:.5%;border-radius:3px;background:#9aa4b2}</style>' +
      '<div id="vmPhone"><div class="scr"><div class="tp"></div><iframe class="vmf" id="vmFrame" title="Phone view" src="' + u.href.replace(/"/g, '&quot;') + '"></iframe><div class="bt"></div><i class="isl"></i><i class="hm"></i></div><img class="fr" alt="" src="' + new URL('icons/phone-frame.png', (document.currentScript || {}).src || location.href).href + '"></div><plaintext hidden>');
    return;
  }
  // Computer look on a phone.
  if (mode === 'desktop' && phoneDevice && !inFrame) {
    const m = document.querySelector('meta[name="viewport"]');
    if (m) m.setAttribute('content', 'width=1280, viewport-fit=cover');
  }

  // What the screen shows now: the apps switch to the computer layout at 900px.
  const looksPhone = () => inFrame || window.innerWidth < 900;
  function pick(v) {
    const natural = phoneDevice ? 'mobile' : 'desktop';
    put(v === natural ? '' : v);
    if (v === 'desktop' && !inFrame && !phoneDevice) {   // a computer window narrower than 900px: only a wider window helps
      const n = document.createElement('div');
      n.textContent = window.LANG ? LANG.t('សូមពង្រីកផ្ទាំងកម្មវិធីរុករកឱ្យធំជាងនេះ', 'Make the browser window wider') : 'សូមពង្រីកផ្ទាំងកម្មវិធីរុករកឱ្យធំជាងនេះ';
      n.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:1001;background:#011e41;color:#fff;padding:10px 16px;border-radius:12px;font:14px system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.3)';
      document.body.appendChild(n); setTimeout(() => n.remove(), 3000);
      return;
    }
    if (inFrame) window.top.location.reload(); else location.reload();
  }
  function addButton() {
    if (document.getElementById('vmSw')) return;
    const lang = document.getElementById('langBtn') || document.querySelector('.lang-btn');
    if (!lang || !lang.parentNode) return;
    const st = document.createElement('style');
    st.textContent = '.vm-sw{display:inline-flex;flex:none;align-items:stretch;height:34px;border:1px solid rgba(255,255,255,.35);border-radius:999px;overflow:hidden;margin:0 2px;vertical-align:middle}' +
      '.vm-sw button{border:0;margin:0;padding:0 7px;min-width:0;background:transparent;color:#fff;font-size:15px;line-height:1;cursor:pointer;opacity:.55;box-shadow:none;border-radius:0}' +
      '.vm-sw button.on{background:rgba(255,255,255,.22);opacity:1}.vm-sw button:focus-visible{outline:2px solid #61cbf4;outline-offset:-2px}';
    document.head.appendChild(st);
    const w = document.createElement('span');
    w.className = 'vm-sw'; w.id = 'vmSw'; w.setAttribute('role', 'group');
    const tri = inFrame && mode === 'tri', ph = looksPhone() && !tri;
    w.innerHTML = '<button type="button" data-vm="mobile" class="' + (ph ? 'on' : '') + '" title="ទូរស័ព្ទ · Phone view" aria-label="Phone view" aria-pressed="' + ph + '">📱</button>' +
      (canTri ? '<button type="button" data-vm="tri" class="' + (tri ? 'on' : '') + '" title="អេក្រង់ ៣ · 3 screens (Admin)" aria-label="3 screens" aria-pressed="' + tri + '">📱×3</button>' : '') +
      '<button type="button" data-vm="desktop" class="' + ((ph || tri) ? '' : 'on') + '" title="កុំព្យូទ័រ · Computer view" aria-label="Computer view" aria-pressed="' + !(ph || tri) + '">🖥️</button>';
    w.onclick = e => { const b = e.target.closest('[data-vm]'); if (b && !b.classList.contains('on')) pick(b.dataset.vm); };
    lang.parentNode.insertBefore(w, lang.nextSibling);
    buildMenu(lang, w);
    addNav();
    unfreeze();
  }

  /**
   * Phone screens (Kim, 19 Nov 2026): the page scrolls as one piece; nothing freezes except the top bar (‹ › ⚙️)
   * and the bottom menu. Every "position: sticky" rule of the app's own CSS is switched off below 900px, so the
   * computer layout keeps its frozen headers and filters. Tables keep their own sideways scroll.
   */
  function unfreeze() {
    const nav = document.getElementById('vmNav') || document.getElementById('setBtn');
    let bar = nav && nav.parentElement;
    while (bar && bar !== document.body && !/sticky|fixed/.test(getComputedStyle(bar).position)) bar = bar.parentElement;
    if (bar === document.body) bar = null;
    const keep = sel => { try { return bar && (bar.matches(sel) || !!bar.querySelector(sel)); } catch (e) { return true; } };
    const sticky = [], tall = [];
    const POP = /sheet|modal|dialog|menu|pop|drop|sug|toast|lightbox|viewer|picker|opts|combo|overlay|panel|drawer|list|raw|dd\b/i;   // pop-ups keep their own scroll
    const walk = rules => {
      for (const ru of rules) {
        if (ru.cssRules && !ru.selectorText) { walk(ru.cssRules); continue; }
        if (!ru.selectorText || !ru.style) continue;
        const parts = ru.selectorText.split(/,(?![^(]*\))/).map(x => x.trim()).filter(Boolean);
        if (ru.style.position === 'sticky') parts.forEach(x => { if (!keep(x) && !/\.vm-keep\b/.test(x)) sticky.push(x); });   // .vm-keep = Kim asked for this one frozen on phones too
        // Boxes that scroll inside the page (a table capped at 420px high) become full height on a phone.
        const mh = ru.style.maxHeight;
        if (mh && mh !== 'none' && /auto|scroll/.test(ru.style.overflow + ru.style.overflowY) && !/fixed|absolute/.test(ru.style.position)) {
          parts.forEach(x => { if (!POP.test(x)) tall.push(x); });
        }
      }
    };
    for (const sh of document.styleSheets) {
      if (sh.ownerNode && sh.ownerNode.id === 'vmFree') continue;
      let rules; try { rules = sh.cssRules; } catch (e) { continue; }   // a stylesheet from another site
      if (rules) walk(rules);
    }
    let st = document.getElementById('vmFree');
    if (!st) { st = document.createElement('style'); st.id = 'vmFree'; document.head.appendChild(st); }
    st.textContent = '@media (max-width: 899px){' +
      // The app name shrinks with "…" so it never runs under ‹ › ⚙️.
      '.bar .brand{min-width:0;flex:1 1 auto;overflow:hidden}.bar .brand>div:last-child{min-width:0;overflow:hidden}' +
      '.bar .brand>div:last-child>b,.bar .brand>div:last-child>small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.bar-right,.top-right{flex:none}' +
      (sticky.length ? sticky.join(',') + '{position:static!important}' : '') +
      (tall.length ? tall.join(',') + '{max-height:none!important;overflow-y:visible!important}' : '') + '}';
  }

  /**
   * ‹ Back and › Forward: the browser's own history, so they match the phone's back gesture.
   * Apps with their own screen list (Fuel: #navBack / #navFwd) are driven through those buttons instead.
   * Back with nothing before it (an app opened from a link) goes to the home menu.
   */
  function addNav() {
    if (document.getElementById('vmNav')) return;
    let anchor = document.querySelector('.set-wrap');
    if (!anchor) anchor = reactGear();
    if (!anchor || !anchor.parentNode) return;
    if (!document.getElementById('vmNavCss')) {
      const st = document.createElement('style');
      st.id = 'vmNavCss';
      st.textContent = '.vm-nav{flex:none;display:inline-flex;gap:4px;margin-right:2px}' +
        '.vm-nav button{flex:none;width:32px;height:32px;padding:0;margin:0;border-radius:50%;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.12);color:#fff;display:grid;place-items:center;cursor:pointer;box-shadow:none}' +
        '.vm-nav button:active{background:rgba(255,255,255,.3)}.vm-nav button:disabled{opacity:.35;cursor:default}' +
        '.vm-nav svg{width:18px;height:18px;display:block}' +
        '#navBack,#navFwd{visibility:hidden}';   // Fuel's own row: the bar buttons take over
      document.head.appendChild(st);
    }
    const ic = d => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const nav = document.createElement('span');
    nav.className = 'vm-nav'; nav.id = 'vmNav';
    nav.innerHTML = '<button type="button" data-nav="back">' + ic('M15 5l-7 7 7 7') + '</button><button type="button" data-nav="fwd">' + ic('M9 5l7 7-7 7') + '</button>';
    anchor.parentNode.insertBefore(nav, anchor);
    const [bb, fb] = nav.querySelectorAll('button');
    const own = k => document.getElementById(k === 'back' ? 'navBack' : 'navFwd');
    const N = window.navigation;
    const isHome = () => /^\/(index\.html)?$/.test(location.pathname);
    const paint = () => {
      bb.title = T('ថយក្រោយ', 'Back'); fb.title = T('ទៅមុខ', 'Forward');
      bb.setAttribute('aria-label', bb.title); fb.setAttribute('aria-label', fb.title);
      const ob = own('back'), of = own('fwd');
      if (ob && of && !ob.closest('[hidden]')) { bb.disabled = ob.disabled && (!N || !N.canGoBack); fb.disabled = of.disabled && (!N || !N.canGoForward); return; }
      bb.disabled = isHome() && !!N && !N.canGoBack;
      fb.disabled = !!N && !N.canGoForward;
    };
    nav.onclick = e => {
      const b = e.target.closest('[data-nav]'); if (!b || b.disabled) return;
      const k = b.dataset.nav, o = own(k);
      if (o && !o.disabled && !o.closest('[hidden]')) return o.click();
      if (k === 'fwd') return history.forward();
      if (N && !N.canGoBack && !isHome()) { location.href = '/'; return; }
      history.back();
    };
    paint();
    if (window.LANG && LANG.onChange) LANG.onChange(paint);
    if (N) N.addEventListener('currententrychange', () => setTimeout(paint, 0));
    window.addEventListener('popstate', () => setTimeout(paint, 0));
    window.addEventListener('hashchange', () => setTimeout(paint, 0));
    ['navBack', 'navFwd'].forEach(id => { const o = document.getElementById(id); if (o) new MutationObserver(paint).observe(o, { attributes: true, attributeFilter: ['disabled'] }); });
    const nb = document.getElementById('navbar');
    if (nb) new MutationObserver(paint).observe(nb, { attributes: true, attributeFilter: ['hidden'] });
  }

  const T = (km, en) => (window.LANG ? LANG.t(km, en) : km);

  // ---------- Who is signed in + Log out (Kim, 28 Nov 2026, option B) ----------
  // Name: saved by the home menu (steel_me.name), else the Google sign-in, else the Employee ID / email.
  function who() {
    let tok = '', me = null, p = {};
    try { tok = localStorage.getItem('fr_id_token') || ''; me = JSON.parse(localStorage.getItem('steel_me') || 'null'); } catch (e) { /* private window */ }
    if (!tok) return null;
    try {
      const b = atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
      p = JSON.parse(new TextDecoder().decode(Uint8Array.from(b, c => c.charCodeAt(0))));
    } catch (e) { /* not readable: name only */ }
    const email = String(p.email || '');
    if (p.exp && p.exp * 1000 < Date.now()) return null;
    const name = (me && me.name) || p.name || (/@id\.isteel$/.test(email) ? 'ID ' + email.split('@')[0] : email.split('@')[0]);
    return name ? { name: name, email: email } : null;
  }
  const initials = n => { const w = String(n).replace(/^ID /, '').trim().split(/\s+/); const a = w.map(x => x[0]).filter(c => /[A-Za-z0-9]/.test(c)); return (a.length ? a.slice(0, 2).join('') : '👤').toUpperCase(); };
  const escT = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function logOut() {
    if (!confirm(T('ចាកចេញ?', 'Log out?'))) return;
    try {
      ['fr_id_token', 'steel_me'].forEach(k => localStorage.removeItem(k));
      Object.keys(localStorage).forEach(k => { if (k.indexOf('home_c_') === 0) localStorage.removeItem(k); });
      localStorage.setItem('isteel_out', '1');   // the sign-in screen won't pick the Google account again by itself
    } catch (e) { /* private window */ }
    try { if (window.google && google.accounts) google.accounts.id.disableAutoSelect(); } catch (e) { /* no Google here */ }
    (inFrame ? window.top : window).location.href = ROOT;
  }
  function meCss() {
    if (document.getElementById('vmMeCss')) return;
    const st = document.createElement('style');
    st.id = 'vmMeCss';
    st.textContent = '.vm-av{flex:none;width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,#61cbf4,#1d6fb8);color:#fff;display:grid;place-items:center;font:800 12px system-ui,sans-serif}' +
      'nav.tabs .vm-me{display:none}' +
      '@media (min-width:900px){nav.tabs:not([hidden]) .vm-me{display:flex;align-items:center;gap:10px;margin-top:auto;padding:12px 6px 0;border-top:1px solid rgba(255,255,255,.15);color:#fff}' +
      'nav.tabs .vm-me b{flex:1;min-width:0;font-size:14px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      'nav.tabs .vm-me button{flex:none;width:38px;height:38px;padding:0;margin:0;border-radius:10px;display:grid;place-items:center;background:rgba(229,57,53,.18);color:#ff8a80;font-size:18px;border:1px solid rgba(229,57,53,.45);cursor:pointer}' +
      'nav.tabs .vm-me button:hover{background:rgba(229,57,53,.32)}}' +
      '.set-me{display:flex;align-items:center;gap:10px;padding:8px 8px 10px;margin-bottom:4px;border-bottom:1px solid #e3e9f0}.set-me b{font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:220px}' +
      '.set-out{display:flex;align-items:center;gap:10px;margin-top:4px;padding:8px;border-top:1px solid #e3e9f0;border-radius:0 0 10px 10px;color:#c62828;font-weight:700;cursor:pointer}.set-out:hover{background:#fdecea}' +
      '.set-out i{flex:none;width:34px;height:34px;border-radius:18px;background:#fdecea;display:grid;place-items:center;font-style:normal;font-size:16px}' +
      ':root[data-theme="dark"] .set-me,:root[data-theme="dark"] .set-out{border-color:#213852}:root[data-theme="dark"] .set-out{color:#ff8a80}:root[data-theme="dark"] .set-out i,:root[data-theme="dark"] .set-out:hover{background:#3a1a1f}';
    document.head.appendChild(st);
  }
  // Profile photo in the name chip (Kim, 14 Dec 2026): the employee photo from My info, shrunk to 96 px and kept on this device (refreshed every 12 hours).
  const PH_KEY = 'emp_photo';
  function photoCache() { try { return JSON.parse(localStorage.getItem(PH_KEY) || 'null'); } catch (e) { return null; } }
  function paintPhoto() {
    const c = photoCache(), tok = (() => { try { return localStorage.getItem('fr_id_token') || ''; } catch (e) { return ''; } })();
    document.querySelectorAll('.vm-av').forEach(el => {
      if (c && c.d && c.t === tok.slice(-24)) { el.style.backgroundImage = 'url(' + c.d + ')'; el.style.backgroundSize = 'cover'; el.style.backgroundPosition = 'center'; el.style.color = 'transparent'; }
    });
  }
  let photoAsked = false;
  function loadPhoto() {
    if (photoAsked) return; photoAsked = true;
    try {
      const tok = localStorage.getItem('fr_id_token'); if (!tok) return;
      const c = photoCache(), key = tok.slice(-24);
      if (c && c.t === key && Date.now() - c.at < 12 * 3600 * 1000) { paintPhoto(); return; }
      const go = () => {
        const url = (window.APP_CONFIG || {}).API_URL; if (!url) return;
        fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'myPhoto', token: tok, payload: {} }) })
          .then(r => r.json()).then(d => {
            const src = d && d.ok && d.data && d.data.photo;
            const save = dataUrl => { try { localStorage.setItem(PH_KEY, JSON.stringify({ t: key, at: Date.now(), d: dataUrl || '' })); } catch (e) { /* full */ } paintPhoto(); };
            if (!src) { save(''); return; }
            const im = new Image();
            im.onload = () => { const cv = document.createElement('canvas'); cv.width = cv.height = 96; const x = cv.getContext('2d'), s = Math.min(im.width, im.height);
              x.drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, 96, 96); save(cv.toDataURL('image/jpeg', 0.8)); };
            im.onerror = () => save(''); im.src = src;
          }).catch(() => {});
      };
      if (window.APP_CONFIG) return go();
      const sc = document.createElement('script'); sc.src = ROOT + 'config.js'; sc.onload = go; document.head.appendChild(sc);
    } catch (e) { /* never in the way */ }
  }
  /** Bottom of the computer side menu: name + ⎋. */
  function sideMe() {
    const nav = document.querySelector('nav.tabs');
    if (!nav) return;
    const u = who();
    let el = nav.querySelector('.vm-me');
    if (!u) { if (el) el.remove(); return; }
    meCss();
    const html = '<span class="vm-av">' + escT(initials(u.name)) + '</span><b title="' + escT(u.email) + '">' + escT(u.name) + '</b><button type="button" title="' + escT(T('ចាកចេញ', 'Log out')) + '" aria-label="' + escT(T('ចាកចេញ', 'Log out')) + '">⎋</button>';
    if (!el) { el = document.createElement('div'); el.className = 'vm-me'; nav.appendChild(el); }
    if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; el.querySelector('button').onclick = e => { e.preventDefault(); e.stopPropagation(); logOut(); }; }
    paintPhoto(); loadPhoto();
  }
  /** The ⚙️ button: the app's own language and dark buttons move into its menu, so they keep working as before. */
  function buildMenu(lang, sw) {
    const theme = document.getElementById('themeBtn');
    if (!theme || document.getElementById('setBtn') || lang.closest('#root')) return;   // Delivery (React) keeps its bar
    const st = document.createElement('style');
    st.textContent = '.set-wrap{flex:none;display:inline-flex}' +
      '.set-btn{flex:none;width:36px;height:36px;padding:0;margin:0;border-radius:50%;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.12);color:#fff;font-size:17px;line-height:1;display:grid;place-items:center;cursor:pointer}' +
      '.set-btn[aria-expanded="true"]{background:rgba(255,255,255,.28)}' +
      '.set-menu{position:fixed;z-index:1000;min-width:232px;padding:6px;display:grid;gap:2px;background:#fff;color:#011e41;border:1px solid #d6dee8;border-radius:14px;box-shadow:0 12px 30px rgba(1,30,65,.22);font:14px "Noto Sans Khmer",system-ui,sans-serif}' +
      '.set-menu[hidden]{display:none}.set-row{display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:10px;cursor:pointer}.set-row:hover{background:#eef3f9}' +
      '.set-menu .lang-btn,.set-menu #themeBtn{flex:none;margin:0;height:34px;min-width:34px;background:#eef3f9!important;border:1px solid #d6dee8!important;color:#011e41!important;border-radius:18px;box-shadow:none}' +
      '.set-menu .vm-sw{border-color:#cfd8e3;margin:0}.set-menu .vm-sw button{color:#011e41}.set-menu .vm-sw button.on{background:#dbe6f3}' +
      ':root[data-theme="dark"] .set-menu{background:#0d1e32;color:#e6eef7;border-color:#213852}:root[data-theme="dark"] .set-row:hover{background:#112d48}' +
      ':root[data-theme="dark"] .set-menu .lang-btn,:root[data-theme="dark"] .set-menu #themeBtn{background:#112d48!important;border-color:#213852!important;color:#e6eef7!important}' +
      ':root[data-theme="dark"] .set-menu .vm-sw button.on{background:#1d3d5e}' +
      '@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) .set-menu{background:#0d1e32;color:#e6eef7;border-color:#213852}:root:not([data-theme="light"]) .set-row:hover{background:#112d48}' +
      ':root:not([data-theme="light"]) .set-menu .lang-btn,:root:not([data-theme="light"]) .set-menu #themeBtn{background:#112d48!important;border-color:#213852!important;color:#e6eef7!important}' +
      ':root:not([data-theme="light"]) .set-menu .vm-sw button.on{background:#1d3d5e}}';
    document.head.appendChild(st);
    const wrap = document.createElement('span');
    wrap.className = 'set-wrap';
    wrap.innerHTML = '<button type="button" class="set-btn" id="setBtn" aria-haspopup="true" aria-expanded="false"></button><div class="set-menu" id="setMenu" role="menu" hidden></div>';
    lang.parentNode.insertBefore(wrap, lang);
    const btn = wrap.firstChild, menu = wrap.lastChild;
    btn.textContent = '⚙️';
    const labels = [];
    const row = (ctrl, km, en) => {
      const r = document.createElement('div'), l = document.createElement('span');
      r.className = 'set-row'; l.className = 'set-lb'; l.dataset.km = km; l.dataset.en = en; labels.push(l);
      r.appendChild(ctrl); r.appendChild(l);
      // Tapping the words works like tapping the button next to them.
      r.onclick = e => { if ((e.target === l || e.target === r) && ctrl.tagName === 'BUTTON') ctrl.click(); };
      menu.appendChild(r);
    };
    row(lang, 'ភាសា', 'Language');
    row(sw, 'ទូរស័ព្ទ · កុំព្យូទ័រ', 'Phone · Computer');
    row(theme, 'ងងឹត · ភ្លឺ', 'Dark · Light');
    meCss();
    const meRow = document.createElement('div'), outRow = document.createElement('div');
    meRow.className = 'set-me'; outRow.className = 'set-out'; outRow.setAttribute('role', 'menuitem');
    menu.insertBefore(meRow, menu.firstChild); menu.appendChild(outRow);
    outRow.onclick = e => { e.stopPropagation(); logOut(); };
    const paintMe = () => {
      const u = who();
      meRow.hidden = outRow.hidden = !u;
      if (!u) return;
      meRow.innerHTML = '<span class="vm-av">' + escT(initials(u.name)) + '</span><b title="' + escT(u.email) + '">' + escT(u.name) + '</b>';
      outRow.innerHTML = '<i>⎋</i>' + escT(T('ចាកចេញ', 'Log out'));
      paintPhoto(); loadPhoto();
    };
    const paint = () => { labels.forEach(l => { l.textContent = T(l.dataset.km, l.dataset.en); }); btn.title = T('ការកំណត់', 'Settings'); btn.setAttribute('aria-label', btn.title); };
    paint();
    if (window.LANG && LANG.onChange) LANG.onChange(paint);
    const open = v => {
      if (v) {   // fixed under the button, so a rounded bar that clips its content can't hide the menu
        paintMe();
        const b = btn.getBoundingClientRect();
        menu.style.top = Math.round(b.bottom + 8) + 'px';
        menu.style.right = Math.max(8, Math.round(document.documentElement.clientWidth - b.right)) + 'px';
      }
      menu.hidden = !v; btn.setAttribute('aria-expanded', String(!!v));
    };
    btn.onclick = e => { e.stopPropagation(); open(menu.hidden); };
    document.addEventListener('click', e => { if (!menu.hidden && !wrap.contains(e.target)) open(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') open(false); });
    window.addEventListener('resize', () => open(false));
    window.addEventListener('scroll', () => open(false), { passive: true });
  }
  /**
   * Delivery (React) keeps its own buttons, so they are not moved into a menu (React still owns them): a ⚙️ button
   * only shows or hides them under the bar, which leaves room for ‹ ›.
   */
  function reactGear() {
    const sw = document.getElementById('vmSw');
    const bar = sw && sw.parentNode;
    if (!bar || !sw.closest('#root')) return null;
    let g = document.getElementById('vmGear');
    if (g) return g;
    const st = document.createElement('style');
    st.textContent = '.vm-dd>*:not(.vm-nav):not(#vmGear){display:none!important}' +
      '.vm-dd.open>*:not(.vm-nav):not(#vmGear){display:inline-flex!important;position:fixed;right:22px;z-index:1001}' +
      '.vm-dd.open>.lang-btn{top:calc(70px + env(safe-area-inset-top));height:32px}.vm-dd.open>.vm-sw{top:calc(112px + env(safe-area-inset-top))}' +
      '.vm-dd.open>.vm-sw~*:not(.vm-nav):not(#vmGear){top:calc(158px + env(safe-area-inset-top));width:40px;height:32px}' +
      '.vm-dd.open::before{content:"";position:fixed;z-index:1000;top:calc(60px + env(safe-area-inset-top));right:10px;width:104px;height:142px;border-radius:14px;background:#091f3f;border:1px solid rgba(255,255,255,.2);box-shadow:0 12px 30px rgba(1,30,65,.35)}' +
      '#vmGear{flex:none;width:32px;height:32px;padding:0;margin:0;border-radius:50%;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.12);color:#fff;font-size:16px;line-height:1;display:grid;place-items:center;cursor:pointer}';
    document.head.appendChild(st);
    g = document.createElement('button');
    g.type = 'button'; g.id = 'vmGear'; g.textContent = '⚙️';
    g.title = T('ការកំណត់', 'Settings'); g.setAttribute('aria-label', g.title);
    bar.appendChild(g);
    bar.classList.add('vm-dd');
    g.onclick = e => { e.stopPropagation(); bar.classList.toggle('open'); };
    document.addEventListener('click', e => { if (bar.classList.contains('open') && !bar.contains(e.target)) bar.classList.remove('open'); });
    window.addEventListener('scroll', () => bar.classList.remove('open'), { passive: true });
    return g;
  }
  // Apps that draw their bar later (Delivery is React) get the switch as soon as the language button appears.
  function watch() {
    addButton();
    sideMe();
    const mo = new MutationObserver(() => {
      if (!document.getElementById('vmSw')) addButton(); else if (!document.getElementById('vmNav')) addNav();
      const nav = document.querySelector('nav.tabs');
      if (nav && !nav.querySelector('.vm-me') && who()) sideMe();
    });
    if (window.LANG && LANG.onChange) LANG.onChange(sideMe);
    window.addEventListener('storage', e => { if (e.key === 'fr_id_token' || e.key === 'steel_me') sideMe(); });
    mo.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  // 💬 Comment button for admins (Kim, 27 Nov 2026): feedback.js sits next to this file
  try { const me = JSON.parse(localStorage.getItem('steel_me') || 'null'); if (me && me.role === 'admin') {
    const s = document.createElement('script'); s.src = new URL('feedback.js?v=20261127a', document.currentScript ? document.currentScript.src : location.href).href; s.defer = true; document.head.appendChild(s); } } catch (e) { /* private window */ }
  window.addEventListener('load', () => { if (document.getElementById('vmSw')) unfreeze(); });
  // ---------- Usage ping (Kim, 28 Nov 2026) ----------
  // One tiny "opened" note to the main API, a few seconds after the page has loaded and at most once per app per 30 minutes
  // on this device, so nothing waits for it and the app is never slowed down. 👥 Users › 📈 adds them up.
  function usagePing() {
    try {
      if (/[?&]demo\b/.test(location.search) || (window !== window.top && !inFrame)) return;
      const tok = localStorage.getItem('fr_id_token');
      if (!tok) return;
      const app = (location.pathname.replace(/^\/+|\/+$/g, '').split('/')[0] || 'home').toLowerCase();
      const key = 'isteel_ping_' + app, last = Number(localStorage.getItem(key) || 0);
      if (Date.now() - last < 30 * 60 * 1000) return;
      const send = () => {
        const url = (window.APP_CONFIG || {}).API_URL;
        if (!url) return;
        localStorage.setItem(key, String(Date.now()));
        fetch(url, { method: 'POST', mode: 'no-cors', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'usagePing', token: tok, payload: { app: app, device: phoneDevice ? 'phone' : 'computer' } }) }).catch(() => {});
      };
      if (window.APP_CONFIG) return send();
      const s = document.createElement('script');   // apps that keep their own config: read the main one
      s.src = ROOT + 'config.js'; s.onload = send; document.head.appendChild(s);
    } catch (e) { /* never in the way */ }
  }
  window.addEventListener('load', () => setTimeout(usagePing, 3500));
  // Excel download buttons (Kim, 11 Dec 2026): only Admin and Supervisor see them, in every app. The role is the one the home menu saved
  // (steel_me.role); uploads, templates and "paste from Excel" are not downloads and stay. The server still decides what each person may open.
  function hideExcel() {
    let role = '', job = '';
    try { const me = JSON.parse(localStorage.getItem('steel_me') || 'null') || {}; role = String(me.role || '').toLowerCase(); job = String(me.job || '').toLowerCase(); } catch (e) { /* private window */ }   // a supervisor has role 'reviewer' and job 'supervisor'
    if (role === 'admin' || role === 'reviewer' || role === 'supervisor' || job === 'admin' || job === 'supervisor' || job === 'reviewer' || job === 'executive' || /[?&]demo\b/.test(location.search)) return;
    const keep = /upload|template|គំរូ|បញ្ចូល|choose|ជ្រើស|paste|បិទភ្ជាប់|outlook|⬆/i;
    const sweep = root => {
      (root.querySelectorAll ? root.querySelectorAll('button,a,label,.btn,.fb-btn') : []).forEach(el => {
        if (el.hasAttribute('data-xl-off')) return;
        const tx = (el.textContent || '').trim();
        if (tx.length > 60 || !/excel/i.test(tx) || keep.test(tx) || el.closest('details,summary')) return;
        el.setAttribute('data-xl-off', '1'); el.style.setProperty('display', 'none', 'important');
      });
    };
    let t = 0;
    const run = () => { clearTimeout(t); t = setTimeout(() => sweep(document), 60); };
    new MutationObserver(run).observe(document.documentElement, { childList: true, subtree: true });
    sweep(document);
  }
  hideExcel();
  window.VIEW_MODE = { get, pick, who, logOut, sideMe };
})();
