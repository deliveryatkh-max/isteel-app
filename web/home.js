// Home menu: one tile per app. Each person sees only the apps ticked for them in the Users sheet
// (one tick box column per app, added by the Apps Script). Adding an app = one line in APPS + one column.
(function () {
  'use strict';

  // Colourful flat icons in web/icons/ (Fluent Emoji Flat, MIT licence).
  // url '' = not built yet: the tile shows "Coming soon".
  const APPS = [
    { key: 'fuel', kh: 'ចាក់សាំង', en: 'Fuel Refill', url: 'fuel/' },
    { key: 'transport', kh: 'ដឹកជញ្ជូន', en: 'Transport', url: 'delivery/' },
    { key: 'overtime', kh: 'ថែមម៉ោង', en: 'Overtime', url: 'overtime/' },
    { key: 'meeting', kh: 'ប្រជុំ', en: 'Meetings', url: 'minutes/' },
    { key: 'incident', kh: 'គ្រោះថ្នាក់', en: 'Incident Report', url: 'incident/' },
    { key: 'inbound', kh: 'ទទួលទំនិញ', en: 'Inbound', url: 'inbound/' },
    { key: 'stockcount', kh: 'ការរាប់ស្តុក', en: 'Stock Count', url: 'stock-count/' },
    { key: 'dataentry', kh: 'បញ្ចូលទិន្នន័យ', en: 'Data Entry', url: 'dataentry/' },
    { key: 'safety', kh: 'សុវត្ថិភាព & 5S', en: 'Safety & 5S', url: 'safety/' },
    { key: 'scale', kh: 'ជញ្ជីងឡាន', en: 'Truck Scale', url: 'scale/' },
    { key: 'calendar', kh: 'ប្រតិទិន', en: 'Calendar', url: 'calendar/' },
    { key: 'dashboard', kh: 'Dashboard', en: 'Dashboards', url: 'dashboards/' },
    // Everyone (switched off in the Gallery Manager's Settings): every ad, to watch again (Kim, 30 Oct 2026).
    { key: 'gallery', kh: 'វិចិត្រសាល', en: 'Gallery', url: 'gallery/' },
    // Admins only: post and manage the startup ads of every app.
    { key: 'adsmgr', kh: 'គ្រប់គ្រងវិចិត្រសាល', en: 'Gallery Manager', url: 'gallery/#/manage' },
    // Admins only: the server adds 'users' for Role = admin (User Management, 28 Oct 2026).
    { key: 'users', kh: 'អ្នកប្រើប្រាស់', en: 'Users', url: 'users/' },
  ];

  const CFG = window.APP_CONFIG || {};
  const TOKEN_KEY = 'fr_id_token';      // shared with every app on this site: sign in once
  const CACHE_KEY = 'home_c_';
  const $ = s => document.querySelector(s);
  const t = (km, en) => window.LANG ? LANG.t(km, en) : km;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* private mode */ } };

  function decodeJwt(t) {
    try { return JSON.parse(decodeURIComponent(escape(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); }
    catch (e) { return null; }
  }
  const claims = () => decodeJwt(get(TOKEN_KEY) || '');
  const tokenValid = () => { const c = claims(); return !!(c && c.exp * 1000 > Date.now() + 60000); };
  const email = () => { const c = claims(); return c && c.email ? String(c.email).toLowerCase() : ''; };

  let toastTimer = 0;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg; el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }

  async function api(action, payload) {
    let res, data;
    try {
      res = await fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, token: get(TOKEN_KEY), payload: payload || {} }) });
      data = await res.json();
    } catch (e) {
      throw Object.assign(new Error(t('មិនអាចភ្ជាប់អ៊ីនធឺណិត។ សូមព្យាយាមម្តងទៀត។', 'No connection. Please try again.')), { code: 'NET' });
    }
    if (!data.ok) {
      const code = (String(data.error).match(/^(AUTH|NOACCESS):/) || [])[1] || '';
      throw Object.assign(new Error(String(data.error).replace(/^(AUTH|NOACCESS):\s*/, '')), { code });
    }
    if (data.session) set(TOKEN_KEY, data.session);   // stay signed in: the server renews the sign-in
    return data.data;
  }

  // ---------- Screens ----------
  let screen = null;   // redraws the current screen when the language changes
  function renderMenu(d, fromCache) {
    // Saved copy says picture mode: wait for the fresh answer first (it may have changed, e.g. Admin)
    if (fromCache && d && d.user && d.user.pic) { $('#view').innerHTML = '<div class="spinner"></div>'; return; }
    screen = () => renderMenu(d);
    $('#outBtn').hidden = false;
    const name = (d.user && d.user.name) || email();
    $('#who').textContent = name;
    // The OT form starts on the signed-in person's own Employee ID (Kim, 2026-10-11).
    if (d.user && 'employeeId' in d.user) set('steel_me', JSON.stringify({ id: d.user.employeeId || '', role: d.user.role || '', job: d.user.job || '', dept: d.user.dept || '', name: d.user.name || '' }));   // role: 💬 Comment button for admins
    // Picture mode (Kim, 13 Dec 2026): drivers who cannot read go to big-picture screens (after steel_me is saved, so the apps know who is signed in). ?classic=1 shows the normal menu.
    try { localStorage.setItem('pic_on', d.user && d.user.pic ? '1' : ''); } catch (e) { /* ignore */ }
    if (d.user && d.user.pic) { try { localStorage.setItem('pic_apps', JSON.stringify(d.apps || [])); } catch (e) { /* ignore */ } }
    if (d.user && d.user.pic && !/[?&]classic=1/.test(location.search)) { location.replace('picture/'); return; }
    // One 🖼️ Gallery tile (Kim, 1 Nov 2026): the Gallery Manager lives inside it as admin-only tabs,
    // so admins always get the tile (even with the Gallery switched off for everyone) and no separate manager tile.
    const admin = (d.user && d.user.role === 'admin') || d.apps.indexOf('adsmgr') >= 0;
    const apps = d.apps.filter(k => k !== 'adsmgr').concat(admin && d.apps.indexOf('gallery') < 0 ? ['gallery'] : []);
    // Admins may open every app, so a new app's tile shows for them even before the Fuel Code.gs with its tick box
    // column is pasted (Safety Walk, 4 Nov 2026). Everyone else still needs the tick box.
    if (admin) APPS.forEach(a => { if (a.url && a.key !== 'adsmgr' && apps.indexOf(a.key) < 0) apps.push(a.key); });
    // Dashboards tile: admins only (Kim, 6 Dec 2026). Others no longer see it even if ticked.
    // Apps the person cannot use stay on the screen, grey and not clickable (Kim, 10 Dec 2026). Dashboards, Users and the Gallery Manager stay admin-only (hidden, not greyed).
    const mine = APPS.filter(a => a.url && a.key !== 'adsmgr' && (a.key === 'users' || a.key === 'dashboard' ? apps.indexOf(a.key) >= 0 && admin : apps.indexOf(a.key) >= 0));   // Kim, 10 Dec 2026: no more grey tiles, only the apps the person can open
    const locked = a => apps.indexOf(a.key) < 0;
    $('#view').innerHTML = mine.length ? `
      <p class="hello">${t('សួស្តី', 'Hello')} <b>${esc(name)}</b> · ${t('ជ្រើសរើសកម្មវិធី', 'Choose an app')}</p>
      <div class="grid">${mine.map(a => {
        // Reviewers see how many entries are waiting for them (sent by the server for reviewers only).
        const wait = Number((d.badges || {})[a.key]) || 0;
        const inner = `<span class="ico"><img src="icons/${esc(a.key)}.svg" alt="" width="53" height="53"></span>
          ${wait ? `<span class="count" aria-hidden="true">${wait > 99 ? '99+' : wait}</span>` : ''}
          <span class="t">${esc(t(a.kh, a.en))}</span>
          ${a.url ? '' : `<span class="badge">${t('មកដល់ឆាប់ៗ', 'Coming soon')}</span>`}
          ${wait ? `<span class="wait">${a.key === 'transport' ? t('ឡានរង់ចាំ', 'Trucks waiting') : t('រង់ចាំពិនិត្យ', 'Waiting for review')} ${wait}</span>` : ''}`;
        if (locked(a)) return `<div class="tile locked" aria-disabled="true" title="${esc(t('អ្នកមិនមានសិទ្ធិ', 'No access'))}">${inner}<span class="lock" aria-hidden="true">🔒</span></div>`;
        return a.url ? `<a class="tile" href="${esc(a.url)}">${inner}</a>`
          : `<button type="button" class="tile soon" data-soon="${esc(t(a.kh, a.en))}">${inner}</button>`;
      }).join('')}</div>` : `
      <div class="card"><div class="big">🗂️</div><h2>${t('មិនទាន់មានកម្មវិធី', 'No apps yet')}</h2>
        <p>${t('សូមស្នើអ្នកគ្រប់គ្រងឲ្យធីកកម្មវិធីសម្រាប់អ្នក។', 'Ask the admin to tick your apps in the Users sheet.')}</p>
        <button class="btn" id="retry">${t('ព្យាយាមម្តងទៀត', 'Try again')}</button></div>`;
    fitGrid();
    askPassword(d);
    askProfile(d);
    askPush(d);
    document.querySelectorAll('[data-soon]').forEach(b => b.onclick = () => toast(b.dataset.soon + ' · ' + t('មកដល់ឆាប់ៗ', 'Coming soon')));
    if ($('#retry')) $('#retry').onclick = load;
  }

  // ---------- Phone notifications (Kim, 13 Dec 2026): OT approved / rejected and Admin announcements, free web push ----------
  const b64ToU8 = s => { s = String(s).replace(/\s|['"]/g, '');
    if (!/^[A-Za-z0-9_-]{80,}$/.test(s)) throw new Error('The push key in Master App is not set right. Open Apps Script › setPush, paste the real VAPID_PUBLIC (no < > signs), run again.'); s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const r = atob(s), o = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; };
  const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent);
  async function pushSubscribe(key) {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    try {   // a phone allowed under an older key must be renewed
      const want = b64ToU8(key), have = sub && sub.options && sub.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
      if (sub && (!have || have.length !== want.length || have.some((v, i) => v !== want[i]))) { await sub.unsubscribe(); sub = null; }
    } catch (e) {}
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(key) });
    await api('pushSave', { sub: sub.toJSON(), device: /Mobi|Android|iPhone/.test(navigator.userAgent) ? 'phone' : 'computer' });
    set('push_saved', String(Date.now()));
  }
  async function askPush(d) {
    try {
      if (!pushOk() || !d.user || !d.user.employeeId || document.getElementById('pushCard')) return;
      if (Notification.permission === 'denied') return;
      const k = await api('pushKey', {});
      if (!k || !k.on || !k.key) return;
      if (Notification.permission === 'granted') {   // already allowed: keep this phone's address fresh once a day
        if (/[?&]push=1/.test(location.search) || get('push_user') !== String(d.user.employeeId) || Date.now() - Number(get('push_saved') || 0) > 86400000) { set('push_user', String(d.user.employeeId)); pushSubscribe(k.key).catch(() => {}); }
        return;
      }
      if (!/[?&]push=1/.test(location.search) && Date.now() - Number(get('push_later') || 0) < 7 * 86400000) return;
      const needHome = isIos() && !standalone();
      const box = document.createElement('div');
      box.id = 'pushCard'; box.className = 'card';
      box.style.cssText = 'background:#fff4d6;border:1px solid #f0c75e;color:#5a4000;margin:8px 0;padding:12px;border-radius:14px';
      box.innerHTML = `<b>🔔 ${t('ទទួលការជូនដំណឹងលើទូរស័ព្ទ', 'Get alerts on your phone')}</b><div style="margin:4px 0 8px;font-size:13px">${t('OT ត្រូវបានអនុម័ត ឬបដិសេធ និងព័ត៌មានពី Admin។', 'OT approved or rejected, and news from Admin.')}${needHome ? '<br>' + t('សូមបន្ថែមកម្មវិធីទៅ Home Screen ជាមុនសិន (ចុច Share → Add to Home Screen)។', 'First add the app to your Home Screen (Share → Add to Home Screen).') : ''}</div>
        <div style="display:flex;gap:8px">${needHome ? '' : `<button type="button" class="btn ok" id="pushYes">${t('អនុញ្ញាត', 'Allow')}</button>`}<button type="button" class="btn" id="pushNo">${t('ពេលក្រោយ', 'Not now')}</button></div>`;
      const v = document.getElementById('view');
      v.insertBefore(box, v.firstChild);
      box.querySelector('#pushNo').onclick = () => { set('push_later', String(Date.now())); box.remove(); };
      const yes = box.querySelector('#pushYes');
      if (yes) yes.onclick = async () => {
        yes.disabled = true;
        try {
          const r = await Notification.requestPermission();
          if (r === 'granted') { await pushSubscribe(k.key); box.remove(); toast('🔔 ' + t('បានបើកការជូនដំណឹង', 'Notifications are on')); }
          else { set('push_later', String(Date.now())); box.remove(); }
        } catch (e) { yes.disabled = false; toast(String((e && e.message) || e)); }
      };
    } catch (e) { /* the card is optional: the menu works without it */ }
  }

  // First login (Kim, 8 Dec 2026): a password the admin set asks the person to change it. "Later" hides it for this visit only.
  let pwDone = false;
  function askPassword(d) {
    if (pwDone || !(d.user && d.user.mustPw) || document.getElementById('pwp')) return;
    const box = document.createElement('div');
    box.id = 'pwp'; box.className = 'pwp'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    box.innerHTML = `<form class="pwp-box" id="pwpForm">
      <h2>🔑 ${t('ប្តូរពាក្យសម្ងាត់', 'Change your password')}</h2>
      <p>${t('ពាក្យសម្ងាត់នេះត្រូវបានកំណត់ដោយ Admin។ សូមប្តូរទៅជាពាក្យសម្ងាត់ផ្ទាល់ខ្លួន។', 'Your password was set by the admin. Please change it to one only you know.')}</p>
      <label>${t('ពាក្យសម្ងាត់បច្ចុប្បន្ន', 'Current password')}<input type="password" id="pwpOld" autocomplete="current-password" required></label>
      <label>${t('ពាក្យសម្ងាត់ថ្មី (យ៉ាងតិច ៦ តួ)', 'New password (numbers only, at least 6 digits)')}<input type="password" id="pwpNew" inputmode="numeric" pattern="[0-9]*" autocomplete="new-password" minlength="6" maxlength="64" required></label>
      <label>${t('បញ្ជាក់ពាក្យសម្ងាត់ថ្មី', 'Confirm new password')}<input type="password" id="pwpNew2" inputmode="numeric" pattern="[0-9]*" autocomplete="new-password" minlength="6" maxlength="64" required></label>
      <p class="pwp-err" id="pwpErr" hidden></p>
      <div class="pwp-btns">
        <button type="submit" class="btn ok" id="pwpGo">${t('ប្តូរ', 'Change')}</button>
      </div></form>`;
    document.body.appendChild(box);
    const err = box.querySelector('#pwpErr'), go = box.querySelector('#pwpGo');
    box.querySelector('#pwpForm').onsubmit = async e => {
      e.preventDefault();
      const o = box.querySelector('#pwpOld').value, n = box.querySelector('#pwpNew').value, n2 = box.querySelector('#pwpNew2').value;
      if (n !== n2) { err.textContent = t('ពាក្យសម្ងាត់ថ្មីទាំងពីរមិនដូចគ្នា', 'The two new passwords do not match'); err.hidden = false; return; }
      go.disabled = true; err.hidden = true;
      try {
        await api('pwChange', { old: o, pw: n });
        pwDone = true; box.remove();
        toast(t('បានប្តូរពាក្យសម្ងាត់', 'Password changed'));
      } catch (ex) {
        err.textContent = ex.message; err.hidden = false; go.disabled = false;
      }
    };
    box.querySelector('#pwpOld').focus();
  }

  // One-time profile check (Kim, 11 Dec 2026): until the person saves My info once, a blocking box sends them there.
  function askProfile(d) {
    if (!(d.user && d.user.mustProfile) || d.user.mustPw || document.getElementById('pfp')) return;
    const box = document.createElement('div');
    box.id = 'pfp'; box.className = 'pwp'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    box.innerHTML = `<div class="pwp-box"><h2>👤 ${t('ពិនិត្យព័ត៌មានរបស់អ្នក', 'Check your profile')}</h2>
      <p>${t('សូមពិនិត្យ និងរក្សាទុកព័ត៌មាន និងវេនការងាររបស់អ្នកម្តង។', 'Please check your details and shift, and save them once.')}</p>
      <div class="pwp-btns"><a class="btn ok" href="overtime/">${t('បន្ត', 'Continue')}</a></div></div>`;
    document.body.appendChild(box);
  }

  // On a phone every tile fits on one screen: the tiles grow or shrink with the screen height,
  // and go to 3 across when 2 across would make them too small (Kim, 28 Oct 2026). Computers keep the normal grid.
  function fitGrid() {
    const g = document.querySelector('.grid');
    if (!g) return;
    const vw = window.innerWidth, vh = (window.visualViewport && visualViewport.height) || window.innerHeight;
    if (vw >= 640) { g.classList.remove('fit'); g.removeAttribute('style'); return; }
    const n = g.children.length, gap = 10;
    const top = g.getBoundingClientRect().top + window.scrollY;
    const room = vh - top - 14 - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-b')) || 0);
    const height = cols => { const rows = Math.ceil(n / cols); return (room - gap * (rows - 1)) / rows; };
    let cols = 2, h = height(2);
    if (h < 118 && n > 2) { cols = 3; h = height(3); }
    h = Math.max(92, Math.min(170, Math.floor(h)));
    const ico = Math.round(Math.max(44, Math.min(77, h * 0.48)));
    g.classList.add('fit');
    g.classList.toggle('small', h < 125 || cols === 3);
    g.style.cssText = `--cols:${cols};--gap:${gap}px;--tile-h:${h}px;--ico:${ico}px;--img:${Math.round(ico * 0.69)}px`;
  }
  let fitTimer = null;
  const refit = () => { clearTimeout(fitTimer); fitTimer = setTimeout(fitGrid, 60); };
  window.addEventListener('resize', refit);
  window.addEventListener('orientationchange', refit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);

  function renderError(e, canRequest) {
    screen = () => renderError(e, canRequest);
    $('#view').innerHTML = `<div class="card"><div class="big">${canRequest ? '🔒' : '⚠️'}</div>
      <div class="alert bad">${esc(canRequest && window.AccessRequest ? AccessRequest.notAllowed(e.message) : e.message)}</div>
      <p><button class="btn" id="retry">${t('ព្យាយាមម្តងទៀត', 'Try again')}</button><button class="btn" id="out2">${t('ចាកចេញ', 'Sign out')}</button></p>
      ${canRequest ? `<p id="reqBox"><button class="btn ok" id="req">📨 ${t('ស្នើសុំទៅអ្នកគ្រប់គ្រង', 'Request to Admin')}</button></p>` : ''}</div>`;
    $('#retry').onclick = load;
    $('#out2').onclick = signOut;
    if ($('#req')) $('#req').onclick = requestAccess;
  }

  // Opens the request form (request.js): full name, employee ID and department go to the Users sheet.
  function requestAccess() {
    AccessRequest.open({
      call: api,
      onDone: (status, o) => {
        if (o && o.enter) { load(); return; }
        $('#reqBox').innerHTML = status === 'active'
          ? `<div class="alert ok">${t('គណនីរបស់អ្នកបានអនុញ្ញាតហើយ។ ចុច ព្យាយាមម្តងទៀត។', 'Your account is already allowed. Tap Try again.')}</div>`
          : `<div class="alert ok">✅ ${t('សំណើបានផ្ញើទៅអ្នកគ្រប់គ្រង។ សូមរង់ចាំការអនុញ្ញាត រួចចុច ព្យាយាមម្តងទៀត។', 'Request sent to the admin. Once they allow you, tap Try again.')}</div>`;
      },
    });
  }

  function loadGsi() {
    return new Promise((resolve, reject) => {
      if (window.google && google.accounts) return resolve();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = resolve; s.onerror = () => reject(new Error('Could not load Google Sign-In.'));
      document.head.appendChild(s);
    });
  }

  function renderLogin() {
    screen = renderLogin;
    $('#outBtn').hidden = true;
    $('#who').textContent = '';
    // Kim, 28 Nov 2026: poster sign-in screen (picture set in 👥 Users › 🖼) with Google + Employee ID / password.
    $('#view').innerHTML = '';
    ID_LOGIN.poster($('#view'), { url: CFG.API_URL, done: tok => { set(TOKEN_KEY, tok); load(); } });
    $('#gsiButton').innerHTML = '<div class="spinner" style="margin:4px auto"></div>';
    if (!CFG.GOOGLE_CLIENT_ID) { $('#gsiButton').innerHTML = '<div class="alert bad">GOOGLE_CLIENT_ID is missing in config.js</div>'; return; }
    loadGsi().then(() => {
      google.accounts.id.initialize({
        client_id: CFG.GOOGLE_CLIENT_ID, auto_select: !get('isteel_out'),   // not right after ⎋ Log out
        callback: resp => { set(TOKEN_KEY, resp.credential); load(); },
      });
      $('#gsiButton').innerHTML = '';
      google.accounts.id.renderButton($('#gsiButton'), { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', width: ID_LOGIN.width(), locale: t('km', 'en') });
      google.accounts.id.prompt();
    }).catch(e => { $('#gsiButton').innerHTML = `<div class="alert bad">${esc(e.message)}</div>`; });
  }

  function signOut() {
    set(CACHE_KEY + email(), null);
    set('steel_me', null);
    set(TOKEN_KEY, null);
    if (window.google && google.accounts) google.accounts.id.disableAutoSelect();
    renderLogin();
  }

  // Opens at once from the saved menu, then checks with the server in the background.
  // Transport tile (Kim, 22 Nov 2026): trucks waiting at the warehouse (Gate In, no Gate Out yet), from the Delivery server.
  async function transportCount(d, key) {
    const url = (window.DELIVERY_CONFIG || {}).API_URL;
    if (!url || (d.apps || []).indexOf('transport') < 0) return;
    let n;
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'homeCount', token: get(TOKEN_KEY), payload: {} }) });
      const data = await res.json();
      if (data && data.session) set(TOKEN_KEY, data.session);
      if (!data || !data.ok || !data.data) return;   // no Delivery access or old Delivery.gs: no badge change
      n = Number(data.data.waiting) || 0;
    } catch (e) { return; }
    const was = Number((d.badges || {}).transport) || 0;
    if (n === was) return;
    d.badges = Object.assign({}, d.badges);
    if (n) d.badges.transport = n; else delete d.badges.transport;
    set(key, JSON.stringify(d));
    renderMenu(d);
  }

  // quiet = background refresh (new apps ticked, waiting counts): no spinner, redraws only on a change
  async function load(quiet) {
    quiet = quiet === true;
    if (!CFG.API_URL) { renderMenu({ user: { name: 'Demo' }, apps: APPS.map(a => a.key) }); return; }
    if (!tokenValid()) { renderLogin(); return; }
    set('isteel_out', null);
    const key = CACHE_KEY + email();
    let cached = null;
    try { cached = JSON.parse(get(key) || 'null'); } catch (e) { /* ignore */ }
    if (!quiet) {
      if (cached) renderMenu(cached, true); else $('#view').innerHTML = '<div class="spinner"></div>';
      $('#bar').classList.add('busy');
    }
    try {
      const d = await api('home');
      // Keep the last Transport count until the Delivery server answers (no flicker).
      const tw = cached && cached.badges && cached.badges.transport;
      if (tw) d.badges = Object.assign({}, d.badges, { transport: tw });
      set(key, JSON.stringify(d));
      if (window.MENUS && Array.isArray(d.menusOff)) MENUS.set(d.menusOff);   // who sees which menu (👥 Users › Menus)
      if (JSON.stringify(d) !== JSON.stringify(cached) || (cached && cached.user && cached.user.pic)) renderMenu(d);
      transportCount(d, key);
    } catch (e) {
      if (e.code === 'AUTH') { set(TOKEN_KEY, null); renderLogin(); }
      else if (quiet) throw e;
      // Apps Script not updated yet: show today's apps (each app still checks access when opened).
      else if (/Unknown action/i.test(e.message)) renderMenu({ user: { name: email() }, apps: ['fuel', 'dashboard'] });
      else if (e.code === 'NOACCESS') { set(key, null); renderError(e, true); }
      else if (!cached) renderError(e, false);
      else if (navigator.onLine !== false) toast(e.message);   // offline: the dot under STEEL already says so
    } finally {
      $('#bar').classList.remove('busy');
    }
  }

  // Light / dark, shared with the Fuel Refill app.
  const prefersDark = () => window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
  function paintTheme() {
    const t = document.documentElement.getAttribute('data-theme') || (prefersDark() ? 'dark' : 'light');
    $('#themeBtn').textContent = t === 'dark' ? '☀️' : '🌙';
  }
  $('#themeBtn').onclick = () => {
    const now = document.documentElement.getAttribute('data-theme') || (prefersDark() ? 'dark' : 'light');
    const next = now === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    set('fr_theme', next);
    paintTheme();
  };
  $('#outBtn').onclick = signOut;
  if (window.LANG) {
    LANG.button($('#langBtn'));
    LANG.onChange(() => { paintLabels(); paintNet(); paintInstall(); if (screen) screen(); });
  }

  // ---------- Install on the phone, and offline ----------
  // The service worker (sw.js) keeps every screen on the phone, so the menu opens at once even on weak 4G.
  const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const HIDE_KEY = 'steel_install_hide';
  let installEvt = null;
  function paintNet() {
    const el = $('#net');
    const off = navigator.onLine === false;
    const ready = 'serviceWorker' in navigator && !!navigator.serviceWorker.controller;
    // Only a real loss of internet is shown; the "works offline" note was removed (Kim, 2026-10-11).
    el.hidden = !off;
    el.classList.toggle('off', off);
    el.textContent = off ? t('គ្មានអ៊ីនធឺណិត', 'Offline') : '';
  }
  function paintInstall() {
    const box = $('#install');
    const hidden = Number(get(HIDE_KEY) || 0) > Date.now();
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
    if (standalone() || hidden || (!installEvt && !ios)) { box.hidden = true; fitGrid(); return; }
    box.hidden = false;
    box.innerHTML = `<img src="icons/isi-logo.png" alt="" width="44" height="44">
      <div class="txt"><b>${t('ដំឡើង STEEL លើទូរស័ព្ទ', 'Install STEEL on your phone')}</b>
        <small>${installEvt ? t('បើកលឿន ប្រើបានទោះអ៊ីនធឺណិតខ្សោយ', 'Opens fast, works on weak internet')
          : t('ចុច Share <svg class="share" viewBox="0 0 24 24" width="15" height="15" aria-label="Share"><path d="M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg> រួច “Add to Home Screen”', 'Tap Share <svg class="share" viewBox="0 0 24 24" width="15" height="15" aria-label="Share"><path d="M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg> then “Add to Home Screen”')} · <a href="install/">${t('មើលរបៀប', 'How?')}</a></small></div>
      ${installEvt ? `<button type="button" class="btn ok" id="installGo">${t('ដំឡើង', 'Install')}</button>` : ''}
      <button type="button" class="x" id="installX" aria-label="${t('បិទ', 'Close')}">✕</button>`;
    if ($('#installGo')) $('#installGo').onclick = async () => {
      const ev = installEvt; installEvt = null; box.hidden = true;
      ev.prompt();
      try { await ev.userChoice; } catch (e) { /* ignore */ }
    };
    // "✕" hides it for 30 days.
    $('#installX').onclick = () => { set(HIDE_KEY, String(Date.now() + 30 * 86400000)); box.hidden = true; fitGrid(); };
  }
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; paintInstall(); });
  window.addEventListener('appinstalled', () => { installEvt = null; paintInstall(); });
  window.addEventListener('online', paintNet);
  window.addEventListener('offline', paintNet);
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', paintNet);
  }
  function paintLabels() {
    $('#themeBtn').title = t('ពន្លឺ / ងងឹត', 'Light / Dark');
    $('#outBtn').title = t('ចាកចេញ', 'Sign out');
  }
  paintLabels();
  paintTheme();
  paintNet();
  paintInstall();
  // Coming back to the menu (phone back button) shows any change made by the admin.
  window.addEventListener('pageshow', e => { if (e.persisted) load(); });
  load();
  // The menu also refreshes in the background every minute while it is open on a signed-in phone.
  if (window.LIVE && CFG.API_URL) LIVE.start({ run: () => load(true), busy: () => !tokenValid() || !$('#view .tile') });
})();
